// Securite S1d (2026-12-06) : le code d'application du back-office.
//
// Ce que ce fichier tient :
//   - le calcul suit la norme (vecteurs de la RFC 6238), comme Google
//     Authenticator et Microsoft Authenticator ;
//   - un code d'une demi-minute avant ou apres passe, pas au-dela ;
//   - seuls super admin, admin national et admin regional y ont acces,
//     et l'admin de structure et son personnel quand c'est exige ;
//   - la cle est chiffree en base, les codes de secours n'y sont qu'en
//     empreinte, et ne servent qu'une fois ;
//   - un code d'application deja accepte ne resert pas ;
//   - la reinitialisation ferme tout et previent le titulaire ;
//   - tant que le code n'est pas en place, le back-office n'ouvre que sa
//     mise en place, y compris en temps reel.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    codeSecours: { count: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    session: { deleteMany: jest.fn(), findUnique: jest.fn() },
    journalAudit: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/email.service', () => ({ envoyerAlerteCodeApplication: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KÈNÈYA', slogan: '' }),
}));
jest.mock('../src/utils/jwt.utils', () => ({ verifyAccessToken: jest.fn() }));

import { prisma } from '../src/config/prisma';
import {
  activerCodeApplication, empreinteCodeSecours, etatCodeApplication, genererCodeSecours, preparerCodeApplication,
  regenererCodesSecours, reinitialiserCodeApplication, verifierSecondFacteur,
} from '../src/services/code-application.service';
import {
  authenticate, CodeApplicationRequisError, permiseSansCodeApplication, verifySessionFromToken,
} from '../src/middlewares/auth.middleware';
import { decryptField, encryptField } from '../src/utils/encryption.utils';
import {
  codeTotp, decoderBase32, encoderBase32, genererCleTotp, lienOtpauth, pasTotp, verifierCodeTotp,
} from '../src/utils/totp';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

type M = jest.Mock;
const p = prisma as unknown as {
  utilisateur: { findUnique: M; update: M; updateMany: M };
  codeSecours: { count: M; deleteMany: M; createMany: M; findFirst: M; updateMany: M };
  session: { deleteMany: M; findUnique: M };
  journalAudit: { create: M };
  $transaction: M;
};
const { envoyerAlerteCodeApplication } = jest.requireMock('../src/services/email.service') as { envoyerAlerteCodeApplication: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const { verifyAccessToken } = jest.requireMock('../src/utils/jwt.utils') as { verifyAccessToken: M };

/** La cle des vecteurs de la RFC 6238 : « 12345678901234567890 ». */
const CLE_RFC = encoderBase32(Buffer.from('12345678901234567890'));
const attendre = () => new Promise((r) => setImmediate(r));

function compte(surcharge: Record<string, unknown> = {}) {
  return {
    id: 'adm-1', role: 'ADMIN_NATIONAL', email: 'mamadou@exemple.gn', telephone: '620000001',
    prenom: 'Mamadou', nom: 'Sow', langue: 'fr',
    twoFaActive: false, twoFaSecret: null, twoFaActiveLe: null,
    ...surcharge,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  p.$transaction.mockImplementation((arg: unknown) =>
    (typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(p) : Promise.all(arg as unknown[])));
  p.codeSecours.count.mockResolvedValue(7);
});

describe('le calcul du code (RFC 6238)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('a %i s : %s', (secondes, attendu) => {
    expect(codeTotp(CLE_RFC, pasTotp(new Date(secondes * 1000)))).toBe(attendu);
  });

  it('une demi-minute d ecart passe, une minute non', () => {
    const maintenant = new Date(1_800_000_000_000);
    const pas = pasTotp(maintenant);
    expect(verifierCodeTotp(CLE_RFC, codeTotp(CLE_RFC, pas), maintenant)).toBe(pas);
    expect(verifierCodeTotp(CLE_RFC, codeTotp(CLE_RFC, pas - 1), maintenant)).toBe(pas - 1);
    expect(verifierCodeTotp(CLE_RFC, codeTotp(CLE_RFC, pas + 1), maintenant)).toBe(pas + 1);
    expect(verifierCodeTotp(CLE_RFC, codeTotp(CLE_RFC, pas - 2), maintenant)).toBeNull();
    expect(verifierCodeTotp(CLE_RFC, codeTotp(CLE_RFC, pas + 2), maintenant)).toBeNull();
    expect(verifierCodeTotp(CLE_RFC, 'abcdef', maintenant)).toBeNull();
    expect(verifierCodeTotp(CLE_RFC, '12345', maintenant)).toBeNull();
  });

  it('une cle neuve : 160 bits, en base32, chaque fois differente', () => {
    const cle = genererCleTotp();
    expect(cle).toMatch(/^[A-Z2-7]{32}$/);
    expect(decoderBase32(cle)).toHaveLength(20);
    expect(genererCleTotp()).not.toBe(cle);
  });

  it('le lien du QR code : nom de la plateforme et du compte, sans « + » pour les espaces', () => {
    const lien = lienOtpauth('ABCD', 'KÈNÈYA Santé', 'mamadou@exemple.gn');
    expect(lien).toBe('otpauth://totp/K%C3%88N%C3%88YA%20Sant%C3%A9:mamadou%40exemple.gn'
      + '?secret=ABCD&issuer=K%C3%88N%C3%88YA%20Sant%C3%A9&algorithm=SHA1&digits=6&period=30');
  });
});

describe('qui y a acces', () => {
  it.each(['PHARMACIEN', 'PATIENT', 'LIVREUR'])('%s : refuse', async (role) => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ role }));
    await expect(preparerCodeApplication('adm-1')).rejects.toBeInstanceOf(ForbiddenError);
  });

  // 2026-12-28 : l'admin de structure, et son personnel, quand c'est exige.
  it.each(['SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_REGIONAL', 'ADMIN_STRUCTURE', 'MEDECIN', 'AGENT_ACCUEIL'])('%s : accepte', async (role) => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ role }));
    await expect(etatCodeApplication('adm-1')).resolves.toEqual({ actif: false, activeLe: null, codesSecoursRestants: 0 });
  });
});

describe('la mise en place', () => {
  it('preparer : la cle part chiffree en base, et en clair une seule fois pour le QR', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte());
    const vue = await preparerCodeApplication('adm-1');
    const enBase = p.utilisateur.update.mock.calls[0][0].data.twoFaSecret as string;
    const cle = vue.cle.replace(/ /g, '');
    expect(enBase).not.toContain(cle);
    expect(decryptField(enBase)).toBe(cle);
    expect(vue.cle).toMatch(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/);
    expect(vue.lienOtpauth).toContain(`secret=${cle}`);
    expect(vue.lienOtpauth).toContain('mamadou%40exemple.gn');
  });

  it('preparer une seconde fois un code deja actif : refuse (il faut une reinitialisation)', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ twoFaActive: true }));
    await expect(preparerCodeApplication('adm-1')).rejects.toBeInstanceOf(ConflictError);
    expect(p.utilisateur.update).not.toHaveBeenCalled();
  });

  it('activer avec un code faux : refuse, rien ne change', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ twoFaSecret: encryptField(CLE_RFC) }));
    await expect(activerCodeApplication('adm-1', '000000')).rejects.toBeInstanceOf(ValidationError);
    expect(p.utilisateur.updateMany).not.toHaveBeenCalled();
  });

  it('activer sans avoir prepare : refuse', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte());
    await expect(activerCodeApplication('adm-1', '123456')).rejects.toBeInstanceOf(ValidationError);
  });

  it('activer avec le bon code : 10 codes de secours, rendus une fois, gardes en empreinte', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ twoFaSecret: encryptField(CLE_RFC) }));
    p.utilisateur.updateMany.mockResolvedValue({ count: 1 });
    const { codes } = await activerCodeApplication('adm-1', codeTotp(CLE_RFC, pasTotp()));

    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    const enBase = p.codeSecours.createMany.mock.calls[0][0].data as { codeHash: string }[];
    expect(enBase.map((l) => l.codeHash)).toEqual(codes.map(empreinteCodeSecours));
    expect(JSON.stringify(enBase)).not.toContain(codes[0]);
    // Deux activations simultanees n'en font qu'une.
    expect(p.utilisateur.updateMany.mock.calls[0][0].where).toEqual({ id: 'adm-1', twoFaActive: false });
    expect(p.utilisateur.updateMany.mock.calls[0][0].data).toMatchObject({ twoFaActive: true, twoFaDernierPas: expect.any(Number) });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ type: 'SECURITE_COMPTE' }));
  });

  it('nouveaux codes de secours : il faut le code de l application, les anciens ne valent plus', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ twoFaActive: true, twoFaSecret: encryptField(CLE_RFC) }));
    p.utilisateur.updateMany.mockResolvedValue({ count: 1 });
    await expect(regenererCodesSecours('adm-1', '000000')).rejects.toBeInstanceOf(ValidationError);
    const { codes } = await regenererCodesSecours('adm-1', codeTotp(CLE_RFC, pasTotp()));
    expect(codes).toHaveLength(10);
    expect(p.codeSecours.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'adm-1' } });
  });
});

describe('a la connexion', () => {
  const actif = () => compte({ twoFaActive: true, twoFaSecret: encryptField(CLE_RFC) });

  it('le code de l application : accepte une fois, refuse s il resert', async () => {
    p.utilisateur.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const code = codeTotp(CLE_RFC, pasTotp());
    await expect(verifierSecondFacteur(actif(), code)).resolves.toBe(true);
    // Le filtre sur le dernier pas : un code deja accepte ne passe plus.
    expect(p.utilisateur.updateMany.mock.calls[0][0].where).toEqual({
      id: 'adm-1', OR: [{ twoFaDernierPas: null }, { twoFaDernierPas: { lt: pasTotp() } }],
    });
    await expect(verifierSecondFacteur(actif(), code)).resolves.toBe(false);
  });

  it('un code faux : refuse', async () => {
    await expect(verifierSecondFacteur(actif(), '000000')).resolves.toBe(false);
    expect(p.utilisateur.updateMany).not.toHaveBeenCalled();
  });

  it('un code de secours : accepte une fois, meme tape en minuscules sans tiret ; le titulaire est prevenu', async () => {
    const code = genererCodeSecours();
    p.codeSecours.findFirst.mockResolvedValue({ id: 'cs-1' });
    p.codeSecours.updateMany.mockResolvedValue({ count: 1 });
    p.codeSecours.count.mockResolvedValue(2);
    await expect(verifierSecondFacteur(actif(), code.replace('-', '').toLowerCase())).resolves.toBe(true);
    expect(p.codeSecours.findFirst.mock.calls[0][0].where).toEqual({
      idUtilisateur: 'adm-1', codeHash: empreinteCodeSecours(code), utiliseLe: null,
    });
    expect(p.codeSecours.updateMany.mock.calls[0][0].where).toEqual({ id: 'cs-1', utiliseLe: null });
    await attendre();
    expect(envoyerAlerteCodeApplication).toHaveBeenCalledWith(expect.objectContaining({
      destinataire: 'mamadou@exemple.gn', evenement: 'SECOURS_UTILISE', restants: 2,
    }));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ titre: 'Un code de secours a été utilisé' }));
  });

  it('un code de secours deja utilise ou inconnu : refuse, sans alerte', async () => {
    p.codeSecours.findFirst.mockResolvedValue(null);
    await expect(verifierSecondFacteur(actif(), 'ABCD-EFGH')).resolves.toBe(false);
    await attendre();
    expect(envoyerAlerteCodeApplication).not.toHaveBeenCalled();
  });

  it('un compte sans code en place : rien ne passe', async () => {
    await expect(verifierSecondFacteur(compte(), '123456')).resolves.toBe(false);
  });
});

describe('telephone perdu', () => {
  it('un super admin reinitialise : tout est retire, les sessions fermees, le titulaire prevenu', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ twoFaActive: true }));
    await reinitialiserCodeApplication('adm-1', { userId: 'super-1' }, 'Téléphone perdu, signalé par appel');
    expect(p.utilisateur.update.mock.calls[0][0].data).toEqual({
      twoFaActive: false, twoFaSecret: null, twoFaActiveLe: null, twoFaDernierPas: null,
    });
    expect(p.codeSecours.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'adm-1' } });
    expect(p.session.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'adm-1' } });
    // La route est deja journalisee ; pas de ligne en double.
    expect(p.journalAudit.create).not.toHaveBeenCalled();
    await attendre();
    expect(envoyerAlerteCodeApplication).toHaveBeenCalledWith(expect.objectContaining({ evenement: 'REINITIALISE' }));
  });

  it('la commande serveur laisse sa propre ligne au journal', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ role: 'SUPER_ADMIN', twoFaActive: true }));
    await reinitialiserCodeApplication('adm-1', null, 'Seul super admin, tout perdu');
    expect(p.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      idUtilisateur: 'adm-1', action: 'COMMANDE reinitialiser-code-application',
    }) });
  });

  it('un compte qui n a pas de code d application : refuse', async () => {
    p.utilisateur.findUnique.mockResolvedValue(compte({ role: 'PATIENT' }));
    await expect(reinitialiserCodeApplication('adm-1', { userId: 'super-1' }, 'Motif assez long')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('tant que le code n est pas en place', () => {
  it.each([
    ['/api/v1/auth/me', true],
    ['/api/v1/auth/logout', true],
    ['/api/v1/auth/code-application', true],
    ['/api/v1/auth/code-application/preparer', true],
    ['/api/v1/auth/code-application/activer?x=1', true],
    ['/api/v1/auth/sessions', false],
    ['/api/v1/comptes', false],
    ['/api/v1/auth/code-applicationX', false],
    ['/api/v1/patients/me', false],
  ])('%s : %s', (adresse, permise) => {
    expect(permiseSansCodeApplication(adresse)).toBe(permise);
  });

  function session(role: string, twoFaActive: boolean) {
    verifyAccessToken.mockReturnValue({ userId: 'u-1', role, sessionId: 's-1' });
    p.session.findUnique.mockResolvedValue({
      id: 's-1', idUtilisateur: 'u-1', expireLe: new Date(Date.now() + 60_000),
      utilisateur: { id: 'u-1', role, estActif: true, twoFaActive },
    });
  }
  async function passer(adresse: string, methode = 'GET') {
    const next = jest.fn();
    await authenticate({ headers: { authorization: 'Bearer x' }, cookies: {}, method: methode, originalUrl: adresse } as never, {} as never, next);
    return next.mock.calls[0][0];
  }

  it('un admin sans code : seule sa mise en place lui est ouverte', async () => {
    session('ADMIN_REGIONAL', false);
    expect(await passer('/api/v1/comptes')).toBeInstanceOf(CodeApplicationRequisError);
    expect((await passer('/api/v1/comptes')).details).toEqual({ code: 'CODE_APPLICATION_REQUIS' });
    expect(await passer('/api/v1/auth/code-application')).toBeUndefined();
    expect(await passer('/api/v1/auth/me')).toBeUndefined();
  });

  it('un admin avec son code, ou un medecin : rien ne change', async () => {
    session('SUPER_ADMIN', true);
    expect(await passer('/api/v1/comptes')).toBeUndefined();
    session('MEDECIN', false);
    expect(await passer('/api/v1/medecin/agenda')).toBeUndefined();
  });

  it('le temps reel attend lui aussi', async () => {
    session('ADMIN_NATIONAL', false);
    await expect(verifySessionFromToken('x')).rejects.toBeInstanceOf(CodeApplicationRequisError);
    session('ADMIN_NATIONAL', true);
    await expect(verifySessionFromToken('x')).resolves.toEqual({ userId: 'u-1', role: 'ADMIN_NATIONAL', sessionId: 's-1' });
  });
});
