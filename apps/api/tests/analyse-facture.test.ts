// La lecture du texte d'une facture fournisseur.
//
// Les textes ci-dessous imitent ce que rend la lecture d'une photo : colonnes
// collees, milliers coupes, en-tetes et totaux melanges aux produits. Les
// noms et les montants sont inventes.
import {
  analyserLigne,
  analyserTexteFacture,
  lireColonnes,
  lireDate,
  lireDateFacture,
  lireFournisseur,
  lireNumeroFacture,
  lirePeremption,
  meilleureLecture,
} from '../src/services/analyse-facture.service';

const FACTURE = `
PHARMA-DISTRIB SARL
Kaloum, Conakry - Tel 620 00 00 00 - RCCM GN.TCC.2020.B.0001
FACTURE N° FA-2026-0412
Date : 18/11/2026
Client : Pharmacie du Port
Désignation Qté P.U. Montant
Paracétamol 500 mg cp B/20 LOT PA2611 11/2028 50 1 200 60 000
Amoxicilline 500mg gél. B/12 Lot: AM24K7 03/2027 20 12 500 250 000
Lait infantile 1er âge 400g 6 45 000 270 000
SRO sachet LOT SR55 12/2027 100 300 30 000
TOTAL HT 610 000
NET A PAYER 610 000
Merci de votre confiance
`;

describe('les dates', () => {
  it.each([
    ['18/11/2026', '2026-11-18'],
    ['18-11-2026', '2026-11-18'],
    ['18.11.26', '2026-11-18'],
    ['2026-11-18', '2026-11-18'],
  ])('« %s » est le %s', (texte, attendu) => expect(lireDate(texte)).toBe(attendu));

  it("refuse une date qui n'existe pas", () => {
    expect(lireDate('31/02/2026')).toBeNull();
    expect(lireDate('12/13/2026')).toBeNull();
  });

  it("une peremption en mois vaut le dernier jour du mois : c'est jusque-la que le produit est bon", () => {
    expect(lirePeremption('11/2028')?.date).toBe('2028-11-30');
    expect(lirePeremption('02/28')?.date).toBe('2028-02-29');
    expect(lirePeremption('exp 15/03/2027')?.date).toBe('2027-03-15');
  });
});

describe('les colonnes quantite, prix, montant', () => {
  it('retrouve des milliers coupes par un espace en verifiant quantite x prix = montant', () => {
    // « 20 12 500 250 000 » : 20 x 12 500 = 250 000
    expect(lireColonnes(['20', '12', '500', '250', '000'])).toEqual({ quantite: 20, prix: 12500, verifie: true, deduite: false });
  });

  it('accepte le point et la virgule comme separateurs de milliers', () => {
    expect(lireColonnes(['6', '45.000', '270.000'])).toEqual({ quantite: 6, prix: 45000, verifie: true, deduite: false });
    expect(lireColonnes(['6', '45,000', '270,000'])).toEqual({ quantite: 6, prix: 45000, verifie: true, deduite: false });
  });

  it("sans montant pour verifier, il propose et le dit (non verifie)", () => {
    expect(lireColonnes(['10', '3500'])).toEqual({ quantite: 10, prix: 3500, verifie: false, deduite: false });
  });

  it('sans aucun nombre, rien', () => {
    expect(lireColonnes([])).toEqual({ quantite: null, prix: null, verifie: false, deduite: false });
  });

  it("une quantite perdue a la lecture se deduit du montant et du prix, et le dit", () => {
    // Lu sur une vraie photo de tableau : « 1 200 60 000 », la colonne Qte disparue.
    expect(lireColonnes(['1', '200', '60', '000'])).toEqual({ quantite: 50, prix: 1200, verifie: false, deduite: true });
    expect(lireColonnes(['12', '500', '250', '000'])).toEqual({ quantite: 20, prix: 12500, verifie: false, deduite: true });
  });
});

describe('une ligne de produit', () => {
  it('lit nom, lot, peremption, quantite et prix', () => {
    expect(analyserLigne('Amoxicilline 500mg gél. B/12 Lot: AM24K7 03/2027 20 12 500 250 000')).toEqual({
      libelle: 'Amoxicilline 500mg gél. B/12',
      quantite: 20,
      numeroLot: 'AM24K7',
      datePeremption: '2027-03-31',
      prixAchatGnf: 12500,
      montantVerifie: true,
      quantiteDeduite: false,
    });
  });

  it("le « 500 » de « 500 mg » appartient au nom, ce n'est pas une quantite", () => {
    const l = analyserLigne('Paracétamol 500 mg cp B/20 LOT PA2611 11/2028 50 1 200 60 000')!;
    expect(l.libelle).toBe('Paracétamol 500 mg cp B/20');
    expect(l.quantite).toBe(50);
    expect(l.prixAchatGnf).toBe(1200);
    expect(l.numeroLot).toBe('PA2611');
  });

  it('les traits du tableau et la virgule collee a un nombre sont retires', () => {
    // Texte reel lu sur une image de facture.
    const l = analyserLigne('Sels de réhydratation orale sachet                     SR55X           12/2027               | 100,           300            30 000')!;
    expect(l).toMatchObject({ libelle: 'Sels de réhydratation orale sachet', quantite: 100, prixAchatGnf: 300, numeroLot: 'SR55X', datePeremption: '2027-12-31', montantVerifie: true });
  });

  it('un produit sans lot ni peremption reste lu', () => {
    const l = analyserLigne('Lait infantile 1er âge 400g 6 45 000 270 000')!;
    expect(l).toMatchObject({ quantite: 6, prixAchatGnf: 45000, numeroLot: null, datePeremption: null, montantVerifie: true });
  });

  it.each(['TOTAL HT 610 000', 'NET A PAYER 610 000', 'Date : 18/11/2026', 'Tel 620 00 00 00', 'Désignation Qté P.U. Montant'])(
    "« %s » n'est pas un produit",
    (ligne) => expect(analyserLigne(ligne)).toBeNull(),
  );
});

describe("l'en-tete", () => {
  const lignes = FACTURE.split('\n').map((l) => l.trim()).filter(Boolean);

  it('le numero de facture, qui porte un chiffre', () => {
    expect(lireNumeroFacture(FACTURE)).toBe('FA-2026-0412');
    expect(lireNumeroFacture('FACTURE PROFORMA\nFacture no 1234')).toBe('1234');
  });

  it('la date de la facture, pas une peremption', () => {
    expect(lireDateFacture(lignes)).toBe('2026-11-18');
  });

  it("un fournisseur deja connu de la pharmacie passe avant l'en-tete", () => {
    expect(lireFournisseur(lignes, ['Laborex', 'Pharma-Distrib SARL'])).toBe('Pharma-Distrib SARL');
  });

  it("sinon, la premiere ligne de l'en-tete qui ressemble a un nom", () => {
    expect(lireFournisseur(lignes, [])).toBe('PHARMA-DISTRIB SARL');
  });
});

describe('la facture entiere', () => {
  it('quatre produits, ni total ni coordonnees', () => {
    const f = analyserTexteFacture(FACTURE);
    expect(f.numeroFacture).toBe('FA-2026-0412');
    expect(f.dateFacture).toBe('2026-11-18');
    expect(f.lignes.map((l) => l.quantite)).toEqual([50, 20, 6, 100]);
    expect(f.lignes.map((l) => l.prixAchatGnf)).toEqual([1200, 12500, 45000, 300]);
    expect(f.lignes.every((l) => l.montantVerifie)).toBe(true);
  });

  it('un texte vide ne rend rien, sans erreur', () => {
    expect(analyserTexteFacture('')).toEqual({ fournisseur: null, numeroFacture: null, dateFacture: null, lignes: [] });
  });
});

describe('plusieurs lectures de la meme facture', () => {
  it('garde celle qui lit le mieux le tableau, et complete son en-tete par les autres', () => {
    // Deux passes reelles : la premiere lit l'en-tete mais coupe le tableau,
    // la seconde lit le tableau mais perd la date.
    const passeEntete = ['PHARMA-DISTRIB SARL', 'FACTURE N° FA-2026-0412', 'Date : 18/11/2026', 'Paracétamol 500 mg cp B/20'].join('\n');
    const passeTableau = ['FACTURE N° FA-2026-0412', 'Paracétamol 500 mg cp B/20 PA2611 11/2028 50 1 200 60 000'].join('\n');
    const f = meilleureLecture([passeEntete, passeTableau]);
    expect(f.lignes).toHaveLength(1);
    expect(f.lignes[0]).toMatchObject({ quantite: 50, prixAchatGnf: 1200, montantVerifie: true });
    expect(f.dateFacture).toBe('2026-11-18');
    expect(f.fournisseur).toBe('PHARMA-DISTRIB SARL');
  });

  it('sans lecture, une facture vide', () => {
    expect(meilleureLecture([]).lignes).toEqual([]);
  });
});
