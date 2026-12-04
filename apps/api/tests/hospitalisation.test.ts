// L'argent des cliniques, lot 7a : l'hospitalisation (2026-12-04).
//
// Ce que ce fichier tient :
//   - le medecin decide, l'accueil ou l'infirmier installe, le medecin sort ;
//   - un lit : actif, libre, inoccupe ; une chambre d'un autre genre se force
//     avec un motif ;
//   - l'entree dans un lit fige la categorie et le prix du moment ;
//   - un transfert ferme un passage et en ouvre un autre ; le lit quitte, comme
//     celui de la sortie, passe a nettoyer ;
//   - les soignants ne voient pas les prix.
import { ConflictError, ForbiddenError, NotFoundError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    episodeSoins: { findFirst: jest.fn() },
    serviceHospitalier: { findFirst: jest.fn(), findMany: jest.fn() },
    sejour: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), findUniqueOrThrow: jest.fn() },
    factureVisite: { findUniqueOrThrow: jest.fn() },
    lit: { findFirst: jest.fn(), update: jest.fn() },
    mouvementLit: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'HO-2026-000001') }));
jest.mock('../src/services/facture-visite.service', () => ({ facturerNuits: jest.fn(async () => 'fv-1'), factureDe: jest.fn(async () => 'fv-1') }));
jest.mock('../src/services/tarifs-clinique.service', () => ({ lireReglesDeLaStructure: jest.fn(async () => ({ cautionHospitalisationGnf: 0 })) }));
jest.mock('../src/services/caisse-clinique.service', () => ({ accordDeLAdministrateur: jest.fn() }));
jest.mock('../src/services/part-assureur', () => ({ ...jest.requireActual('../src/services/part-assureur'), recalculerPartAssureur: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };

import { annuler, hospitaliser, installer, lister, noterAccordAssureur, sortie, transferer, validerSortie } from '../src/services/hospitalisation.service';
const { facturerNuits } = jest.requireMock('../src/services/facture-visite.service') as { facturerNuits: M };
const { accordDeLAdministrateur } = jest.requireMock('../src/services/caisse-clinique.service') as { accordDeLAdministrateur: M };
const { recalculerPartAssureur } = jest.requireMock('../src/services/part-assureur') as { recalculerPartAssureur: M };
const { factureDe } = jest.requireMock('../src/services/facture-visite.service') as { factureDe: M };
const { lireReglesDeLaStructure } = jest.requireMock('../src/services/tarifs-clinique.service') as { lireReglesDeLaStructure: M };

const qui = (role: string, userId = 'u-1') => ({ userId, role, sessionId: 's' }) as never;
const SEJOUR = (p: Record<string, unknown> = {}) => ({
  id: 'ho-1', numero: 'HO-2026-000001', statut: 'A_INSTALLER', idEpisode: 'ep-1', consigne: null, decideLe: new Date(), entreeLe: null, sortieLe: null, modeSortie: null,
  idDecidePar: 'u-med', idServiceSouhaite: null, sortieDecideeLe: null, accordAssureurNumero: null, accordAssureurPlafondGnf: null,
  episode: { numero: 'EP-1', factureVisite: { totalGnf: 300000, remiseGnf: 0, payeGnf: 100000, partAssureurGnf: 0, idAssureur: null } },
  patient: { id: 'p-1', sexe: 'M', utilisateur: { prenom: 'Moussa', nom: 'Camara' } },
  mouvements: [] as unknown[],
  ...p,
});
const LIT = (p: Record<string, unknown> = {}) => ({
  id: 'l-a', lettre: 'A', etat: 'LIBRE', mouvements: [],
  chambre: { numero: '101', genre: 'MIXTE', categorie: { nom: 'VIP', prixNuitGnf: 300000 } },
  ...p,
});
const EN_COURS = () => SEJOUR({
  statut: 'EN_COURS', entreeLe: new Date(),
  mouvements: [{ id: 'mv-1', codeLit: '101-A', categorie: 'VIP', prixNuitGnf: 300000, debut: new Date(), fin: null, motifGenre: null, idLit: 'l-a', lit: { chambre: { service: { nom: 'Medecine' } } } }],
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1', metier: null });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-med', prenom: 'Dr', nom: 'Bah' }]);
  prisma.serviceHospitalier.findMany.mockResolvedValue([]);
  prisma.sejour.create.mockResolvedValue({ id: 'ho-1' });
  prisma.sejour.updateMany.mockResolvedValue({ count: 1 });
  prisma.sejour.findFirst.mockResolvedValue(SEJOUR());
  prisma.lit.findFirst.mockResolvedValue(LIT());
  prisma.mouvementLit.updateMany.mockResolvedValue({ count: 1 });
});

describe('la decision du medecin', () => {
  it('le medecin hospitalise le patient de sa visite', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'ep-1', idPatient: 'p-1', statut: 'EN_COURS', sejour: null });
    await hospitaliser(qui('MEDECIN', 'u-med'), 'ep-1', { consigne: '  chambre   seule ' });
    expect(prisma.sejour.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ numero: 'HO-2026-000001', idEpisode: 'ep-1', idStructure: 'cl-1', idPatient: 'p-1', consigne: 'chambre seule', idDecidePar: 'u-med' }),
      select: { id: true },
    });
  });

  it('pas l accueil ; pas une visite close ; pas deux fois', async () => {
    await expect(hospitaliser(qui('AGENT_ACCUEIL'), 'ep-1', {})).rejects.toBeInstanceOf(ForbiddenError);
    prisma.episodeSoins.findFirst.mockResolvedValueOnce({ id: 'ep-1', idPatient: 'p-1', statut: 'CLOS', sejour: null });
    await expect(hospitaliser(qui('MEDECIN'), 'ep-1', {})).rejects.toThrow(/terminee/);
    prisma.episodeSoins.findFirst.mockResolvedValueOnce({ id: 'ep-1', idPatient: 'p-1', statut: 'EN_COURS', sejour: { id: 'ho-1', statut: 'EN_COURS' } });
    await expect(hospitaliser(qui('MEDECIN'), 'ep-1', {})).rejects.toThrow(/deja hospitalise/);
  });

  it('une decision se retire tant que le patient n est pas installe', async () => {
    await annuler(qui('MEDECIN'), 'ho-1');
    expect(prisma.sejour.updateMany).toHaveBeenCalledWith({
      where: { id: 'ho-1', idStructure: 'cl-1', statut: 'A_INSTALLER' }, data: expect.objectContaining({ statut: 'ANNULE' }),
    });
    prisma.sejour.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(annuler(qui('MEDECIN'), 'ho-1')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('l installation', () => {
  it('fige la categorie et le prix du lit choisi', async () => {
    await installer(qui('INFIRMIER', 'u-inf'), 'ho-1', { idLit: 'l-a' });
    expect(prisma.sejour.updateMany).toHaveBeenCalledWith({ where: { id: 'ho-1', statut: 'A_INSTALLER' }, data: { statut: 'EN_COURS', entreeLe: expect.any(Date) } });
    expect(prisma.mouvementLit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      idSejour: 'ho-1', idLit: 'l-a', codeLit: '101-A', categorie: 'VIP', prixNuitGnf: 300000, idPar: 'u-inf', motifGenre: null,
    }) });
  });

  it('pas un lit occupe, a nettoyer ou hors service ; pas celui d un autre etablissement', async () => {
    prisma.lit.findFirst.mockResolvedValueOnce(LIT({ mouvements: [{ id: 'mv-x' }] }));
    await expect(installer(qui('INFIRMIER'), 'ho-1', { idLit: 'l-a' })).rejects.toThrow(/occupe/);
    prisma.lit.findFirst.mockResolvedValueOnce(LIT({ etat: 'A_NETTOYER' }));
    await expect(installer(qui('INFIRMIER'), 'ho-1', { idLit: 'l-a' })).rejects.toThrow(/nettoyer/);
    prisma.lit.findFirst.mockResolvedValueOnce(null);
    await expect(installer(qui('INFIRMIER'), 'ho-1', { idLit: 'l-x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('une chambre d un autre genre : seulement avec un motif', async () => {
    prisma.lit.findFirst.mockResolvedValue(LIT({ chambre: { numero: '12', genre: 'FEMMES', categorie: { nom: 'Commune', prixNuitGnf: 50000 } } }));
    await expect(installer(qui('AGENT_ACCUEIL'), 'ho-1', { idLit: 'l-a' })).rejects.toThrow(/reservee aux femmes/);
    await installer(qui('AGENT_ACCUEIL'), 'ho-1', { idLit: 'l-a', motifGenre: 'seule place libre, urgence' });
    expect(prisma.mouvementLit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ motifGenre: 'seule place libre, urgence' }) });
  });

  it('le perimetre du metier limite les lits proposes', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1', metier: { id: 'm-1', nom: 'Major', permissions: ['HOSPI_INSTALLER'], idServices: ['svc-1'] } });
    await installer(qui('INFIRMIER'), 'ho-1', { idLit: 'l-a' });
    expect(prisma.lit.findFirst.mock.calls[0][0].where.chambre).toEqual({ idStructure: 'cl-1', actif: true, idService: { in: ['svc-1'] } });
  });

  it('le medecin n installe pas', async () => {
    await expect(installer(qui('MEDECIN'), 'ho-1', { idLit: 'l-a' })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('le transfert et la sortie', () => {
  it('un transfert ferme le passage, et le lit quitte passe a nettoyer', async () => {
    prisma.sejour.findFirst.mockResolvedValue(EN_COURS());
    prisma.lit.findFirst.mockResolvedValue(LIT({ id: 'l-b', lettre: 'B', chambre: { numero: '7', genre: 'MIXTE', categorie: { nom: 'Commune', prixNuitGnf: 50000 } } }));
    await transferer(qui('INFIRMIER', 'u-inf'), 'ho-1', { idLit: 'l-b' });
    expect(prisma.mouvementLit.updateMany).toHaveBeenCalledWith({ where: { id: 'mv-1', fin: null }, data: { fin: expect.any(Date) } });
    expect(prisma.lit.update).toHaveBeenCalledWith({ where: { id: 'l-a' }, data: expect.objectContaining({ etat: 'A_NETTOYER' }) });
    expect(prisma.mouvementLit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ idLit: 'l-b', codeLit: '7-B', categorie: 'Commune', prixNuitGnf: 50000 }) });
  });

  it('le medecin decide la sortie : le patient garde son lit jusqu a la validation', async () => {
    prisma.sejour.findFirst.mockResolvedValue(EN_COURS());
    await expect(sortie(qui('INFIRMIER'), 'ho-1', { modeSortie: 'NORMALE' })).rejects.toBeInstanceOf(ForbiddenError);
    const vue = await sortie(qui('MEDECIN', 'u-med'), 'ho-1', { modeSortie: 'NORMALE' });
    expect(prisma.sejour.updateMany).toHaveBeenCalledWith({
      where: { id: 'ho-1', idStructure: 'cl-1', statut: 'EN_COURS' },
      data: { statut: 'SORTIE_DECIDEE', modeSortie: 'NORMALE', idSortiePar: 'u-med', sortieDecideeLe: expect.any(Date) },
    });
    expect(prisma.lit.update).not.toHaveBeenCalled();
    // Le medecin ne voit ni les prix, ni ce qui reste a payer.
    expect(vue.mouvements[0]!.prixNuitGnf).toBeNull();
    expect(vue.resteAPayerGnf).toBeNull();
  });

  it('l accueil voit le prix fige', async () => {
    prisma.sejour.findFirst.mockResolvedValue(EN_COURS());
    prisma.lit.findFirst.mockResolvedValue(LIT({ id: 'l-b' }));
    const vue = await transferer(qui('AGENT_ACCUEIL'), 'ho-1', { idLit: 'l-b' });
    expect(vue.mouvements[0]!.prixNuitGnf).toBe(300000);
    expect(vue.litActuel).toEqual({ id: 'l-a', code: '101-A', service: 'Medecine' });
  });
});

describe('lot 7b : les nuits et la sortie validee', () => {
  const DECIDEE = () => ({ ...EN_COURS(), statut: 'SORTIE_DECIDEE', modeSortie: 'NORMALE', sortieDecideeLe: new Date() });

  it('l installation fait entrer la premiere nuit sur la facture', async () => {
    await installer(qui('INFIRMIER', 'u-inf'), 'ho-1', { idLit: 'l-a' });
    expect(facturerNuits).toHaveBeenCalledWith(prisma, 'ho-1', expect.any(Date), 'u-inf');
  });

  it('soldee : la caisse valide, les nuits s arretent, le lit passe a nettoyer', async () => {
    prisma.sejour.findFirst.mockResolvedValue(DECIDEE());
    prisma.factureVisite.findUniqueOrThrow.mockResolvedValue({ totalGnf: 300000, remiseGnf: 0, payeGnf: 300000, partAssureurGnf: 0 });
    await validerSortie(qui('CAISSIER', 'u-cai'), 'ho-1', {});
    expect(facturerNuits).toHaveBeenCalledWith(prisma, 'ho-1', expect.any(Date), 'u-cai');
    expect(accordDeLAdministrateur).not.toHaveBeenCalled();
    expect(prisma.sejour.updateMany).toHaveBeenCalledWith({
      where: { id: 'ho-1', statut: 'SORTIE_DECIDEE' },
      data: { statut: 'TERMINE', sortieLe: expect.any(Date), idSortieValideePar: 'u-cai', idAutorisationSortie: null },
    });
    expect(prisma.lit.update).toHaveBeenCalledWith({ where: { id: 'l-a' }, data: expect.objectContaining({ etat: 'A_NETTOYER' }) });
  });

  it('avec un reste a payer : l accord de l administrateur', async () => {
    prisma.sejour.findFirst.mockResolvedValue(DECIDEE());
    prisma.factureVisite.findUniqueOrThrow.mockResolvedValue({ totalGnf: 300000, remiseGnf: 0, payeGnf: 100000, partAssureurGnf: 0 });
    accordDeLAdministrateur.mockRejectedValueOnce(new ForbiddenError('L accord de l administrateur est requis'));
    await expect(validerSortie(qui('AGENT_ACCUEIL'), 'ho-1', {})).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.lit.update).not.toHaveBeenCalled();
    accordDeLAdministrateur.mockResolvedValueOnce('u-adm');
    await validerSortie(qui('AGENT_ACCUEIL'), 'ho-1', { autorisation: { telephone: '620000001', motDePasse: 'x' } });
    expect(accordDeLAdministrateur).toHaveBeenLastCalledWith('cl-1', { telephone: '620000001', motDePasse: 'x' }, 'une sortie avec 200000 GNF a payer');
    expect(prisma.sejour.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ idAutorisationSortie: 'u-adm' }) }));
  });

  it('pas avant la decision du medecin ; jamais par le medecin', async () => {
    prisma.sejour.findFirst.mockResolvedValue(EN_COURS());
    await expect(validerSortie(qui('CAISSIER'), 'ho-1', {})).rejects.toThrow(/pas encore decide/);
    await expect(validerSortie(qui('MEDECIN'), 'ho-1', {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('l accord prealable de l assureur : note, puis la part de l assureur se recalcule', async () => {
    prisma.sejour.findUniqueOrThrow.mockResolvedValue({ episode: { factureVisite: { id: 'fv-1', statut: 'OUVERTE' } } });
    await noterAccordAssureur(qui('AGENT_ACCUEIL', 'u-acc'), 'ho-1', { numero: ' NSIA-AP-42 ', plafondGnf: 500000 });
    expect(prisma.sejour.updateMany).toHaveBeenCalledWith({
      where: { id: 'ho-1', idStructure: 'cl-1', statut: { in: ['A_INSTALLER', 'EN_COURS', 'SORTIE_DECIDEE'] } },
      data: { accordAssureurNumero: 'NSIA-AP-42', accordAssureurPlafondGnf: 500000, accordNoteLe: expect.any(Date), idAccordNotePar: 'u-acc' },
    });
    expect(recalculerPartAssureur).toHaveBeenCalledWith(prisma, 'fv-1');
    await expect(noterAccordAssureur(qui('MEDECIN'), 'ho-1', { numero: 'X1' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('la caisse voit ce qui reste a payer', async () => {
    prisma.sejour.findFirst.mockResolvedValue(DECIDEE());
    prisma.factureVisite.findUniqueOrThrow.mockResolvedValue({ totalGnf: 300000, remiseGnf: 0, payeGnf: 300000, partAssureurGnf: 0 });
    const vue = await validerSortie(qui('CAISSIER'), 'ho-1', {});
    expect(vue.resteAPayerGnf).toBe(200000);
  });
});

describe('lot 7c : la caution', () => {
  it('figee a la decision du medecin ; la facture de la visite s ouvre pour la recevoir', async () => {
    lireReglesDeLaStructure.mockResolvedValueOnce({ cautionHospitalisationGnf: 500000 });
    prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'ep-1', idPatient: 'p-1', statut: 'EN_COURS', sejour: null });
    await hospitaliser(qui('MEDECIN', 'u-med'), 'ep-1', {});
    expect(prisma.sejour.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cautionDemandeeGnf: 500000 }) }));
    expect(factureDe).toHaveBeenCalledWith(prisma, { id: 'ep-1', idStructure: 'cl-1', idPatient: 'p-1' });
  });

  it('sans caution, pas de facture vide', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'ep-1', idPatient: 'p-1', statut: 'EN_COURS', sejour: null });
    await hospitaliser(qui('MEDECIN', 'u-med'), 'ep-1', {});
    expect(factureDe).not.toHaveBeenCalled();
  });

  it('la caisse voit la caution versee et ce qui est a rendre ; le medecin, rien', async () => {
    const AVEC = SEJOUR({
      cautionDemandeeGnf: 500000,
      episode: { numero: 'EP-1', factureVisite: { totalGnf: 300000, remiseGnf: 0, payeGnf: 500000, partAssureurGnf: 0, idAssureur: null, tauxAssurancePourcent: null, assureur: null, encaissements: [{ montantGnf: 500000 }] } },
    });
    prisma.sejour.findMany.mockResolvedValue([AVEC]);
    const [vue] = await lister(qui('CAISSIER'));
    expect(vue!.caution).toEqual({ demandeeGnf: 500000, verseeGnf: 500000, restanteGnf: 0 });
    expect(vue!.aRendreGnf).toBe(200000);
    const [soignant] = await lister(qui('MEDECIN'));
    expect(soignant!.caution).toBeNull();
    expect(soignant!.aRendreGnf).toBeNull();
  });
});
