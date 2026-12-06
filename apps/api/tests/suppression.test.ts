// Supprimer un compte ou une structure (2026-11-29).
//
// Ce que ce fichier tient :
//   - rien n'est efface : le compte est ferme, son e-mail efface et son
//     telephone remplace — les deux redeviennent libres ;
//   - le motif est obligatoire ; ni soi-meme, ni le dernier super
//     administrateur, ni deux fois ;
//   - le titulaire et le responsable de sa structure sont prevenus, a leur
//     adresse lue AVANT qu'elle soit liberee ;
//   - une structure : tout ou rien, ses comptes avec elle, et pas tant qu'une
//     pharmacie hospitaliere en depend.
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
    structureSante: { findUnique: jest.fn(), updateMany: jest.fn() },
    session: { deleteMany: jest.fn() },
    codeSecours: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));
jest.mock('../src/realtime/socket.server', () => ({ deconnecterUtilisateur: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerAvisSuppression: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findMany: M; count: M; updateMany: M; update: M };
    structureSante: { findUnique: M; updateMany: M };
    session: { deleteMany: M };
    codeSecours: { deleteMany: M };
    $transaction: M;
  };
};
const { deconnecterUtilisateur } = jest.requireMock('../src/realtime/socket.server') as { deconnecterUtilisateur: M };
const { envoyerAvisSuppression } = jest.requireMock('../src/services/email.service') as { envoyerAvisSuppression: M };

import { refusSuppression, supprimerCompte, supprimerStructure, telephoneLibere } from '../src/services/suppression.service';

const SUPER = { userId: 'super-1', role: 'SUPER_ADMIN' as const };
const MOTIF = 'Compte de test cree pendant la recette';

const MEDECIN = {
  id: 'u-1', role: 'MEDECIN' as const, prenom: 'David', nom: 'Camara', email: 'david@exemple.test',
  supprimeLe: null, idStructure: 's-1', structure: { nom: 'Clinique Ratoma' }, pharmacienProfile: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue(MEDECIN);
  prisma.utilisateur.count.mockResolvedValue(2);
  prisma.utilisateur.updateMany.mockResolvedValue({ count: 1 });
  prisma.utilisateur.findMany.mockResolvedValue([{ email: 'admin@exemple.test', prenom: 'Aissatou', nom: 'Bah' }]);
  prisma.session.deleteMany.mockResolvedValue({ count: 2 });
  prisma.codeSecours.deleteMany.mockResolvedValue({ count: 0 });
  deconnecterUtilisateur.mockResolvedValue(1);
  envoyerAvisSuppression.mockResolvedValue(undefined);
});

describe('les garde-fous', () => {
  const cible = { id: 'u-1', role: 'MEDECIN' as const, supprimeLe: null };
  it('ni soi-meme, ni deux fois, ni le dernier super administrateur', () => {
    expect(refusSuppression(SUPER, { ...cible, id: 'super-1' }, 1)).toMatch(/propre compte/);
    expect(refusSuppression(SUPER, { ...cible, supprimeLe: new Date() }, 1)).toMatch(/deja supprime/);
    expect(refusSuppression(SUPER, { ...cible, id: 'super-2', role: 'SUPER_ADMIN' }, 0)).toMatch(/dernier super administrateur/);
    expect(refusSuppression(SUPER, { ...cible, id: 'super-2', role: 'SUPER_ADMIN' }, 1)).toBeNull();
    expect(refusSuppression(SUPER, cible, 1)).toBeNull();
  });
});

describe('supprimer un compte', () => {
  it('libere l e-mail et le telephone, ferme le compte, et garde le nom', async () => {
    const vue = await supprimerCompte(SUPER, 'u-1', MOTIF);

    const [appel] = prisma.utilisateur.updateMany.mock.calls[0] as [{ where: unknown; data: Record<string, unknown> }];
    expect(appel.where).toEqual({ id: 'u-1', supprimeLe: null });
    expect(appel.data).toMatchObject({
      estActif: false, email: null, telephone: telephoneLibere('u-1'),
      motifSuppression: MOTIF, idSupprimePar: 'super-1', twoFaActive: false, twoFaSecret: null,
    });
    expect(appel.data).not.toHaveProperty('prenom');
    expect(appel.data).not.toHaveProperty('nom');
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: { in: ['u-1'] } } });
    // S1d : les codes de secours partent avec le compte.
    expect(prisma.codeSecours.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: { in: ['u-1'] } } });
    expect(deconnecterUtilisateur).toHaveBeenCalledWith('u-1', MOTIF);
    expect(vue).toEqual({ id: 'u-1', nomComplet: 'David Camara', sessionsFermees: 2, avisEnvoyes: 2 });
  });

  it('previent le titulaire a son ancienne adresse, et le responsable de sa structure', async () => {
    await supprimerCompte(SUPER, 'u-1', MOTIF);

    const avis = envoyerAvisSuppression.mock.calls.map(([a]) => a as { destinataire: string; objet: string; compte?: string });
    expect(avis).toEqual([
      expect.objectContaining({ destinataire: 'david@exemple.test', objet: 'COMPTE', motif: MOTIF }),
      expect.objectContaining({ destinataire: 'admin@exemple.test', objet: 'COMPTE_DE_LA_STRUCTURE', compte: 'David Camara' }),
    ]);
    // Le responsable est cherche dans la structure du compte, sans le compte lui-meme.
    const [recherche] = prisma.utilisateur.findMany.mock.calls[0] as [{ where: { id: unknown } }];
    expect(recherche.where.id).toEqual({ notIn: ['u-1'] });
  });

  it('un e-mail qui ne part pas n annule pas la suppression', async () => {
    envoyerAvisSuppression.mockRejectedValue(new Error('Brevo injoignable'));
    const vue = await supprimerCompte(SUPER, 'u-1', MOTIF);
    expect(vue.avisEnvoyes).toBe(0);
    expect(prisma.utilisateur.updateMany).toHaveBeenCalled();
  });

  it('refuse sans motif, un compte inconnu, et une suppression deja faite par un autre', async () => {
    await expect(supprimerCompte(SUPER, 'u-1', 'test')).rejects.toBeInstanceOf(ValidationError);
    prisma.utilisateur.findUnique.mockResolvedValueOnce(null);
    await expect(supprimerCompte(SUPER, 'inconnu', MOTIF)).rejects.toBeInstanceOf(NotFoundError);
    prisma.utilisateur.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(supprimerCompte(SUPER, 'u-1', MOTIF)).rejects.toBeInstanceOf(ConflictError);
    expect(envoyerAvisSuppression).not.toHaveBeenCalled();
  });

  it('refuse le dernier super administrateur', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...MEDECIN, id: 'super-2', role: 'SUPER_ADMIN', idStructure: null, structure: null });
    prisma.utilisateur.count.mockResolvedValue(0);
    await expect(supprimerCompte(SUPER, 'super-2', MOTIF)).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.utilisateur.updateMany).not.toHaveBeenCalled();
  });
});

describe('supprimer une structure', () => {
  const STRUCTURE = { id: 's-1', nom: 'Pharmacie Moody Oury', supprimeeLe: null, structuresEnfants: [] };
  const COMPTES = [
    { id: 'p-1', role: 'PHARMACIEN', prenom: 'Mariama', nom: 'Diallo', email: 'titulaire@exemple.test', supprimeLe: null },
    { id: 'p-2', role: 'PHARMACIEN', prenom: 'Ibrahima', nom: 'Sow', email: 'caisse@exemple.test', supprimeLe: null },
    { id: 'p-3', role: 'PHARMACIEN', prenom: 'Fanta', nom: 'Kaba', email: null, supprimeLe: null },
  ];

  beforeEach(() => {
    prisma.structureSante.findUnique.mockResolvedValue(STRUCTURE);
    prisma.structureSante.updateMany.mockResolvedValue({ count: 1 });
    prisma.utilisateur.findMany
      .mockResolvedValueOnce(COMPTES)
      .mockResolvedValueOnce([{ email: 'titulaire@exemple.test', prenom: 'Mariama', nom: 'Diallo' }]);
  });

  it('la ferme pour toujours, et supprime chacun de ses comptes dans la meme transaction', async () => {
    const vue = await supprimerStructure(SUPER, 's-1', MOTIF);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    const [structure] = prisma.structureSante.updateMany.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(structure.data).toMatchObject({ estActive: false, estPartenaire: false, motifSuppression: MOTIF, idSupprimeePar: 'super-1' });
    expect(prisma.utilisateur.update).toHaveBeenCalledTimes(3);
    for (const c of COMPTES) {
      expect(prisma.utilisateur.update).toHaveBeenCalledWith({
        where: { id: c.id },
        data: expect.objectContaining({ email: null, telephone: telephoneLibere(c.id), estActif: false }),
      });
    }
    expect(vue).toEqual({ id: 's-1', nom: 'Pharmacie Moody Oury', comptesSupprimes: 3, sessionsFermees: 2, avisEnvoyes: 2 });
  });

  it('le responsable recoit l avis de la structure, les autres celui de leur compte', async () => {
    await supprimerStructure(SUPER, 's-1', MOTIF);
    const avis = envoyerAvisSuppression.mock.calls.map(([a]) => a as { destinataire: string; objet: string });
    expect(avis.map((a) => [a.destinataire, a.objet])).toEqual([
      ['titulaire@exemple.test', 'STRUCTURE'],
      ['caisse@exemple.test', 'COMPTE'],
    ]);
  });

  it('pas tant qu une pharmacie hospitaliere en depend', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ ...STRUCTURE, structuresEnfants: [{ nom: 'Pharmacie de Donka' }] });
    await expect(supprimerStructure(SUPER, 's-1', MOTIF)).rejects.toThrow(/Pharmacie de Donka/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('ni deux fois, ni sans motif', async () => {
    await expect(supprimerStructure(SUPER, 's-1', 'non')).rejects.toBeInstanceOf(ValidationError);
    prisma.structureSante.findUnique.mockResolvedValue({ ...STRUCTURE, supprimeeLe: new Date() });
    await expect(supprimerStructure(SUPER, 's-1', MOTIF)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('si un autre l a supprimee entre-temps, aucun compte n est touche', async () => {
    prisma.structureSante.updateMany.mockResolvedValue({ count: 0 });
    await expect(supprimerStructure(SUPER, 's-1', MOTIF)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.utilisateur.update).not.toHaveBeenCalled();
    expect(envoyerAvisSuppression).not.toHaveBeenCalled();
  });
});
