// L'import du stock par Excel (2026-12-01) : lire le tableur de l'officine.
//
// Les colonnes se reconnaissent a leur titre (« Produit », « Qté », « Lot »,
// « Péremption », « Prix d'achat », « Code-barres », « AMM »…), sans format
// impose : chaque officine a le sien.
import type { LigneTableur } from '../../../shared/utils/tableur';

export type LigneImport = {
  /** Le numero de la ligne dans le tableur, pour dire ou corriger. */
  numero: number;
  libelle: string;
  codeBarres: string;
  amm: string;
  quantite: number | null;
  numeroLot: string;
  datePeremption: string | null;
  prixAchatGnf: number | null;
  erreur: string | null;
};

const normaliser = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const COLONNES: Record<string, RegExp> = {
  codeBarres: /code.?barre|ean|gtin|cip/,
  amm: /\bamm\b/,
  quantite: /quantite|\bqte\b|\bqty\b|stock/,
  numeroLot: /\blot\b/,
  datePeremption: /peremption|expiration|\bexp\b|\bdlu\b|\bdlc\b/,
  prixAchatGnf: /prix|cout|achat/,
  libelle: /produit|designation|libelle|nom|article|medicament/,
};

/** La date d'un tableur : numero de serie Excel, jj/mm/aaaa, aaaa-mm-jj ou mm/aaaa. */
export function lireDate(texte: string): string | null {
  const t = (texte ?? '').trim();
  if (!t) return null;
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return valide(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return valide(Number(m[1]), Number(m[2]), Number(m[3]));
  // « 12/2027 » : la peremption vaut le dernier jour du mois.
  m = /^(\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return valide(Number(m[2]), Number(m[1]), new Date(Date.UTC(Number(m[2]), Number(m[1]), 0)).getUTCDate());
  return null;
}

function valide(a: number, mois: number, j: number): string | null {
  const d = new Date(Date.UTC(a, mois - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === mois - 1 && d.getUTCDate() === j ? d.toISOString().slice(0, 10) : null;
}

const nombre = (t: string): number | null => {
  const n = Number((t ?? '').replace(/\s/g, '').replace(',', '.'));
  return (t ?? '').trim() && Number.isFinite(n) ? n : null;
};

/**
 * Trouve la ligne de titres, reconnait les colonnes, et lit chaque ligne.
 * Une ligne a laquelle il manque le produit ou une quantite valable porte son
 * erreur : elle sera montree, pas importee.
 */
export function analyserTableur(lignes: LigneTableur[]): { lignes: LigneImport[]; erreur?: string } {
  const iTitres = lignes.findIndex((l, i) => i < 20 && l.some((c) => COLONNES['quantite'].test(normaliser(c))));
  if (iTitres < 0) return { lignes: [], erreur: 'COLONNES_INTROUVABLES' };

  const titres = lignes[iTitres].map(normaliser);
  const col: Record<string, number> = {};
  for (const [champ, motif] of Object.entries(COLONNES)) {
    const i = titres.findIndex((t, k) => motif.test(t) && !Object.values(col).includes(k));
    if (i >= 0) col[champ] = i;
  }
  if (col['quantite'] === undefined || (col['libelle'] === undefined && col['codeBarres'] === undefined && col['amm'] === undefined)) {
    return { lignes: [], erreur: 'COLONNES_INTROUVABLES' };
  }

  const lire = (l: LigneTableur, champ: string) => (col[champ] === undefined ? '' : (l[col[champ]] ?? '').trim());
  const resultat: LigneImport[] = [];
  lignes.slice(iTitres + 1).forEach((l, k) => {
    if (l.every((c) => !(c ?? '').trim())) return;
    const q = nombre(lire(l, 'quantite'));
    const prix = nombre(lire(l, 'prixAchatGnf'));
    const per = lire(l, 'datePeremption');
    const ligne: LigneImport = {
      numero: iTitres + 2 + k,
      libelle: lire(l, 'libelle'),
      codeBarres: lire(l, 'codeBarres'),
      amm: lire(l, 'amm'),
      quantite: q !== null && Number.isInteger(q) && q > 0 ? q : null,
      numeroLot: lire(l, 'numeroLot'),
      datePeremption: lireDate(per),
      prixAchatGnf: prix !== null && prix >= 0 ? Math.round(prix) : null,
      erreur: null,
    };
    if (!ligne.libelle && !ligne.codeBarres && !ligne.amm) ligne.erreur = 'SANS_PRODUIT';
    else if (ligne.quantite === null) ligne.erreur = 'QUANTITE';
    else if (per && !ligne.datePeremption) ligne.erreur = 'DATE';
    resultat.push(ligne);
  });
  return { lignes: resultat };
}
