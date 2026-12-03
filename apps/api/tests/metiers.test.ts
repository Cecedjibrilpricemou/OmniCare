// Les metiers propres a un etablissement (2026-12-04).
//
// Ce que ce fichier tient :
//   - un metier ne coche que les permissions de son metier de base ; jamais
//     d'argent pour un soignant ; une permission inconnue est refusee ;
//   - seul l'administrateur cree ou modifie, et sur les metiers de base de son
//     type d'etablissement ;
//   - un metier encore porte par des comptes actifs ne se desactive pas ;
//   - chaque creation et modification va au journal, avec l'avant et l'apres ;
//   - la garde ne fait que restreindre : sans metier, on passe ; un metier ne
//     gouverne que les permissions de son metier de base.
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn() },
    metierStructure: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    journalAudit: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };

import { aLaPermission, creerMetier, exigerPermission, modifierMetier, permissionsValides, rolesBasePour } from '../src/services/metiers.service';

const ADMIN = { role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } };
const METIER = {
  id: 'm-1', nom: 'Secretaire medicale', description: null, roleBase: 'AGENT_ACCUEIL',
  permissions: ['ACCUEIL_ADMISSION', 'ACCUEIL_RENDEZ_VOUS'], actif: true, _count: { utilisateurs: 3 },
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
  prisma.metierStructure.create.mockResolvedValue(METIER);
  prisma.metierStructure.update.mockResolvedValue(METIER);
  prisma.metierStructure.findFirst.mockResolvedValue(METIER);
});

describe('les permissions cochees', () => {
  it('seulement celles du metier de base, dans l ordre de la liste', () => {
    expect(permissionsValides('AGENT_ACCUEIL', ['CAISSE_ENCAISSER', 'ACCUEIL_ADMISSION'])).toEqual(['ACCUEIL_ADMISSION', 'CAISSE_ENCAISSER']);
    expect(() => permissionsValides('CAISSIER', ['ACCUEIL_ADMISSION'])).toThrow(/ne permet pas/);
    expect(() => permissionsValides('AGENT_ACCUEIL', ['TOUT_FAIRE'])).toThrow(/inconnue/);
  });

  it('jamais d argent pour un soignant', () => {
    expect(() => permissionsValides('INFIRMIER', ['CAISSE_ENCAISSER'])).toThrow(ValidationError);
    expect(permissionsValides('INFIRMIER', ['LITS_VOIR', 'LITS_MENAGE'])).toEqual(['LITS_VOIR', 'LITS_MENAGE']);
    expect(() => permissionsValides('MEDECIN', ['LITS_MENAGE'])).toThrow(ValidationError);
  });

  it('les metiers de base suivent le type d etablissement', () => {
    expect(rolesBasePour('CLINIQUE')).toEqual(['AGENT_ACCUEIL', 'CAISSIER', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN']);
    expect(rolesBasePour('LABORATOIRE')).toEqual([]);
  });
});

describe('creer et modifier un metier', () => {
  it('l administrateur cree, et le journal le garde', async () => {
    await creerMetier('u-adm', { nom: '  secretaire   medicale ', roleBase: 'AGENT_ACCUEIL', permissions: ['ACCUEIL_RENDEZ_VOUS', 'ACCUEIL_ADMISSION'] });
    expect(prisma.metierStructure.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        idStructure: 'cl-1', nom: 'Secretaire medicale', nomCle: 'secretaire medicale', roleBase: 'AGENT_ACCUEIL',
        permissions: ['ACCUEIL_ADMISSION', 'ACCUEIL_RENDEZ_VOUS'], idCreePar: 'u-adm',
      }),
      select: expect.anything(),
    });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'METIER_CREE', idUtilisateur: 'u-adm', idRessource: 'm-1' }) });
  });

  it('pas un medecin ; pas un metier de base absent de l etablissement', async () => {
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ ...ADMIN, role: 'MEDECIN' });
    await expect(creerMetier('u-med', { nom: 'X metier', roleBase: 'AGENT_ACCUEIL', permissions: [] })).rejects.toBeInstanceOf(ForbiddenError);
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ ...ADMIN, structure: { type: 'LABORATOIRE' } });
    await expect(creerMetier('u-adm', { nom: 'X metier', roleBase: 'AGENT_ACCUEIL', permissions: [] })).rejects.toThrow(/type de structure/);
  });

  it('changer les permissions : le journal dit l avant, l apres et les comptes touches', async () => {
    await modifierMetier('u-adm', 'm-1', { permissions: ['ACCUEIL_RENDEZ_VOUS'] });
    expect(prisma.metierStructure.update).toHaveBeenCalledWith({ where: { id: 'm-1' }, data: { permissions: ['ACCUEIL_RENDEZ_VOUS'] }, select: expect.anything() });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'METIER_MODIFIE',
        metadonnees: expect.objectContaining({ avant: expect.objectContaining({ permissions: ['ACCUEIL_ADMISSION', 'ACCUEIL_RENDEZ_VOUS'] }), comptesTouches: 3 }),
      }),
    });
  });

  it('pas de desactivation tant que des comptes actifs l ont', async () => {
    await expect(modifierMetier('u-adm', 'm-1', { actif: false })).rejects.toBeInstanceOf(ConflictError);
    prisma.metierStructure.findFirst.mockResolvedValueOnce({ ...METIER, _count: { utilisateurs: 0 } });
    await modifierMetier('u-adm', 'm-1', { actif: false });
    expect(prisma.metierStructure.update).toHaveBeenCalledWith({ where: { id: 'm-1' }, data: { actif: false }, select: expect.anything() });
  });
});

describe('la garde : elle ne fait que restreindre', () => {
  it('sans metier, on passe', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ metier: null });
    expect(await aLaPermission('u-1', 'AGENT_ACCUEIL', 'CAISSE_ENCAISSER')).toBe(true);
  });

  it('avec un metier, seulement ce qui est coche', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ metier: { id: 'm-1', nom: 'Secretaire', permissions: ['ACCUEIL_ADMISSION'] } });
    expect(await aLaPermission('u-1', 'AGENT_ACCUEIL', 'ACCUEIL_ADMISSION')).toBe(true);
    expect(await aLaPermission('u-1', 'AGENT_ACCUEIL', 'CAISSE_ENCAISSER')).toBe(false);
  });

  it('un metier ne gouverne que les permissions de son metier de base', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ metier: { id: 'm-2', nom: 'Chef', permissions: [] } });
    // Une route d'accueil qu'un medecin emprunte : son metier ne la gouverne pas.
    expect(await aLaPermission('u-med', 'MEDECIN', 'ACCUEIL_ADMISSION')).toBe(true);
    expect(prisma.utilisateur.findUnique).not.toHaveBeenCalled();
    expect(await aLaPermission('u-med', 'MEDECIN', 'LITS_VOIR')).toBe(false);
  });

  it('la garde refuse avec un message clair', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ metier: { id: 'm-1', nom: 'Secretaire', permissions: [] } });
    const next = jest.fn();
    exigerPermission('CAISSE_ENCAISSER')({ user: { userId: 'u-1', role: 'AGENT_ACCUEIL' } } as never, {} as never, next);
    await new Promise((r) => setImmediate(r));
    expect(next).toHaveBeenCalledWith(expect.any(ForbiddenError));
    expect((next.mock.calls[0][0] as Error).message).toMatch(/Votre metier ne permet pas/);
  });
});
