// Le reçu d'une vente au comptoir, au format des tickets de caisse des
// officines (2026-11-24, d'apres un ticket reel fourni par le proprietaire).
//
// Ce que ce fichier tient :
//   - l'en-tete : la pharmacie, son titulaire, l'adresse, la commune, le
//     telephone ;
//   - le numero suivi des initiales du vendeur, la date « 23 NOV 26 - 12:02 » ;
//   - une ligne par produit : quantite, designation, total ;
//   - le total, le nombre d'articles, le mode de paiement, le code-barres ;
//   - la part d'une assurance, une vente annulee ou en attente le disent ;
//   - le numero du payeur n'est pas imprime en clair, et rien ne s'injecte.
jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/services/vente.service', () => ({ getVente: jest.fn(), officineDe: jest.fn() }));

import type { VenteComptoirView } from '@baobaoheath/shared-types';
import { dateDuTicket, designation, initiales, montant, rendreRecuVente } from '../src/services/recu-vente.service';

const OFFICINE = {
  nom: 'Pharmacie Mody Oury', adresse: 'Kaporo Rail', quartier: 'Face Prima Center',
  commune: 'Ratoma', prefecture: 'Conakry', telephone: '+224 629 33 55 90',
};
const TITULAIRE = { prenom: 'Abdoulaye', nom: 'Barry' };

function ligne(quantite: number, libelle: string, montantGnf: number, extra: Record<string, unknown> = {}) {
  return {
    id: libelle, quantite, prixUnitaireGnf: montantGnf / quantite, montantGnf,
    medicament: { id: libelle, libelle, categorie: 'MEDICAMENT', ...extra },
    couvert: false, tauxAppliquePourcent: 0, montantAssureGnf: 0,
  };
}

function vente(champs: Partial<VenteComptoirView> = {}): VenteComptoirView {
  return {
    id: 'v1', numero: 'VE-2026-000123', statut: 'PAYEE',
    montantBrutGnf: 130000, remiseGnf: 0, montantNetGnf: 130000, montantAssureGnf: 0, montantPatientGnf: 130000,
    modePaiement: 'ESPECES', numeroOperateur: null,
    creeLe: '2026-11-23T12:02:00.000Z',
    vendeur: { id: 'u', prenom: 'Mamadou Saliou', nom: 'Diallo' },
    lignes: [
      ligne(1, 'Antalgex T gel', 36000, { forme: 'gel', dosage: 'B/20' }),
      ligne(1, 'Ibuprofène-Denk', 58000, { dosage: '600 mg', forme: 'B/20' }),
      ligne(2, 'Voltarène Emulgel 1%', 36000),
    ],
    ...champs,
  } as unknown as VenteComptoirView;
}

describe('les pieces du ticket', () => {
  it('la date comme sur les tickets, a l heure de Conakry', () => {
    expect(dateDuTicket(new Date('2026-11-23T12:02:00Z'))).toBe('23 NOV 26 - 12:02');
    expect(dateDuTicket(new Date('2027-01-05T08:07:00Z'))).toBe('05 JAN 27 - 08:07');
  });

  it('les montants avec des espaces, les initiales du vendeur, la designation complete', () => {
    expect(montant(130000)).toBe('130 000');
    expect(montant(800)).toBe('800');
    expect(initiales('Mamadou Saliou', 'Diallo')).toBe('MSD');
    expect(designation({ libelle: 'Ibuprofène 600 mg', dosage: '600 mg', forme: 'comprimé' })).toBe('IBUPROFÈNE 600 MG COMPRIMÉ');
  });
});

describe('le reçu', () => {
  const html = rendreRecuVente(vente(), OFFICINE, TITULAIRE);

  it("l'en-tete de la pharmacie et de son titulaire", () => {
    expect(html).toContain('PHARMACIE MODY OURY');
    expect(html).toContain('DR BARRY ABDOULAYE');
    expect(html).toContain('KAPORO RAIL, FACE PRIMA CENTER');
    expect(html).toContain('COMM. DE RATOMA');
    expect(html).toContain('CONAKRY');
    expect(html).toContain('+224 629 33 55 90');
  });

  it('le numero et les initiales du vendeur, la date', () => {
    expect(html).toMatch(/VE-2026-000123(&nbsp;)+MSD/);
    expect(html).toContain('23 NOV 26 - 12:02');
  });

  it('une ligne par produit, le total, le nombre d articles, le paiement', () => {
    expect(html).toContain('<td class="q">1</td><td>ANTALGEX T GEL B/20</td><td class="m">36 000</td>');
    expect(html).toContain('IBUPROFÈNE-DENK 600 MG B/20');
    expect(html).toContain('130 000 GNF');
    expect(html).toContain('4 ARTICLE(S) REÇU(S)');
    expect(html).toContain('ESPÈCES REÇU');
    expect(html).toContain('MERCI DE VOTRE VISITE<br>MEILLEURE SANTÉ');
  });

  it('le numero en code-barres, pour le relire a la douchette', () => {
    expect(html).toMatch(/<svg[^>]*aria-label="VE-2026-000123"/);
  });

  it('format ticket de caisse : 80 mm', () => {
    expect(html).toContain('@page{size:80mm auto');
  });
});

describe('les cas particuliers', () => {
  it("la part de l'assurance et ce qui reste a payer", () => {
    const h = rendreRecuVente(vente({
      montantAssureGnf: 104000, montantPatientGnf: 26000,
      assureur: { id: 'a', nom: 'Sonag', code: 'SON' },
    } as Partial<VenteComptoirView>), OFFICINE, TITULAIRE);
    expect(h).toContain('PART ASSURANCE (SONAG)');
    expect(h).toContain('-104 000');
    expect(h).toContain('À PAYER');
    expect(h).toContain('26 000');
  });

  it('une vente annulee, ou en attente de paiement, le dit en grand', () => {
    expect(rendreRecuVente(vente({ statut: 'ANNULEE', motifAnnulation: 'Erreur de saisie' }), OFFICINE, TITULAIRE))
      .toContain('VENTE ANNULÉE — Erreur de saisie');
    expect(rendreRecuVente(vente({ statut: 'EN_ATTENTE' }), OFFICINE, TITULAIRE))
      .toContain('CE TICKET N’EST PAS UN REÇU');
  });

  it('le numero mobile money du payeur n est pas imprime en clair', () => {
    const h = rendreRecuVente(vente({ modePaiement: 'ORANGE_MONEY', numeroOperateur: '622 33 44 55' }), OFFICINE, TITULAIRE);
    expect(h).toContain('ORANGE MONEY •••• 55');
    expect(h).not.toContain('622 33 44');
  });

  it('sans titulaire ni telephone connus : pas de ligne vide ni de « DR undefined »', () => {
    const h = rendreRecuVente(vente(), { nom: 'Pharmacie e2e', prefecture: 'Kindia' }, null);
    expect(h).not.toContain('DR ');
    expect(h).not.toContain('undefined');
    expect(h).not.toContain('TÉL.');
  });

  // Lot C des parametres (2026-12-15) : les deux mentions du titulaire.
  it('la ligne sous le nom et la mention du pied, echappees ; rien sans elles', () => {
    const h = rendreRecuVente(vente(), { ...OFFICINE, enteteDocuments: { ligneSousNom: 'Agrément n° 042/MS', mentionPied: 'Ouvert 24 h/24 <b>' } }, TITULAIRE);
    expect(h).toContain('<div>AGRÉMENT N° 042/MS</div>');
    expect(h).toContain('OUVERT 24 H/24 &lt;B&gt;');
    expect(rendreRecuVente(vente(), { ...OFFICINE, enteteDocuments: { ligneSousNom: '  ', mentionPied: null } }, TITULAIRE))
      .toBe(rendreRecuVente(vente(), OFFICINE, TITULAIRE));
  });

  it('rien ne s injecte : un libelle saisi par l officine est echappe', () => {
    const h = rendreRecuVente(vente({ lignes: [ligne(1, '<script>x</script>', 1000)] as never }), OFFICINE, TITULAIRE);
    expect(h).not.toContain('<script>x');
    expect(h).toContain('&lt;SCRIPT&gt;');
  });
});

// EF-08-07 : le recu dit ce qui a ete rendu, et ce qui reste paye.
describe('le recu d une vente remboursee', () => {
  it('montre chaque remboursement et le paye net', () => {
    const html = rendreRecuVente(vente({
      montantPatientGnf: 20000,
      montantRembourseGnf: 5000,
      remboursements: [{
        id: 'r-1', montantGnf: 5000, modePaiement: 'ESPECES', referenceTransaction: null, motif: 'Produit abime',
        creeLe: '2026-12-01T10:00:00.000Z', auteur: { id: 't', prenom: 'A', nom: 'B' }, autorisePar: null,
      }],
    }), OFFICINE, TITULAIRE);
    expect(html).toContain('REMBOURSÉ 01/12/2026');
    expect(html).toMatch(/-5\s000/);
    expect(html).toContain('PAYÉ, NET DES REMBOURSEMENTS');
    expect(html).toMatch(/15\s000/);
  });

  it('une vente sans remboursement n en parle pas', () => {
    expect(rendreRecuVente(vente(), OFFICINE, TITULAIRE)).not.toContain('REMBOURS');
  });
});
