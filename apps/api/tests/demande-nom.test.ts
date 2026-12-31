// Le changement de nom d'une structure (2026-12-31).
//
// Ce fichier tient :
//   - seul le responsable de la structure demande, avec un objectif et une
//     explication ; une seule demande en attente a la fois ;
//   - le super admin voit toutes les demandes, valide (en corrigeant au
//     besoin le nom) ou refuse avec une raison ; jamais deux fois ;
//   - il peut aussi renommer directement, et ce renommage est garde ;
//   - chaque changement passe par le journal d'audit, et chacun est prevenu ;
//   - le nom ne se change plus par la modification generale d'une structure.
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';
import { creerDemandeNomSchema, renommerStructureSchema, updateStructureSchema } from '../src/validators/api.schemas';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    structureSante: { findUnique: jest.fn(), update: jest.fn() },
    demandeChangementNom: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
    journalAudit: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/apparence.service', () => ({
  membre: jest.fn(),
  structureDuMembre: (m: { idStructure: string | null }) => m.idStructure,
  estResponsable: (m: { role: string }) => m.role === 'ADMIN_STRUCTURE',
}));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerCourrielChangementNom: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };
const { membre } = jest.requireMock('../src/services/apparence.service') as { membre: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const { envoyerCourrielChangementNom } = jest.requireMock('../src/services/email.service') as { envoyerCourrielChangementNom: M };

import {
  accepterDemandeNom, annoncesEnCours, compterDemandesNomEnAttente, demanderChangementNom,
  listerDemandesNom, maDemandeNom, refuserDemandeNom, renommerStructure,
} from '../src/services/demande-nom.service';

const RESPONSABLE = { userId: 'u-resp', role: 'ADMIN_STRUCTURE' } as never;
const SUPER = { userId: 'u-super', role: 'SUPER_ADMIN' } as never;
const DTO = { nomDemande: '  Clinique   Test  Alpha ', objectif: 'PHASE_TEST' as const, explication: 'Nous testons la plateforme sans notre vrai nom.' };
const LIGNE = {
  id: 'dn-1', ancienNom: 'Clinique Reelle', nomDemande: 'Clinique Test Alpha', nomRetenu: null, objectif: 'PHASE_TEST',
  explication: DTO.explication, statut: 'EN_ATTENTE', motifRefus: null, creeLe: new Date('2026-12-31T08:00:00Z'), traiteeLe: null,
  idStructure: 'st-1', idDemandeur: 'u-resp',
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  membre.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
  prisma.structureSante.findUnique.mockResolvedValue({ id: 'st-1', nom: 'Clinique Reelle', supprimeeLe: null });
  prisma.structureSante.update.mockResolvedValue({});
  prisma.demandeChangementNom.findFirst.mockResolvedValue(null);
  prisma.demandeChangementNom.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...LIGNE, ...data }));
  prisma.demandeChangementNom.findUnique.mockResolvedValue(LIGNE);
  prisma.demandeChangementNom.findMany.mockResolvedValue([]);
  prisma.demandeChangementNom.updateMany.mockResolvedValue({ count: 1 });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-super', email: 'super@exemple.test', prenom: 'Sam', nom: 'Admin', langue: 'fr' }]);
  prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u-resp', email: 'resp@exemple.test', prenom: 'Awa', nom: 'Diallo', langue: 'fr' });
});

describe('les schemas', () => {
  it('une demande : un nom, un objectif connu, une explication de 10 caracteres au moins', () => {
    expect(creerDemandeNomSchema.safeParse(DTO).success).toBe(true);
    expect(creerDemandeNomSchema.safeParse({ ...DTO, objectif: 'CAPRICE' }).success).toBe(false);
    expect(creerDemandeNomSchema.safeParse({ ...DTO, explication: 'court' }).success).toBe(false);
    expect(creerDemandeNomSchema.safeParse({ ...DTO, nomDemande: 'X' }).success).toBe(false);
  });

  it('le renommage direct demande aussi un objectif et une explication', () => {
    expect(renommerStructureSchema.safeParse({ nom: 'Clinique Test', objectif: 'PHASE_TEST', explication: 'Nom fictif pendant les tests.' }).success).toBe(true);
    expect(renommerStructureSchema.safeParse({ nom: 'Clinique Test' }).success).toBe(false);
  });

  it('la modification generale d une structure ne change plus son nom : il a son propre circuit', () => {
    expect(updateStructureSchema.safeParse({ nom: 'Autre nom' }).success).toBe(false);
    expect(updateStructureSchema.safeParse({ estActive: true }).success).toBe(true);
  });
});

describe('la structure demande', () => {
  it('cree la demande, le nom nettoye, avec l ancien nom garde', async () => {
    const d = await demanderChangementNom(RESPONSABLE, DTO);
    expect(prisma.demandeChangementNom.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      idStructure: 'st-1', idDemandeur: 'u-resp', ancienNom: 'Clinique Reelle', nomDemande: 'Clinique Test Alpha',
      objectif: 'PHASE_TEST', explication: DTO.explication,
    }) }));
    expect(d.statut).toBe('EN_ATTENTE');
    expect(typeof d.creeLe).toBe('string');
  });

  it('previent les super admins, dans l application et par e-mail', async () => {
    await demanderChangementNom(RESPONSABLE, DTO);
    await annoncesEnCours();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'u-super', type: 'DEMANDE_NOM', lienAction: '/admin/demandes-nom',
    }));
    expect(envoyerCourrielChangementNom).toHaveBeenCalledWith(expect.objectContaining({
      destinataire: 'super@exemple.test', evenement: 'DEMANDEE', ancienNom: 'Clinique Reelle', nouveauNom: 'Clinique Test Alpha',
    }));
  });

  it('journalise la demande', async () => {
    await demanderChangementNom(RESPONSABLE, DTO);
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'DEMANDE_CHANGEMENT_NOM', ressource: 'structures', idRessource: 'st-1', idUtilisateur: 'u-resp',
    }) });
  });

  it('une seule demande en attente a la fois', async () => {
    prisma.demandeChangementNom.findFirst.mockResolvedValue({ id: 'dn-0' });
    await expect(demanderChangementNom(RESPONSABLE, DTO)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.demandeChangementNom.create).not.toHaveBeenCalled();
  });

  it('le meme nom, a la casse et aux espaces pres, n est pas un changement', async () => {
    await expect(demanderChangementNom(RESPONSABLE, { ...DTO, nomDemande: ' clinique  REELLE ' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('le reste de l equipe ne demande pas', async () => {
    membre.mockResolvedValue({ role: 'MEDECIN', idStructure: 'st-1' });
    await expect(demanderChangementNom(RESPONSABLE, DTO)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('voit sa derniere demande, ou rien', async () => {
    expect(await maDemandeNom(RESPONSABLE)).toBeNull();
    prisma.demandeChangementNom.findFirst.mockResolvedValue({ ...LIGNE, statut: 'REFUSEE', motifRefus: 'Nom deja pris', traiteeLe: new Date() });
    const d = await maDemandeNom(RESPONSABLE);
    expect(d).toMatchObject({ statut: 'REFUSEE', motifRefus: 'Nom deja pris' });
    expect(prisma.demandeChangementNom.findFirst.mock.calls[1][0].where).toEqual({ idStructure: 'st-1', statut: { not: 'DIRECTE' } });
  });
});

describe('le super admin decide', () => {
  it('voit toutes les demandes, filtrees ou non, avec la structure et le demandeur', async () => {
    prisma.demandeChangementNom.findMany.mockResolvedValue([{ ...LIGNE, structure: { id: 'st-1', nom: 'Clinique Reelle', type: 'CLINIQUE' }, demandeur: { prenom: 'Awa', nom: 'Diallo' }, traitePar: null }]);
    const toutes = await listerDemandesNom(undefined);
    expect(prisma.demandeChangementNom.findMany.mock.calls[0][0].where).toEqual({});
    expect(toutes[0]).toMatchObject({ structure: { nom: 'Clinique Reelle' }, demandeur: { prenom: 'Awa' } });
    await listerDemandesNom('EN_ATTENTE');
    expect(prisma.demandeChangementNom.findMany.mock.calls[1][0].where).toEqual({ statut: 'EN_ATTENTE' });
  });

  it('compte les demandes en attente', async () => {
    prisma.demandeChangementNom.count.mockResolvedValue(3);
    expect(await compterDemandesNomEnAttente()).toBe(3);
    expect(prisma.demandeChangementNom.count).toHaveBeenCalledWith({ where: { statut: 'EN_ATTENTE' } });
  });

  it('valide : le nom change, la demande est close, le journal garde avant et apres', async () => {
    await accepterDemandeNom(SUPER, 'dn-1', {});
    expect(prisma.demandeChangementNom.updateMany).toHaveBeenCalledWith({
      where: { id: 'dn-1', statut: 'EN_ATTENTE' },
      data: expect.objectContaining({ statut: 'ACCEPTEE', nomRetenu: 'Clinique Test Alpha', idTraitePar: 'u-super' }),
    });
    expect(prisma.structureSante.update).toHaveBeenCalledWith({ where: { id: 'st-1' }, data: { nom: 'Clinique Test Alpha' } });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'STRUCTURE_RENOMMEE', idRessource: 'st-1', idUtilisateur: 'u-super',
      metadonnees: expect.objectContaining({ avant: 'Clinique Reelle', apres: 'Clinique Test Alpha', idDemande: 'dn-1', objectif: 'PHASE_TEST' }),
    }) });
  });

  it('valide en corrigeant le nom demande', async () => {
    await accepterDemandeNom(SUPER, 'dn-1', { nomRetenu: ' Clinique  Beta ' });
    expect(prisma.structureSante.update).toHaveBeenCalledWith({ where: { id: 'st-1' }, data: { nom: 'Clinique Beta' } });
  });

  it('previent le demandeur de la decision', async () => {
    await accepterDemandeNom(SUPER, 'dn-1', {});
    await annoncesEnCours();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-resp', type: 'DEMANDE_NOM_TRAITEE' }));
    expect(envoyerCourrielChangementNom).toHaveBeenCalledWith(expect.objectContaining({ destinataire: 'resp@exemple.test', evenement: 'ACCEPTEE' }));
  });

  it('deux super admins en meme temps : un seul valide', async () => {
    prisma.demandeChangementNom.updateMany.mockResolvedValue({ count: 0 });
    await expect(accepterDemandeNom(SUPER, 'dn-1', {})).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.structureSante.update).not.toHaveBeenCalled();
  });

  it('une demande deja traitee ou introuvable ne se rejoue pas', async () => {
    prisma.demandeChangementNom.findUnique.mockResolvedValueOnce({ ...LIGNE, statut: 'REFUSEE' });
    await expect(accepterDemandeNom(SUPER, 'dn-1', {})).rejects.toBeInstanceOf(ConflictError);
    prisma.demandeChangementNom.findUnique.mockResolvedValueOnce(null);
    await expect(refuserDemandeNom(SUPER, 'dn-x', 'Motif suffisant')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuse avec une raison, que la structure lira ; le nom ne change pas', async () => {
    await refuserDemandeNom(SUPER, 'dn-1', '  Le nom ressemble a une autre structure ');
    expect(prisma.demandeChangementNom.updateMany).toHaveBeenCalledWith({
      where: { id: 'dn-1', statut: 'EN_ATTENTE' },
      data: expect.objectContaining({ statut: 'REFUSEE', motifRefus: 'Le nom ressemble a une autre structure', idTraitePar: 'u-super' }),
    });
    expect(prisma.structureSante.update).not.toHaveBeenCalled();
    await annoncesEnCours();
    expect(envoyerCourrielChangementNom).toHaveBeenCalledWith(expect.objectContaining({ evenement: 'REFUSEE', motif: 'Le nom ressemble a une autre structure' }));
  });
});

describe('le super admin renomme directement', () => {
  const RENOMMAGE = { nom: 'Clinique Test Gamma', objectif: 'PHASE_TEST' as const, explication: 'Nom fictif pendant les tests.' };

  it('le nom change, et le renommage reste visible parmi les demandes', async () => {
    await renommerStructure(SUPER, 'st-1', RENOMMAGE);
    expect(prisma.demandeChangementNom.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      statut: 'DIRECTE', ancienNom: 'Clinique Reelle', nomDemande: 'Clinique Test Gamma', nomRetenu: 'Clinique Test Gamma',
      idDemandeur: 'u-super', idTraitePar: 'u-super', idStructure: 'st-1',
    }) }));
    expect(prisma.structureSante.update).toHaveBeenCalledWith({ where: { id: 'st-1' }, data: { nom: 'Clinique Test Gamma' } });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'STRUCTURE_RENOMMEE' }) });
  });

  it('une structure supprimee ou introuvable ne se renomme pas', async () => {
    prisma.structureSante.findUnique.mockResolvedValueOnce({ id: 'st-1', nom: 'X', supprimeeLe: new Date() });
    await expect(renommerStructure(SUPER, 'st-1', RENOMMAGE)).rejects.toBeInstanceOf(ValidationError);
    prisma.structureSante.findUnique.mockResolvedValueOnce(null);
    await expect(renommerStructure(SUPER, 'st-x', RENOMMAGE)).rejects.toBeInstanceOf(NotFoundError);
  });
});
