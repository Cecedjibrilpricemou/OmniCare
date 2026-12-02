// La facture modele envoyee par un testeur (2026-12-02) : un grossiste, un
// tableau Code / Designation / Lot / Peremption / Qte / Prix / Montant, et un
// filigrane « EXEMPLE » qui abime la derniere ligne.
//
// Ce que ce fichier tient :
//   - seules les lignes du tableau sont des produits : ni l'en-tete « Dr
//     Exemple, pharmacien - Bon de commande - Delai : 30 jours », ni le bruit
//     du filigrane ;
//   - le lot est celui qui precede la peremption, pas le code de l'article ;
//   - le nom garde son dosage et son conditionnement (« 500 mg, gelules,
//     boite de 12 ») ;
//   - des zeros lus comme des lettres (« 3U », « 12 UUU ») sont repares ;
//   - une date n'est pas un numero de facture.
import { analyserTexteFacture, corrigerZeros, estEnTeteTableau } from '../src/services/analyse-facture.service';
import { rapprocher } from '../src/services/rapprochement-produit.service';

// Le texte tel que la lecture locale l'a rendu, sur une capture de la facture.
const PHOTO = [
  '-           E       PS                                                             LL       —_ -            LS',
  'lei et &. 188 *. 1                          A5 1 1X-',
  'CLIENT                                       RÉFÉRENCES                                            RÉGLEMENT',
  'Pharmacie Lomou                          Date de facture : 01/12/2026                         Échéance : 31/12/2026',
  'Dr Exemple, pharmacien                Bon de commande : BC-2026-0192               Délai : 30 jours',
  'Conakry, Guinée                       Bon de livraison : BL-2026-007310              Virement ou Orange Money',
  'Compte client n° C-0456                Date de livraison : 01/12/2026',
  'Code        Déstoinaition!                                             Loi           Pérésnio tion sat       PrixBunit BEMontantiGINF)',
  'AMX500  Amoxicilline 500 mg, gélules, boîte de 12             A1234       03/2028           50          28 000          1 400 000',
  'PAR500  Paracétamol 500 mg, cp, boîte de 16                 P5678       09/2028         100            7 500            750 000',
  'ALUO24 — Artéméther//uméfantrine, cp, boîte de 24             M9012      06/2027           40          48 000          1 920 000',
  'SRO001 Sachets de réhydratation orale (SRO)                 S3456       12/2027          100            6 000            600 000',
  'MEISUU  Métronidazole 5UU mg, cp, boîte de 2U                1 /890       10/2028           3U          12 UUU            36U VUV',
  'Total brut                                         S 030 000',
  'Remise commerciale (3 %)                     - 150 900',
  'Net commercial                                    4 879 100',
].join('\n');

// Le meme document en PDF : son texte, propre.
const PDF = [
  '[Nom du fournisseur] FACTURE',
  'Grossiste-répartiteur de médicaments · Zone industrielle Exemple, Conakry, Guinée N° FF-2026-004871',
  'CLIENT RÉFÉRENCES RÈGLEMENT',
  'Pharmacie Lomou Date de facture : 01/12/2026 Échéance : 31/12/2026',
  'Dr Exemple, pharmacien Bon de commande : BC-2026-0192 Délai : 30 jours',
  'Code Désignation Lot Péremption Qté Prix unit. Montant (GNF)',
  'AMX500 Amoxicilline 500 mg, gélules, boîte de 12 A1234 03/2028 50 28 000 1 400 000',
  'PAR500 Paracétamol 500 mg, cp, boîte de 16 P5678 09/2028 100 7 500 750 000',
  'ALU024 Artéméther/luméfantrine, cp, boîte de 24 M9012 06/2027 40 48 000 1 920 000',
  'SRO001 Sachets de réhydratation orale (SRO) S3456 12/2027 100 6 000 600 000',
  'MET500 Métronidazole 500 mg, cp, boîte de 20 T7890 10/2028 30 12 000 360 000',
  'Total brut 5 030 000',
  'Frais de transport 50 000',
  'TOTAL À PAYER (GNF) 4 929 100',
].join('\n');

// Le PDF modele tel que les testeurs l'ont envoye, une zone de texte par ligne,
// filigrane en tete.
const PDF_MODELE = [
  "EXEMPLE",
  "[Nom du fournisseur]",
  "Grossiste-répartiteur de médicaments · Zone industrielle Exemple, Conakry, Guinée",
  "Tél. +224 600 11 22 33 · Agrément n° XXXX (fictif) · NIF n° XXXX (fictif)",
  "FACTURE",
  "N° FF-2026-004871",
  "CLIENT",
  "Pharmacie Lomou",
  "Dr Exemple, pharmacien",
  "Conakry, Guinée",
  "Compte client n° C-0456",
  "RÉFÉRENCES",
  "Date de facture : 01/12/2026",
  "Bon de commande : BC-2026-0192",
  "Bon de livraison : BL-2026-007310",
  "Date de livraison : 01/12/2026",
  "RÈGLEMENT",
  "Échéance : 31/12/2026",
  "Délai : 30 jours",
  "Virement ou Orange Money",
  "Code Désignation Lot Péremption Qté Prix unit. Montant (GNF)",
  "AMX500 Amoxicilline 500 mg, gélules, boîte de 12 A1234 03/2028 50 28 000 1 400 000",
  "PAR500 Paracétamol 500 mg, cp, boîte de 16 P5678 09/2028 100 7 500 750 000",
  "ALU024 Artéméther/luméfantrine, cp, boîte de 24 M9012 06/2027 40 48 000 1 920 000",
  "SRO001 Sachets de réhydratation orale (SRO) S3456 12/2027 100 6 000 600 000",
  "MET500 Métronidazole 500 mg, cp, boîte de 20 T7890 10/2028 30 12 000 360 000",
  "Total brut 5 030 000",
  "Remise commerciale (3 %) - 150 900",
  "Net commercial 4 879 100",
  "Frais de transport 50 000",
  "TOTAL À PAYER (GNF) 4 929 100",
].join('\n');

const ATTENDU = [
  { libelle: 'Amoxicilline 500 mg, gélules, boîte de 12', quantite: 50, prixAchatGnf: 28000, datePeremption: '2028-03-31', numeroLot: 'A1234' },
  { libelle: 'Paracétamol 500 mg, cp, boîte de 16', quantite: 100, prixAchatGnf: 7500, datePeremption: '2028-09-30', numeroLot: 'P5678' },
  { quantite: 40, prixAchatGnf: 48000, datePeremption: '2027-06-30', numeroLot: 'M9012' },
  { libelle: 'Sachets de réhydratation orale (SRO)', quantite: 100, prixAchatGnf: 6000, datePeremption: '2027-12-31', numeroLot: 'S3456' },
  { libelle: 'Métronidazole 500 mg, cp, boîte de 20', quantite: 30, prixAchatGnf: 12000, datePeremption: '2028-10-31' },
];

describe('la facture modele', () => {
  it.each([['lue sur une photo', PHOTO], ['en PDF', PDF], ['le PDF modele envoye', PDF_MODELE]])('%s : les cinq produits du tableau, et eux seuls', (_cas, texte) => {
    const f = analyserTexteFacture(texte);
    expect(f.lignes).toHaveLength(5);
    f.lignes.forEach((l, i) => {
      expect(l).toEqual(expect.objectContaining(ATTENDU[i]));
      expect(l.montantVerifie).toBe(true);
    });
    expect(f.lignes.some((l) => /exemple|commande|delai|délai/i.test(l.libelle))).toBe(false);
    expect(f.dateFacture).toBe('2026-12-01');
  });

  it('en PDF, le lot illisible sur la photo est lu, et le numero de facture aussi', () => {
    const f = analyserTexteFacture(PDF);
    expect(f.lignes[4]!.numeroLot).toBe('T7890');
    expect(f.lignes[2]!.libelle).toBe('Artéméther/luméfantrine, cp, boîte de 24');
    expect(f.numeroFacture).toBe('FF-2026-004871');
  });

  it('le PDF modele : le fournisseur n est pas le filigrane, le numero et le dernier lot sont lus', () => {
    const f = analyserTexteFacture(PDF_MODELE);
    expect(f.fournisseur).toBe('[Nom du fournisseur]');
    expect(f.numeroFacture).toBe('FF-2026-004871');
    expect(f.lignes[4]!.numeroLot).toBe('T7890');
  });

  it('sur la photo, un numero illisible reste vide plutot que de prendre une date', () => {
    expect(analyserTexteFacture(PHOTO).numeroFacture).toBeNull();
  });

  it('reconnait la ligne des titres, meme abimee, mais jamais une ligne de produit', () => {
    expect(estEnTeteTableau('Code        Déstoinaition!   Loi   Pérésnio tion sat   PrixBunit BEMontantiGINF)')).toBe(true);
    expect(estEnTeteTableau('AMX500 Amoxicilline 500 mg A1234 03/2028 50 28 000 1 400 000')).toBe(false);
  });

  it('repare les zeros lus comme des lettres, sans toucher aux mots', () => {
    expect(corrigerZeros('Métronidazole 5UU mg boîte de 2U 3U 12 UUU 36U VUV')).toBe('Métronidazole 500 mg boîte de 20 30 12 000 360 000');
    expect(corrigerZeros('MEISUU Sachets VUV')).toBe('MEISUU Sachets VUV');
  });
});

describe('le rapprochement des noms lus', () => {
  const CATALOGUE = [
    { id: 'amox', libelle: 'Amoxicilline 500 mg', dci: 'Amoxicilline', dosage: '500 mg', forme: 'gélule' },
    { id: 'coartem', libelle: 'Coartem 20/120 mg', dci: 'Artéméther + luméfantrine', nomCommercial: 'Coartem', dosage: '20/120 mg', forme: 'comprimé' },
  ];

  it('le conditionnement ne contredit pas le dosage du catalogue', () => {
    expect(rapprocher('Artéméther/luméfantrine, cp, boîte de 24', CATALOGUE).idMedicament).toBe('coartem');
    expect(rapprocher('Amoxicilline 500 mg, gélules, boîte de 12', CATALOGUE)).toEqual(expect.objectContaining({ idMedicament: 'amox', incertain: false }));
  });
});
