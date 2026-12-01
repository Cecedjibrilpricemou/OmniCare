// L'import du stock d'une officine par fichier Excel (2026-12-01).
//
// Le titulaire charge son tableur ; le navigateur le lit et envoie ici, ligne
// par ligne, ce qui designe le produit. On le retrouve **dans le catalogue
// national** — par code-barres de l'officine, numero d'AMM, puis nom exact —
// et l'enregistrement passe ensuite par l'approvisionnement existant (lots,
// peremption, prix d'achat, trace). Un produit introuvable n'est pas importe :
// la pharmacie demande son ajout au catalogue, qui reste national.
import { prisma } from '../config/prisma';
import { ForbiddenError } from '../utils/app-error';
import type { JwtPayload } from '../types/auth.types';

export type LigneARapprocher = { codeBarres?: string; amm?: string; libelle?: string };
export type ProduitRapproche = { idMedicament: string | null; libelle: string | null; par: 'CODE_BARRES' | 'AMM' | 'NOM' | null };

const propre = (v?: string) => (v ?? '').trim();

export async function rapprocherProduits(user: JwtPayload, lignes: LigneARapprocher[]): Promise<ProduitRapproche[]> {
  const agent = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  const idStructure = agent?.idStructure;
  if (!idStructure) throw new ForbiddenError('Aucune officine rattachee a votre compte');

  const codes = [...new Set(lignes.map((l) => propre(l.codeBarres)).filter(Boolean))];
  const amms = [...new Set(lignes.map((l) => propre(l.amm).toUpperCase()).filter(Boolean))];
  const noms = [...new Set(lignes.map((l) => propre(l.libelle)).filter(Boolean))];
  // Le catalogue national, et les produits propres a cette officine.
  const visible = { estActif: true, OR: [{ idStructure: null }, { idStructure }] };

  const [parCode, parAmm, parNom] = await Promise.all([
    codes.length
      ? prisma.stock.findMany({
          where: { idStructure, codeBarres: { in: codes } },
          select: { codeBarres: true, medicament: { select: { id: true, libelle: true } } },
        })
      : [],
    amms.length
      ? prisma.medicament.findMany({ where: { ...visible, numeroAmm: { in: amms, mode: 'insensitive' } }, select: { id: true, libelle: true, numeroAmm: true } })
      : [],
    noms.length
      ? prisma.medicament.findMany({
          where: { ...visible, OR: noms.map((n) => ({ libelle: { equals: n, mode: 'insensitive' as const } })) },
          select: { id: true, libelle: true },
        })
      : [],
  ]);

  const code = new Map(parCode.map((s) => [s.codeBarres!, s.medicament]));
  const amm = new Map(parAmm.map((m) => [String(m.numeroAmm).toUpperCase(), m]));
  // Un nom porte par deux produits ne designe personne : on ne devine pas.
  const compteNoms = new Map<string, number>();
  for (const m of parNom) compteNoms.set(m.libelle.toLowerCase(), (compteNoms.get(m.libelle.toLowerCase()) ?? 0) + 1);
  const nom = new Map(parNom.filter((m) => compteNoms.get(m.libelle.toLowerCase()) === 1).map((m) => [m.libelle.toLowerCase(), m]));

  return lignes.map((l) => {
    const c = code.get(propre(l.codeBarres));
    if (c) return { idMedicament: c.id, libelle: c.libelle, par: 'CODE_BARRES' };
    const a = amm.get(propre(l.amm).toUpperCase());
    if (a) return { idMedicament: a.id, libelle: a.libelle, par: 'AMM' };
    const n = nom.get(propre(l.libelle).toLowerCase());
    if (n) return { idMedicament: n.id, libelle: n.libelle, par: 'NOM' };
    return { idMedicament: null, libelle: null, par: null };
  });
}
