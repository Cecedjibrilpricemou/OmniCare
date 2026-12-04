// L'argent des cliniques, lot 7b : les nuits d'hospitalisation (2026-12-05).
//
// Ce que ce fichier tient :
//   - une nuit par minuit franchi (heure de Conakry, UTC), au moins une nuit
//     pour le sejour, sur le dernier lit ;
//   - une ligne par passage, au prix fige a l'entree ; un passage de moins
//     d'une nuit s'efface au profit du lit suivant ;
//   - sans accord prealable, l'assureur ne paie pas les nuits ; avec, au taux
//     de la carte, jusqu'au plafond de l'accord.
jest.mock('../src/config/prisma', () => ({ prisma: { $transaction: jest.fn(), sejour: { findMany: jest.fn() } } }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'FV-2026-000009') }));

import { facturerNuits, nuitsDesPassages, nuitsEntre } from '../src/services/facture-visite.service';
import { calculerPartAssureur } from '../src/services/part-assureur';

const d = (iso: string) => new Date(iso);

describe('compter les nuits', () => {
  it('une nuit par minuit franchi', () => {
    expect(nuitsEntre(d('2026-12-04T10:00:00Z'), d('2026-12-04T23:59:00Z'))).toBe(0);
    expect(nuitsEntre(d('2026-12-04T23:00:00Z'), d('2026-12-05T01:00:00Z'))).toBe(1);
    expect(nuitsEntre(d('2026-12-04T10:00:00Z'), d('2026-12-07T09:00:00Z'))).toBe(3);
  });

  it('au moins une nuit pour le sejour, sur le dernier lit', () => {
    const maintenant = d('2026-12-04T18:00:00Z');
    expect(nuitsDesPassages([{ debut: d('2026-12-04T10:00:00Z'), fin: null }], maintenant)).toEqual([1]);
    // Transfere le jour meme : la nuit minimale va au lit suivant.
    expect(nuitsDesPassages([
      { debut: d('2026-12-04T10:00:00Z'), fin: d('2026-12-04T15:00:00Z') },
      { debut: d('2026-12-04T15:00:00Z'), fin: null },
    ], maintenant)).toEqual([0, 1]);
    // Trois nuits en salle commune, puis deux en VIP.
    expect(nuitsDesPassages([
      { debut: d('2026-12-01T10:00:00Z'), fin: d('2026-12-04T09:00:00Z') },
      { debut: d('2026-12-04T09:00:00Z'), fin: null },
    ], d('2026-12-06T08:00:00Z'))).toEqual([3, 2]);
  });
});

describe('les lignes de nuits sur la facture', () => {
  const tx = {
    sejour: { findUnique: jest.fn() },
    factureVisite: { findUnique: jest.fn(), update: jest.fn() },
    ligneFactureVisite: { create: jest.fn(), update: jest.fn(), aggregate: jest.fn() },
    exclusionActeAssureur: { findMany: jest.fn() },
  };
  beforeEach(() => {
    jest.clearAllMocks();
    tx.factureVisite.findUnique.mockImplementation(async ({ select }: { select: Record<string, unknown> }) =>
      (select['statut'] ? { id: 'fv-1', statut: 'OUVERTE' } : { totalGnf: 0, remiseGnf: 0, partAssureurGnf: 0, idAssureur: null, tauxAssurancePourcent: null, lignes: [], episode: { sejour: null } }));
    tx.ligneFactureVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 450000 } });
  });

  it('une ligne par passage, au prix de sa categorie ; un passage court s efface', async () => {
    tx.sejour.findUnique.mockResolvedValue({
      idEpisode: 'ep-1', idStructure: 'cl-1', idPatient: 'p-1',
      mouvements: [
        { id: 'mv-1', debut: d('2026-12-01T10:00:00Z'), fin: d('2026-12-04T09:00:00Z'), codeLit: '7-A', categorie: 'Commune', prixNuitGnf: 50000, ligneFacture: { id: 'l-1', quantite: 2, annuleeLe: null } },
        { id: 'mv-2', debut: d('2026-12-04T09:00:00Z'), fin: null, codeLit: '101-A', categorie: 'VIP', prixNuitGnf: 150000, ligneFacture: null },
      ],
    });
    await facturerNuits(tx as never, 'ho-1', d('2026-12-06T08:00:00Z'), 'u-cai');
    // Le premier lit passe de 2 a 3 nuits.
    expect(tx.ligneFactureVisite.update).toHaveBeenCalledWith({
      where: { id: 'l-1' }, data: { quantite: 3, montantGnf: 150000, annuleeLe: null, motifAnnulation: null, idAnnulePar: null },
    });
    // Le second ouvre sa ligne : deux nuits a 150 000.
    expect(tx.ligneFactureVisite.create).toHaveBeenCalledWith({ data: {
      idFacture: 'fv-1', source: 'SEJOUR', idMouvementLit: 'mv-2', libelle: 'Hospitalisation — VIP (101-A)',
      categorie: 'HOSPITALISATION', prixUnitaireGnf: 150000, quantite: 2, montantGnf: 300000, idAjoutePar: 'u-cai',
    } });
    expect(tx.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: { totalGnf: 450000 } });
  });

  it('un passage de moins d une nuit s efface, la nuit allant au lit suivant', async () => {
    tx.sejour.findUnique.mockResolvedValue({
      idEpisode: 'ep-1', idStructure: 'cl-1', idPatient: 'p-1',
      mouvements: [
        { id: 'mv-1', debut: d('2026-12-04T10:00:00Z'), fin: d('2026-12-04T15:00:00Z'), codeLit: '7-A', categorie: 'Commune', prixNuitGnf: 50000, ligneFacture: { id: 'l-1', quantite: 1, annuleeLe: null } },
        { id: 'mv-2', debut: d('2026-12-04T15:00:00Z'), fin: null, codeLit: '101-A', categorie: 'VIP', prixNuitGnf: 150000, ligneFacture: null },
      ],
    });
    await facturerNuits(tx as never, 'ho-1', d('2026-12-04T18:00:00Z'), null);
    expect(tx.ligneFactureVisite.update).toHaveBeenCalledWith({
      where: { id: 'l-1' }, data: expect.objectContaining({ annuleeLe: expect.any(Date), motifAnnulation: 'Passage de moins d une nuit, compte sur le lit suivant' }),
    });
    expect(tx.ligneFactureVisite.create).toHaveBeenCalledWith({ data: expect.objectContaining({ idMouvementLit: 'mv-2', quantite: 1 }) });
  });

  it('une facture close ne bouge plus', async () => {
    tx.sejour.findUnique.mockResolvedValue({ idEpisode: 'ep-1', idStructure: 'cl-1', idPatient: 'p-1', mouvements: [{ id: 'mv-1', debut: d('2026-12-01T10:00:00Z'), fin: null, codeLit: '7-A', categorie: 'Commune', prixNuitGnf: 50000, ligneFacture: null }] });
    tx.factureVisite.findUnique.mockResolvedValueOnce({ id: 'fv-1', statut: 'CLOTUREE' });
    expect(await facturerNuits(tx as never, 'ho-1', d('2026-12-06T08:00:00Z'), null)).toBeNull();
    expect(tx.ligneFactureVisite.create).not.toHaveBeenCalled();
  });
});

describe('les nuits et l assureur', () => {
  const lignes = [{ categorie: 'CONSULTATION', montantGnf: 100000 }, { categorie: 'HOSPITALISATION', montantGnf: 400000 }];
  const base = { tauxPourcent: 80, franchiseGnf: 0, plafondRestantGnf: null, exclues: [] as string[] };

  it('sans accord prealable, le patient paie les nuits', () => {
    const r = calculerPartAssureur(lignes, 500000, 0, { ...base, hospitalisation: { accord: false, plafondGnf: null } });
    expect(r.partGnf).toBe(80000);
    expect(r.notes[0]).toMatch(/400 000 GNF de nuits sans accord prealable/);
  });

  it('avec l accord, au taux de la carte ; jusqu au plafond de l accord', () => {
    expect(calculerPartAssureur(lignes, 500000, 0, { ...base, hospitalisation: { accord: true, plafondGnf: null } }).partGnf).toBe(400000);
    const r = calculerPartAssureur(lignes, 500000, 0, { ...base, hospitalisation: { accord: true, plafondGnf: 200000 } });
    expect(r.partGnf).toBe(280000);
    expect(r.notes).toContain('Nuits : l assureur a accorde au plus 200 000 GNF');
  });

  it('un assureur qui retire l hospitalisation de ses contrats ne la paie pas, meme avec un accord', () => {
    expect(calculerPartAssureur(lignes, 500000, 0, { ...base, exclues: ['HOSPITALISATION'], hospitalisation: { accord: true, plafondGnf: null } }).partGnf).toBe(80000);
  });
});
