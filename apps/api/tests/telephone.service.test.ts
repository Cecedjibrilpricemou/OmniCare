// Changer de numero de telephone : le mot de passe prouve le titulaire, un
// code envoye a l'adresse e-mail du compte prouve qu'il a acces a sa boite
// (A4 : aucun SMS ne part). Un avis suit par e-mail, les autres sessions sont
// fermees.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn() },
    changementTelephone: { count: jest.fn(), updateMany: jest.fn(), create: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('../src/utils/password.utils', () => ({ hashPassword: jest.fn(), verifyPassword: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerCodeChangementNumero: jest.fn(), envoyerAvisNumeroChange: jest.fn() }));
jest.mock('../src/utils/otp-developpement', () => ({ peutRenvoyerOtpEnClair: jest.fn() }));
// La numerotation vient des parametres du pays installe.
jest.mock('../src/services/parametres.service', () => {
  const vrai = jest.requireActual('../src/services/parametres.service');
  return { ...vrai, getValeursParametres: async () => ({ pays: vrai.PARAMETRES_PAR_DEFAUT.pays }) };
});

import {
  confirmerChangementTelephone, demanderChangementTelephone, masquerEmail, masquerTelephone, DEMANDES_PAR_HEURE,
} from '../src/services/telephone.service';
import { ConflictError, UnauthorizedError, ValidationError } from '../src/utils/app-error';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M };
    changementTelephone: { count: M; updateMany: M; create: M; update: M; findFirst: M };
    $transaction: M;
  };
};
const { hashPassword, verifyPassword } = jest.requireMock('../src/utils/password.utils') as { hashPassword: M; verifyPassword: M };
const { envoyerCodeChangementNumero: envoyerCode, envoyerAvisNumeroChange: envoyerAvis } =
  jest.requireMock('../src/services/email.service') as { envoyerCodeChangementNumero: M; envoyerAvisNumeroChange: M };
const { peutRenvoyerOtpEnClair } = jest.requireMock('../src/utils/otp-developpement') as { peutRenvoyerOtpEnClair: M };

const MAINTENANT = new Date('2026-11-12T10:00:00Z');
const MOI = { id: 'u1', telephone: '620100010', motDePasseHash: '$hash', estActif: true, email: 'awa@exemple.gn', prenom: 'Awa', nom: 'Camara' };
const DEMANDE = {
  id: 'd1', idUtilisateur: 'u1', nouveauTelephone: '620999999', codeHash: '$code',
  expireLe: new Date('2026-11-12T10:10:00Z'), tentatives: 0, maxTentatives: 5, utiliseLe: null,
};

let tx: {
  changementTelephone: { updateMany: M }; utilisateur: { update: M }; session: { deleteMany: M };
  personneAssuree: { updateMany: M };
};

beforeEach(() => {
  jest.resetAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue(MOI);
  prisma.utilisateur.findFirst.mockResolvedValue(null);
  prisma.changementTelephone.count.mockResolvedValue(0);
  prisma.changementTelephone.create.mockResolvedValue({ id: 'd1' });
  hashPassword.mockResolvedValue('$code');
  verifyPassword.mockResolvedValue(true);
  envoyerCode.mockResolvedValue(undefined);
  envoyerAvis.mockResolvedValue(undefined);
  peutRenvoyerOtpEnClair.mockReturnValue(false);
  tx = {
    changementTelephone: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    utilisateur: { update: jest.fn().mockResolvedValue({}) },
    session: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
    personneAssuree: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  prisma.$transaction.mockImplementation(async (fn: (t: unknown) => unknown) => fn(tx));
});

const demander = (dto: Partial<{ nouveauTelephone: string; motDePasse: string }> = {}) =>
  demanderChangementTelephone('u1', { nouveauTelephone: ' 620999999 ', motDePasse: 'secret', ...dto }, MAINTENANT);

describe('demander un changement de numero', () => {
  it('exige le mot de passe actuel, sans rien envoyer s il est faux', async () => {
    verifyPassword.mockResolvedValue(false);
    await expect(demander()).rejects.toBeInstanceOf(UnauthorizedError);
    expect(verifyPassword).toHaveBeenCalledWith('secret', '$hash');
    expect(prisma.changementTelephone.create).not.toHaveBeenCalled();
    expect(envoyerCode).not.toHaveBeenCalled();
  });

  it('refuse le numero actuel, et un numero deja pris par un autre compte', async () => {
    await expect(demander({ nouveauTelephone: '620100010' })).rejects.toBeInstanceOf(ValidationError);
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'u-autre' });
    await expect(demander()).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.utilisateur.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { telephone: '620999999', NOT: { id: 'u1' } },
    }));
    expect(envoyerCode).not.toHaveBeenCalled();
  });

  it('limite les demandes pour qu on ne bombarde pas une boite de codes', async () => {
    prisma.changementTelephone.count.mockResolvedValue(DEMANDES_PAR_HEURE);
    await expect(demander()).rejects.toMatchObject({ statusCode: 429 });
    expect(prisma.changementTelephone.count).toHaveBeenCalledWith({
      where: { idUtilisateur: 'u1', creeLe: { gte: new Date('2026-11-12T09:00:00Z') } },
    });
    expect(envoyerCode).not.toHaveBeenCalled();
  });

  it('A4 : sans adresse e-mail, refuse et dit quoi faire, sans rien creer', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...MOI, email: null });
    await expect(demander()).rejects.toThrow('adresse e-mail');
    prisma.utilisateur.findUnique.mockResolvedValue({ ...MOI, email: '  ' });
    await expect(demander()).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.changementTelephone.create).not.toHaveBeenCalled();
    expect(envoyerCode).not.toHaveBeenCalled();
  });

  it('envoie un code a l adresse du compte, ne le garde que hache, et annule le precedent', async () => {
    const vue = await demander();

    expect(prisma.changementTelephone.updateMany).toHaveBeenCalledWith({
      where: { idUtilisateur: 'u1', utiliseLe: null }, data: { utiliseLe: MAINTENANT },
    });
    const code = hashPassword.mock.calls[0][0] as string;
    expect(code).toMatch(/^\d{6}$/);
    expect(prisma.changementTelephone.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      idUtilisateur: 'u1', nouveauTelephone: '620999999', codeHash: '$code',
      expireLe: new Date('2026-11-12T10:10:00Z'),
    }) });
    expect(JSON.stringify(prisma.changementTelephone.create.mock.calls)).not.toContain(code);
    // A4 : par e-mail, a l'adresse du compte, avec le nouveau numero masque.
    expect(envoyerCode).toHaveBeenCalledWith({
      destinataire: 'awa@exemple.gn', prenomNom: 'Awa Camara', code,
      expireDansMinutes: 10, nouveauNumeroMasque: '•••••••99', langue: 'fr',
    });
    // Le code ne revient pas a l'ecran hors developpement.
    expect(vue).toEqual({ telephoneMasque: '•••••••99', emailMasque: 'a••@exemple.gn', expireDansMinutes: 10 });
  });

  it('P9 : le code part dans la langue du compte', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...MOI, langue: 'en' });
    await demander();
    expect(envoyerCode).toHaveBeenCalledWith(expect.objectContaining({ langue: 'en' }));
  });

  it('ne rend le code a l ecran qu en developpement explicite', async () => {
    peutRenvoyerOtpEnClair.mockReturnValue(true);
    const vue = await demander();
    expect(vue.codeDeveloppement).toBe(hashPassword.mock.calls[0][0]);
  });

  it('annule un code qu on n a pas pu envoyer', async () => {
    envoyerCode.mockRejectedValue(new Error('Brevo injoignable'));
    await expect(demander()).rejects.toMatchObject({ statusCode: 503 });
    expect(prisma.changementTelephone.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { utiliseLe: MAINTENANT } });
  });
});

describe('confirmer avec le code', () => {
  beforeEach(() => prisma.changementTelephone.findFirst.mockResolvedValue(DEMANDE));

  it('change le numero, ferme les autres sessions, et previent par e-mail', async () => {
    const res = await confirmerChangementTelephone('u1', 'session-courante', { code: ' 123456 ' }, MAINTENANT);

    expect(verifyPassword).toHaveBeenCalledWith('123456', '$code');
    expect(tx.changementTelephone.updateMany).toHaveBeenCalledWith({
      where: { id: 'd1', utiliseLe: null }, data: { utiliseLe: MAINTENANT },
    });
    expect(tx.utilisateur.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { telephone: '620999999' } });
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'u1', NOT: { id: 'session-courante' } } });
    expect(envoyerAvis).toHaveBeenCalledWith({
      destinataire: 'awa@exemple.gn', prenomNom: 'Awa Camara', nouveauNumeroMasque: '•••••••99', langue: 'fr',
    });
    expect(res).toEqual({ telephone: '620999999' });
  });

  // L'assureur voit le numero du patient sur sa fiche : il suit le changement,
  // chez chaque assureur, dans la meme transaction que le compte.
  it('met a jour la fiche d assure chez chaque assureur, au format de la fiche', async () => {
    prisma.changementTelephone.findFirst.mockResolvedValue({ ...DEMANDE, nouveauTelephone: '+224 620 99 99 99' });

    await confirmerChangementTelephone('u1', 's', { code: '123456' }, MAINTENANT);

    expect(tx.personneAssuree.updateMany).toHaveBeenCalledWith({
      where: { patient: { idUtilisateur: 'u1' } },
      data: { telephone: '620999999' },
    });
  });

  it('un code deja utilise ne touche pas la fiche d assure', async () => {
    tx.changementTelephone.updateMany.mockResolvedValue({ count: 0 });
    await expect(confirmerChangementTelephone('u1', 's', { code: '123456' }, MAINTENANT)).rejects.toThrow();
    expect(tx.personneAssuree.updateMany).not.toHaveBeenCalled();
  });

  it('un avis qui ne part pas ne defait pas le changement', async () => {
    envoyerAvis.mockRejectedValue(new Error('Brevo injoignable'));
    await expect(confirmerChangementTelephone('u1', 's', { code: '123456' }, MAINTENANT)).resolves.toEqual({ telephone: '620999999' });
    expect(tx.utilisateur.update).toHaveBeenCalled();
  });

  it('compte les essais faux et brule la demande au dernier', async () => {
    verifyPassword.mockResolvedValue(false);
    await expect(confirmerChangementTelephone('u1', 's', { code: '000000' }, MAINTENANT)).rejects.toThrow('4 tentative');
    expect(prisma.changementTelephone.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { tentatives: 1 } });

    prisma.changementTelephone.findFirst.mockResolvedValue({ ...DEMANDE, tentatives: 4 });
    await expect(confirmerChangementTelephone('u1', 's', { code: '000000' }, MAINTENANT)).rejects.toThrow('maximum');
    expect(prisma.changementTelephone.update).toHaveBeenLastCalledWith({
      where: { id: 'd1' }, data: { tentatives: 5, utiliseLe: MAINTENANT },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuse un code expire, ou sans demande en cours', async () => {
    prisma.changementTelephone.findFirst.mockResolvedValue({ ...DEMANDE, expireLe: new Date('2026-11-12T09:59:59Z') });
    await expect(confirmerChangementTelephone('u1', 's', { code: '123456' }, MAINTENANT)).rejects.toThrow('expire');
    prisma.changementTelephone.findFirst.mockResolvedValue(null);
    await expect(confirmerChangementTelephone('u1', 's', { code: '123456' }, MAINTENANT)).rejects.toThrow('Aucune demande');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('ne change rien deux fois si le meme code arrive deux fois', async () => {
    tx.changementTelephone.updateMany.mockResolvedValue({ count: 0 });
    await expect(confirmerChangementTelephone('u1', 's', { code: '123456' }, MAINTENANT)).rejects.toThrow('deja ete utilise');
    expect(tx.utilisateur.update).not.toHaveBeenCalled();
    expect(envoyerAvis).not.toHaveBeenCalled();
  });

  it('dit que le numero est pris s il l a ete entre-temps', async () => {
    tx.utilisateur.update.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(confirmerChangementTelephone('u1', 's', { code: '123456' }, MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
    expect(envoyerAvis).not.toHaveBeenCalled();
  });
});

describe('masquerEmail', () => {
  it('laisse reconnaitre l adresse sans la recopier', () => {
    expect(masquerEmail('awa@exemple.gn')).toBe('a••@exemple.gn');
    expect(masquerEmail('pas-une-adresse')).toBe('•••');
  });
});

describe('masquerTelephone', () => {
  it('ne laisse voir que les deux derniers chiffres', () => {
    expect(masquerTelephone('620999999')).toBe('•••••••99');
    expect(masquerTelephone('1')).toBe('••');
  });
});
