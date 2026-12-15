// Les donnees de la structure en CSV (lot C des parametres, 2026-12-15).
import { exportStructureQuerySchema } from '../src/validators/api.schemas';
import { exporterRubrique, periodeExport, rubriquesExport, rubriquesPour } from '../src/services/export-structure.service';
import { personnelDe } from '../src/services/responsable-structure';
import { ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    structureSante: { findUnique: jest.fn() },
    utilisateur: { findMany: jest.fn() },
    acteTarife: { findMany: jest.fn() },
    sessionCaisse: { findMany: jest.fn() },
    evenementConnexion: { findMany: jest.fn() },
    stock: { findMany: jest.fn() },
    lotStock: { findMany: jest.fn() },
    journalAudit: { create: jest.fn() },
  },
}));
jest.mock('../src/services/apparence.service', () => ({
  membre: jest.fn(),
  structureDuMembre: (m: { idStructure: string | null }) => m.idStructure,
  estResponsable: (m: { role: string }) => m.role === 'ADMIN_STRUCTURE' || m.role === 'PHARMACIEN',
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const apparence = jest.requireMock('../src/services/apparence.service') as { membre: M };
const DIRECTEUR = { userId: 'dir-1', role: 'ADMIN_STRUCTURE' } as never;

function structure(type: string) {
  prisma.structureSante!.findUnique!.mockResolvedValue({ type });
}
/** Les lignes du fichier, sans le BOM ni la ligne vide finale. */
const lignes = (csv: string) => csv.replace(/^﻿/, '').split('\r\n').filter(Boolean);

beforeEach(() => {
  jest.clearAllMocks();
  apparence.membre.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
  structure('CLINIQUE');
});

describe('les rubriques', () => {
  it('selon le type de structure', () => {
    expect(rubriquesPour('CLINIQUE')).toEqual(['personnel', 'tarifs', 'caisse', 'connexions']);
    expect(rubriquesPour('PHARMACIE')).toEqual(['personnel', 'caisse', 'stock', 'lots', 'connexions']);
    expect(rubriquesPour('LABORATOIRE')).toEqual(['personnel', 'connexions']);
    expect(rubriquesPour('ASSURANCE')).toEqual(['personnel', 'connexions']);
  });

  it('le responsable seul', async () => {
    apparence.membre.mockResolvedValue({ role: 'AGENT_ACCUEIL', idStructure: 'st-1' });
    await expect(rubriquesExport({ userId: 'u-1' } as never)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(exporterRubrique({ userId: 'u-1' } as never, 'personnel')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.utilisateur!.findMany).not.toHaveBeenCalled();
  });

  it('une rubrique d un autre type de structure : introuvable', async () => {
    await expect(exporterRubrique(DIRECTEUR, 'stock')).rejects.toBeInstanceOf(NotFoundError);
    await expect(exporterRubrique(DIRECTEUR, 'patients')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.stock!.findMany).not.toHaveBeenCalled();
  });
});

describe('la periode', () => {
  const MAINTENANT = new Date('2026-12-15T10:00:00Z');

  it('trente jours jusqu a aujourd hui par defaut, le dernier jour inclus', () => {
    const { debut, fin, periode } = periodeExport(undefined, undefined, MAINTENANT);
    expect(periode).toEqual({ du: '2026-11-16', au: '2026-12-15' });
    expect(debut.toISOString()).toBe('2026-11-16T00:00:00.000Z');
    expect(fin.toISOString()).toBe('2026-12-16T00:00:00.000Z');
  });

  it('a l envers ou plus d un an : refuse', () => {
    expect(() => periodeExport('2026-12-15', '2026-12-01')).toThrow(ValidationError);
    expect(() => periodeExport('2025-01-01', '2026-12-15')).toThrow(ValidationError);
    expect(exportStructureQuerySchema.safeParse({ du: '15/12/2026' }).success).toBe(false);
    expect(exportStructureQuerySchema.safeParse({ du: '2026-12-01', idStructure: 'st-2' }).success).toBe(false);
  });
});

describe('les fichiers', () => {
  it('le personnel de sa structure, sans mot de passe, et l export au journal', async () => {
    prisma.utilisateur!.findMany!.mockResolvedValue([{
      prenom: 'Fanta', nom: 'Camara', role: 'AGENT_ACCUEIL', email: 'fanta@exemple.gn', telephone: '620000001', estActif: true,
      creeLe: new Date('2026-01-02T08:00:00Z'), derniereConnexion: null, pharmacienProfile: null,
    }]);
    const { contenu, nomFichier } = await exporterRubrique(DIRECTEUR, 'personnel');
    const args = prisma.utilisateur!.findMany!.mock.calls[0]![0];
    expect(args.where).toEqual(personnelDe('st-1'));
    expect(Object.keys(args.select)).not.toContain('motDePasseHash');
    expect(contenu.startsWith('﻿')).toBe(true);
    expect(lignes(contenu)).toEqual([
      'Prénom;Nom;Rôle;Rôle à l’officine;E-mail;Téléphone;Actif;Créé le;Dernière connexion',
      'Fanta;Camara;AGENT_ACCUEIL;;fanta@exemple.gn;620000001;oui;2026-01-02T08:00:00.000Z;',
    ]);
    expect(nomFichier).toMatch(/^personnel-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(prisma.journalAudit!.create).toHaveBeenCalledWith({ data: {
      action: 'EXPORT_DONNEES_STRUCTURE', ressource: 'structures', idRessource: 'st-1', idUtilisateur: 'dir-1',
      metadonnees: { rubrique: 'personnel', lignes: 1 },
    } });
  });

  it('la caisse sur la periode, avec le caissier et l ecart', async () => {
    prisma.sessionCaisse!.findMany!.mockResolvedValue([{
      ouverteLe: new Date('2026-12-01T07:00:00Z'), clotureeLe: new Date('2026-12-01T19:00:00Z'), statut: 'CLOTUREE',
      montantOuvertureGnf: 50000, montantEspecesEncaisseGnf: 300000, montantOrangeMoneyGnf: 0, montantMtnMomoGnf: 0,
      montantTheoriqueGnf: 350000, montantCompteGnf: 345000, ecartGnf: -5000, motifEcart: 'Monnaie rendue en trop',
      nombreVentesPayees: 12, nombreVentesEnAttente: 0, nombreVentesAnnulees: 1, utilisateur: { prenom: 'Mariama', nom: 'Sow' },
    }]);
    const { contenu, nomFichier } = await exporterRubrique(DIRECTEUR, 'caisse', '2026-12-01', '2026-12-07');
    expect(prisma.sessionCaisse!.findMany!.mock.calls[0]![0].where).toEqual({
      idStructure: 'st-1', ouverteLe: { gte: new Date('2026-12-01T00:00:00Z'), lt: new Date('2026-12-08T00:00:00Z') },
    });
    expect(lignes(contenu)[1]).toContain('Mariama Sow;CLOTUREE;50000;300000;0;0;350000;345000;-5000;Monnaie rendue en trop;12;0;1');
    expect(nomFichier).toBe('caisse-2026-12-01-au-2026-12-07.csv');
    expect(prisma.journalAudit!.create.mock.calls[0]![0].data.metadonnees).toEqual({ rubrique: 'caisse', lignes: 1, du: '2026-12-01', au: '2026-12-07' });
  });

  it('les connexions : l appareil decrit, jamais l identifiant tente', async () => {
    prisma.evenementConnexion!.findMany!.mockResolvedValue([{
      creeLe: new Date('2026-12-02T08:00:00Z'), type: 'CONNEXION_REUSSIE', ipAdresse: '41.223.0.1',
      userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
      utilisateur: { prenom: 'Fanta', nom: 'Camara', role: 'AGENT_ACCUEIL' },
    }]);
    const { contenu } = await exporterRubrique(DIRECTEUR, 'connexions', '2026-12-01', '2026-12-07');
    expect(Object.keys(prisma.evenementConnexion!.findMany!.mock.calls[0]![0].select)).not.toContain('identifiantHash');
    expect(lignes(contenu)[1]).toBe('2026-12-02T08:00:00.000Z;CONNEXION_REUSSIE;Fanta Camara;AGENT_ACCUEIL;41.223.0.1;Chrome;Android');
  });

  it('un tableur ne lit pas une formule cachee dans un libelle', async () => {
    prisma.acteTarife!.findMany!.mockResolvedValue([{ libelle: '=HYPERLINK("x")', categorie: 'CONSULTATION', specialite: null, prixGnf: 50000, actif: true, proposeEnLigne: false }]);
    const { contenu } = await exporterRubrique(DIRECTEUR, 'tarifs');
    expect(lignes(contenu)[1]!.startsWith('"\'=HYPERLINK(""x"")"')).toBe(true);
  });

  it('l officine : son stock et ses lots', async () => {
    structure('PHARMACIE');
    prisma.lotStock!.findMany!.mockResolvedValue([{
      numeroLot: 'L-42', quantite: 8, quantiteRecue: 20, datePeremption: new Date('2027-03-31T00:00:00Z'), prixAchatGnf: 1500,
      creeLe: new Date('2026-10-01T09:00:00Z'), stock: { medicament: { libelle: 'Paracetamol 500 mg', dci: 'paracetamol', forme: 'comprime', dosage: '500 mg' } },
    }]);
    const { contenu } = await exporterRubrique(DIRECTEUR, 'lots');
    expect(prisma.lotStock!.findMany!.mock.calls[0]![0].where).toEqual({ stock: { idStructure: 'st-1' } });
    expect(lignes(contenu)[1]).toBe('Paracetamol 500 mg;paracetamol;comprime;500 mg;L-42;8;20;2027-03-31;1500;2026-10-01T09:00:00.000Z');
  });

  it('trop de lignes : refuse, jamais tronque, et rien au journal', async () => {
    prisma.evenementConnexion!.findMany!.mockResolvedValue(Array.from({ length: 10_001 }, () => ({
      creeLe: new Date(), type: 'CONNEXION_REUSSIE', ipAdresse: null, userAgent: null, utilisateur: null,
    })));
    await expect(exporterRubrique(DIRECTEUR, 'connexions')).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.evenementConnexion!.findMany!.mock.calls[0]![0].take).toBe(10_001);
    expect(prisma.journalAudit!.create).not.toHaveBeenCalled();
  });
});
