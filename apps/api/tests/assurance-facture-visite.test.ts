// L'argent des cliniques, lot 5a : le tiers payant a la caisse (2026-12-03).
//
// Ce que ce fichier tient :
//   - le taux de la carte vaut pour tous les actes, sauf ceux que l'assureur
//     retire de ses contrats ; puis franchise, plafond, et jamais plus que le
//     net (la remise profite au patient) ;
//   - la carte doit etre celle du patient, l'identite sure, l'assureur
//     conventionne ; le controle est enregistre, refus compris ;
//   - le plafond restant tient compte de la pharmacie et des autres visites ;
//   - une compagnie ne fixe que ses propres exclusions.
import { calculerPartAssureur, resteAPayer } from '../src/services/part-assureur';
import { couverturePourFacture, definirExclusionsActes } from '../src/services/assurance.service';
import { JwtPayload } from '../src/types/auth.types';
import { NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn() },
    assureur: { findUnique: jest.fn() },
    structureSante: { findUnique: jest.fn() },
    structureAssureur: { findFirst: jest.fn() },
    contratAssurance: { findUnique: jest.fn() },
    adhesionAssurance: { findUnique: jest.fn() },
    personneAssuree: { findUnique: jest.fn() },
    controleEligibilite: { create: jest.fn() },
    venteComptoir: { aggregate: jest.fn() },
    factureVisite: { aggregate: jest.fn() },
    exclusionActeAssureur: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };

const CAISSIER = { userId: 'u-cai', role: 'CAISSIER', sessionId: 's' } as JwtPayload;
const AGENT = { userId: 'u-ag', role: 'ASSUREUR', sessionId: 's' } as JwtPayload;
const LE_3_DECEMBRE = new Date('2026-12-03T10:00:00Z');
const JETON = 'I'.repeat(43);
const FACTURE = { id: 'fv-1', idStructure: 'cl-1', idPatient: 'p-1' };

const CONTRAT = {
  id: 'ct-1', jetonCarte: JETON, numeroPolice: 'NSIA-001',
  tauxBasePourcent: 80, plafondAnnuelGnf: 0, franchiseGnf: 0,
  dateEffet: new Date('2026-01-01'), dateFin: new Date('2026-12-31'),
  carenceJours: 0, periodeGraceJours: 0, statut: 'ACTIF', idAssureur: 'as-1', idPatient: 'p-1',
  assureur: { id: 'as-1', nom: 'NSIA', code: 'NS', estActif: true, regles: [] },
  patient: { id: 'p-1', niveauIdentite: 'VERIFIEE', utilisateur: { prenom: 'Awa', nom: 'Diallo' } },
  reglesPersonnalisees: [],
};

const sans = { tauxPourcent: 80, franchiseGnf: 0, plafondRestantGnf: null, exclues: [] as string[] };
const CONSULT = { categorie: 'CONSULTATION', montantGnf: 100_000 };
const ECHO = { categorie: 'IMAGERIE', montantGnf: 50_000 };

describe('la part de l assureur', () => {
  it('le taux de la carte vaut pour tous les actes', () => {
    expect(calculerPartAssureur([CONSULT, ECHO], 150_000, 0, sans)).toEqual({ partGnf: 120_000, notes: [] });
  });

  it('un acte retire du contrat reste au patient', () => {
    const r = calculerPartAssureur([CONSULT, ECHO], 150_000, 0, { ...sans, exclues: ['IMAGERIE'] });
    expect(r.partGnf).toBe(80_000);
    expect(r.notes[0]).toMatch(/50 000 GNF d actes retires du contrat/);
  });

  it('franchise, puis plafond restant', () => {
    expect(calculerPartAssureur([CONSULT], 100_000, 0, { ...sans, franchiseGnf: 5_000 }).partGnf).toBe(75_000);
    expect(calculerPartAssureur([CONSULT], 100_000, 0, { ...sans, plafondRestantGnf: 30_000 }).partGnf).toBe(30_000);
    expect(calculerPartAssureur([CONSULT], 100_000, 0, { ...sans, plafondRestantGnf: 0 }).notes).toContain('Plafond annuel atteint : plus rien n est pris en charge');
  });

  it('la remise profite au patient : jamais plus que le net', () => {
    // Carte a 100 %, remise de 10 000 : l'assureur paie le net, pas le brut.
    expect(calculerPartAssureur([CONSULT], 100_000, 10_000, { ...sans, tauxPourcent: 100 }).partGnf).toBe(90_000);
    // A 80 %, la remise ne touche pas a la part de l'assureur.
    expect(calculerPartAssureur([CONSULT], 100_000, 10_000, sans).partGnf).toBe(80_000);
  });

  it('le patient ne doit que sa part', () => {
    expect(resteAPayer({ totalGnf: 100_000, remiseGnf: 0, partAssureurGnf: 80_000, payeGnf: 5_000 })).toBe(15_000);
    expect(resteAPayer({ totalGnf: 100_000, remiseGnf: 0, partAssureurGnf: 80_000, payeGnf: 20_000 })).toBe(0);
    expect(resteAPayer({ totalGnf: 100_000, remiseGnf: 0, payeGnf: 0 })).toBe(100_000);
  });
});

describe('la carte presentee a la caisse', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.contratAssurance.findUnique.mockResolvedValue(CONTRAT);
    prisma.adhesionAssurance.findUnique.mockResolvedValue(null);
    prisma.personneAssuree.findUnique.mockResolvedValue(null);
    prisma.structureSante.findUnique.mockResolvedValue({ id: 'cl-1', type: 'CLINIQUE', idStructureParente: null });
    prisma.structureAssureur.findFirst.mockResolvedValue({ id: 'conv-1' });
    prisma.controleEligibilite.create.mockResolvedValue({ id: 'ce-1' });
    prisma.venteComptoir.aggregate.mockResolvedValue({ _sum: { montantAssureGnf: 0 } });
    prisma.factureVisite.aggregate.mockResolvedValue({ _sum: { partAssureurGnf: null } });
  });

  it('accepte la carte du patient, conventionnee, et enregistre le controle', async () => {
    const c = await couverturePourFacture(CAISSIER, JETON, FACTURE, false, LE_3_DECEMBRE);
    expect(c).toEqual({
      idAssureur: 'as-1', idContratAssurance: 'ct-1', idAdhesionAssurance: null, numeroAssure: 'NSIA-001',
      tauxPourcent: 80, franchiseGnf: 0, plafondRestantGnf: null, idControle: 'ce-1',
    });
    expect(prisma.controleEligibilite.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eligible: true, idStructure: 'cl-1', idControlePar: 'u-cai', idPatient: 'p-1' }), select: { id: true },
    });
    // La convention se cherche sur l'etablissement lui-meme.
    expect(prisma.structureAssureur.findFirst.mock.calls[0][0].where).toEqual({ idAssureur: 'as-1', idStructure: { in: ['cl-1'] } });
  });

  it('2026-12-26 : un laboratoire ou un centre conventionne applique aussi la carte', async () => {
    for (const type of ['LABORATOIRE', 'CENTRE', 'POSTE']) {
      prisma.structureSante.findUnique.mockResolvedValueOnce({ id: 'cl-1', type, idStructureParente: null });
      const c = await couverturePourFacture(CAISSIER, JETON, FACTURE, false, LE_3_DECEMBRE);
      expect(c.tauxPourcent).toBe(80);
    }
  });

  it('le plafond restant compte la pharmacie et les autres visites, pas cette facture', async () => {
    prisma.contratAssurance.findUnique.mockResolvedValue({ ...CONTRAT, plafondAnnuelGnf: 500_000 });
    prisma.venteComptoir.aggregate.mockResolvedValue({ _sum: { montantAssureGnf: 300_000 } });
    prisma.factureVisite.aggregate.mockResolvedValue({ _sum: { partAssureurGnf: 150_000 } });
    const c = await couverturePourFacture(CAISSIER, JETON, FACTURE, false, LE_3_DECEMBRE);
    expect(c.plafondRestantGnf).toBe(50_000);
    expect(prisma.factureVisite.aggregate.mock.calls[0][0].where).toMatchObject({ idContratAssurance: 'ct-1', id: { not: 'fv-1' } });
  });

  it('refuse la carte d un autre patient', async () => {
    await expect(couverturePourFacture(CAISSIER, JETON, { ...FACTURE, idPatient: 'p-autre' }, false, LE_3_DECEMBRE))
      .rejects.toThrow(/pas celle du patient/);
    expect(prisma.controleEligibilite.create).not.toHaveBeenCalled();
  });

  it('exige la photo comparee quand la fiche en porte une', async () => {
    prisma.personneAssuree.findUnique.mockResolvedValue({ photo: 'p.jpg', numeroPiece: 'X', dateExpirationPiece: null });
    await expect(couverturePourFacture(CAISSIER, JETON, FACTURE, false, LE_3_DECEMBRE)).rejects.toThrow(/Comparez la photo/);
    await expect(couverturePourFacture(CAISSIER, JETON, FACTURE, true, LE_3_DECEMBRE)).resolves.toMatchObject({ idAssureur: 'as-1' });
  });

  it('sans convention : refus, mais le controle est enregistre', async () => {
    prisma.structureAssureur.findFirst.mockResolvedValue(null);
    await expect(couverturePourFacture(CAISSIER, JETON, FACTURE, false, LE_3_DECEMBRE)).rejects.toThrow(/pas de convention/);
    expect(prisma.controleEligibilite.create).toHaveBeenCalledWith({ data: expect.objectContaining({ eligible: false }), select: { id: true } });
  });

  it('une carte expiree ou inconnue ne paie rien', async () => {
    await expect(couverturePourFacture(CAISSIER, JETON, FACTURE, false, new Date('2027-02-01T10:00:00Z'))).rejects.toBeInstanceOf(ValidationError);
    prisma.contratAssurance.findUnique.mockResolvedValue(null);
    await expect(couverturePourFacture(CAISSIER, JETON, FACTURE, false, LE_3_DECEMBRE)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('les actes retires des contrats', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockResolvedValue([]);
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'st-as' });
    prisma.assureur.findUnique.mockResolvedValue({ id: 'as-1' });
    prisma.exclusionActeAssureur.findMany.mockResolvedValue([{ categorie: 'IMAGERIE' }]);
  });

  it('la compagnie remplace sa liste, sans doublon', async () => {
    const liste = await definirExclusionsActes(AGENT, { categories: ['IMAGERIE', 'IMAGERIE', 'CHIRURGIE'] });
    expect(prisma.exclusionActeAssureur.deleteMany).toHaveBeenCalledWith({ where: { idAssureur: 'as-1', categorie: { notIn: ['IMAGERIE', 'CHIRURGIE'] } } });
    expect(prisma.exclusionActeAssureur.createMany).toHaveBeenCalledWith({
      data: [{ idAssureur: 'as-1', categorie: 'IMAGERIE', idCreePar: 'u-ag' }, { idAssureur: 'as-1', categorie: 'CHIRURGIE', idCreePar: 'u-ag' }],
      skipDuplicates: true,
    });
    expect(liste).toEqual(['IMAGERIE']);
  });
});
