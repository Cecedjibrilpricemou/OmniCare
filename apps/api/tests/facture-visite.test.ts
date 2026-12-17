// L'argent des cliniques, lot 2 : la facture de la visite (2026-12-02).
//
// Ce que ce fichier tient :
//   - seuls l'accueil et l'administrateur lisent et modifient la facture ;
//     le medecin ne voit aucun montant ;
//   - chaque ligne fige le nom et le prix du moment ;
//   - un examen fait au laboratoire de l'etablissement entre dans la
//     facture, au prix de son plateau ; un laboratoire exterieur, non ;
//   - une ligne s'annule avec un motif, une analyse annulee annule la sienne ;
//   - une facture close ne bouge plus.
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn() },
    episodeSoins: { findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    acteTarife: { findFirst: jest.fn(), findMany: jest.fn() },
    plateauTechnique: { findMany: jest.fn() },
    factureVisite: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
    ligneFactureVisite: { create: jest.fn(), createMany: jest.fn(), aggregate: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
    sejour: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'FV-2026-000001') }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };

import {
  actesFacturables, ajouterActe, annulerLigne, annulerLignesDeDemande, facturerAuLaboratoire, facturerConsultation, facturerExamensInternes,
  fermerVisitesDuLaboratoire, lireFacture, resteDuAuLaboratoire, retirerDuLaboratoire,
} from '../src/services/facture-visite.service';

const ACCUEIL = { userId: 'u-acc', role: 'AGENT_ACCUEIL' } as never;
const MEDECIN = { userId: 'u-med', role: 'MEDECIN' } as never;
const EPISODE = { id: 'ep-1', idStructure: 'cl-1', idPatient: 'p-1', statut: 'OUVERT' };
const CONSULTATION = { id: 'a-1', libelle: 'Consultation de médecine générale', categorie: 'CONSULTATION', prixGnf: 50000 };
const tx = prisma as never;

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1' });
  prisma.episodeSoins.findFirst.mockResolvedValue(EPISODE);
  prisma.factureVisite.findUnique.mockResolvedValue(null);
  prisma.factureVisite.create.mockResolvedValue({ id: 'fv-1' });
  prisma.ligneFactureVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 50000 } });
});

describe('qui voit la facture', () => {
  it('pas le medecin', async () => {
    await expect(lireFacture(MEDECIN, 'ep-1')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(actesFacturables(MEDECIN)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(ajouterActe(MEDECIN, 'ep-1', { idActe: 'a-1' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('l accueil ne voit que les actes actifs de son etablissement', async () => {
    prisma.acteTarife.findMany.mockResolvedValue([]);
    await actesFacturables(ACCUEIL);
    expect(prisma.acteTarife.findMany.mock.calls[0][0].where).toEqual({ idStructure: 'cl-1', actif: true });
  });
});

describe('a l admission', () => {
  it('la consultation ouvre la facture, nom et prix figes', async () => {
    prisma.acteTarife.findFirst.mockResolvedValue(CONSULTATION);
    await facturerConsultation(tx, EPISODE, 'a-1', 'u-acc');
    expect(prisma.factureVisite.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { numero: 'FV-2026-000001', idEpisode: 'ep-1', idStructure: 'cl-1', idPatient: 'p-1' },
    }));
    expect(prisma.ligneFactureVisite.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ source: 'ACTE', idActe: 'a-1', libelle: 'Consultation de médecine générale', prixUnitaireGnf: 50000, quantite: 1, montantGnf: 50000 }),
    });
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: { totalGnf: 50000 } });
  });

  it('refuse un soin a la place d une consultation, et un acte desactive ou d ailleurs', async () => {
    prisma.acteTarife.findFirst.mockResolvedValueOnce({ ...CONSULTATION, categorie: 'SOIN' });
    await expect(facturerConsultation(tx, EPISODE, 'a-1', 'u-acc')).rejects.toBeInstanceOf(ValidationError);
    prisma.acteTarife.findFirst.mockResolvedValueOnce(null);
    await expect(facturerConsultation(tx, EPISODE, 'a-x', 'u-acc')).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.acteTarife.findFirst.mock.calls[1][0].where).toEqual({ id: 'a-x', idStructure: 'cl-1', actif: true });
  });
});

describe('les analyses', () => {
  const DEMANDE = { idLaboratoire: 'cl-1', lignes: [
    { id: 'ld-1', idExamen: 'nfs', examen: { libelle: 'NFS' } },
    { id: 'ld-2', idExamen: 'glyc', examen: { libelle: 'Glycémie' } },
  ] };

  it('un examen fait sur place entre au prix du plateau ; sans prix, a 0', async () => {
    prisma.plateauTechnique.findMany.mockResolvedValue([{ idExamen: 'nfs', prixGnf: 40000 }, { idExamen: 'glyc', prixGnf: null }]);
    await facturerExamensInternes(tx, EPISODE, DEMANDE, 'u-med');
    expect(prisma.ligneFactureVisite.createMany).toHaveBeenCalledWith({ data: [
      expect.objectContaining({ source: 'EXAMEN', idLigneDemande: 'ld-1', libelle: 'NFS', prixUnitaireGnf: 40000, montantGnf: 40000 }),
      expect.objectContaining({ idLigneDemande: 'ld-2', libelle: 'Glycémie', prixUnitaireGnf: 0, montantGnf: 0 }),
    ] });
  });

  it('un laboratoire exterieur facture lui-meme : rien ici', async () => {
    await facturerExamensInternes(tx, EPISODE, { ...DEMANDE, idLaboratoire: 'labo-ext' }, 'u-med');
    expect(prisma.ligneFactureVisite.createMany).not.toHaveBeenCalled();
    expect(prisma.factureVisite.create).not.toHaveBeenCalled();
  });

  it('une analyse annulee annule ses lignes, sauf sur une facture close', async () => {
    prisma.ligneFactureVisite.findMany.mockResolvedValue([
      { id: 'l-1', idFacture: 'fv-1', facture: { statut: 'OUVERTE' } },
      { id: 'l-2', idFacture: 'fv-2', facture: { statut: 'CLOTUREE' } },
    ]);
    await annulerLignesDeDemande(tx, 'da-1', 'erreur de prescription', 'u-med');
    expect(prisma.ligneFactureVisite.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['l-1'] } },
      data: expect.objectContaining({ motifAnnulation: 'Analyse annulee : erreur de prescription', idAnnulePar: 'u-med' }),
    });
    // 2026-12-16 : la visite ouverte pour elle au laboratoire autonome tombe aussi.
    expect(prisma.episodeSoins.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ statut: 'ANNULE' }) }));
  });
});

// 2026-12-16 : une demande venue d'un autre etablissement se paie au
// laboratoire autonome qui la fait.
describe('le laboratoire autonome fait payer ses analyses', () => {
  const VENUE_D_AILLEURS = {
    id: 'da-1', numero: 'DA-2026-000009', idPatient: 'p-1', idLaboratoire: 'labo-1', episode: { idStructure: 'cl-1' },
    lignes: [{ id: 'ld-1', idExamen: 'nfs', examen: { libelle: 'NFS' } }],
  };

  beforeEach(() => {
    prisma.ligneFactureVisite.count.mockResolvedValue(0);
    prisma.episodeSoins.create.mockResolvedValue({ id: 'ep-labo' });
    prisma.plateauTechnique.findMany.mockResolvedValue([{ idExamen: 'nfs', prixGnf: 40000 }]);
  });

  it('ouvre sa propre visite, et y facture les examens au prix de son plateau', async () => {
    await facturerAuLaboratoire(tx, VENUE_D_AILLEURS, 'u-lab');
    expect(prisma.episodeSoins.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ idStructure: 'labo-1', idPatient: 'p-1', statut: 'EN_COURS', motif: 'Analyses DA-2026-000009', idOuvertPar: 'u-lab' }),
    }));
    expect(prisma.factureVisite.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ idEpisode: 'ep-labo', idStructure: 'labo-1' }) }));
    expect(prisma.ligneFactureVisite.createMany).toHaveBeenCalledWith({ data: [
      expect.objectContaining({ idFacture: 'fv-1', idLigneDemande: 'ld-1', prixUnitaireGnf: 40000 }),
    ] });
  });

  it('rien pour une demande faite sur place : l etablissement l a deja facturee', async () => {
    await facturerAuLaboratoire(tx, { ...VENUE_D_AILLEURS, episode: { idStructure: 'labo-1' } }, 'u-lab');
    expect(prisma.episodeSoins.create).not.toHaveBeenCalled();
  });

  it('rien deux fois : une demande deja facturee ne l est pas de nouveau', async () => {
    prisma.ligneFactureVisite.count.mockResolvedValue(1);
    await facturerAuLaboratoire(tx, VENUE_D_AILLEURS, 'u-lab');
    expect(prisma.episodeSoins.create).not.toHaveBeenCalled();
    expect(prisma.ligneFactureVisite.createMany).not.toHaveBeenCalled();
  });

  it('le reste a payer : nul sans facture, sinon la somme des restes', async () => {
    prisma.factureVisite.findMany.mockResolvedValueOnce([]);
    expect(await resteDuAuLaboratoire(tx, 'da-1', 'labo-1')).toBeNull();
    prisma.factureVisite.findMany.mockResolvedValueOnce([{ totalGnf: 40000, remiseGnf: 0, payeGnf: 10000, partAssureurGnf: 0 }]);
    expect(await resteDuAuLaboratoire(tx, 'da-1', 'labo-1')).toBe(30000);
  });

  it('validee, la visite du laboratoire est close ; seul un laboratoire autonome est touche', async () => {
    await fermerVisitesDuLaboratoire(tx, 'da-1', 'CLOS');
    expect(prisma.episodeSoins.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ structure: { type: 'LABORATOIRE' }, factureVisite: { lignes: { some: { ligneDemande: { idDemande: 'da-1' } } } } }),
      data: expect.objectContaining({ statut: 'CLOS' }),
    });
  });

  it('renvoyee ailleurs : ses lignes sont annulees et detachees, pour que le suivant la facture', async () => {
    prisma.ligneFactureVisite.findMany.mockResolvedValue([{ id: 'l-1', idFacture: 'fv-9', annuleeLe: null }]);
    await retirerDuLaboratoire(tx, 'da-1', 'labo-1', 'automate en panne', 'u-lab');
    expect(prisma.ligneFactureVisite.update).toHaveBeenCalledWith({
      where: { id: 'l-1' },
      data: expect.objectContaining({ idLigneDemande: null, motifAnnulation: 'Demande renvoyee : automate en panne', idAnnulePar: 'u-lab' }),
    });
    expect(prisma.episodeSoins.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ statut: 'ANNULE' }) }));
  });
});

describe('l accueil ajoute et annule', () => {
  it('ajoute un acte avec sa quantite', async () => {
    prisma.acteTarife.findFirst.mockResolvedValue({ id: 'a-2', libelle: 'Injection', categorie: 'SOIN', prixGnf: 5000 });
    prisma.factureVisite.findUnique
      .mockResolvedValueOnce({ id: 'fv-1', statut: 'OUVERTE' })
      // Lot 5 : le recalcul de la part de l'assureur ; sans carte, rien a faire.
      .mockResolvedValueOnce({ totalGnf: 65000, remiseGnf: 0, partAssureurGnf: 0, idAssureur: null, tauxAssurancePourcent: null, lignes: [] })
      .mockResolvedValueOnce({
        id: 'fv-1', numero: 'FV-2026-000001', statut: 'OUVERTE', totalGnf: 65000, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 0, creeLe: new Date(), lignes: [], assureur: null,
      });
    const vue = await ajouterActe(ACCUEIL, 'ep-1', { idActe: 'a-2', quantite: 3 });
    expect(prisma.ligneFactureVisite.create).toHaveBeenCalledWith({ data: expect.objectContaining({ prixUnitaireGnf: 5000, quantite: 3, montantGnf: 15000 }) });
    expect(vue.totalGnf).toBe(65000);
  });

  it('refuse une quantite folle, une visite annulee, une facture close', async () => {
    await expect(ajouterActe(ACCUEIL, 'ep-1', { idActe: 'a-2', quantite: 0 })).rejects.toBeInstanceOf(ValidationError);
    prisma.episodeSoins.findFirst.mockResolvedValueOnce({ ...EPISODE, statut: 'ANNULE' });
    await expect(ajouterActe(ACCUEIL, 'ep-1', { idActe: 'a-2' })).rejects.toBeInstanceOf(ConflictError);
    prisma.acteTarife.findFirst.mockResolvedValue({ id: 'a-2', libelle: 'Injection', categorie: 'SOIN', prixGnf: 5000 });
    prisma.factureVisite.findUnique.mockResolvedValueOnce({ id: 'fv-1', statut: 'CLOTUREE' });
    await expect(ajouterActe(ACCUEIL, 'ep-1', { idActe: 'a-2' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('annule une ligne avec un motif, jamais sans', async () => {
    await expect(annulerLigne(ACCUEIL, 'l-1', 'x')).rejects.toBeInstanceOf(ValidationError);
    prisma.ligneFactureVisite.findFirst.mockResolvedValue({ id: 'l-1', annuleeLe: null, idFacture: 'fv-1', facture: { statut: 'OUVERTE', idEpisode: 'ep-1' } });
    prisma.factureVisite.findUnique.mockResolvedValue({ id: 'fv-1', numero: 'FV-2026-000001', statut: 'OUVERTE', totalGnf: 0, creeLe: new Date(), lignes: [] });
    await annulerLigne(ACCUEIL, 'l-1', 'saisie en double');
    expect(prisma.ligneFactureVisite.update).toHaveBeenCalledWith({
      where: { id: 'l-1' }, data: expect.objectContaining({ motifAnnulation: 'saisie en double', idAnnulePar: 'u-acc' }),
    });
    expect(prisma.ligneFactureVisite.findFirst.mock.calls[0][0].where).toEqual({ id: 'l-1', facture: { idStructure: 'cl-1' } });
  });
});
