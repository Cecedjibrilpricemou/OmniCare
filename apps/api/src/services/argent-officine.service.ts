/**
 * R5 (2026-12-26) : l'argent de la pharmacie, au titulaire.
 *
 * - les dettes fournisseurs : une livraison avec sa fiche fournisseur est une
 *   facture a payer, a l'echeance (date de facture + delai du fournisseur) ;
 *   un reglement la baisse, en une ou plusieurs fois, un retour aussi ;
 * - les depenses hors achats (loyer, salaires...), et celles qui reviennent
 *   chaque mois, ecrites au jour dit quand on lit le mois ;
 * - le resultat du mois : ventes - remboursements - cout d'achat des produits
 *   vendus (prix du lot) - depenses ;
 * - l'export pour le comptable (CSV) ;
 * - la cloture d'un mois fini, que le titulaire peut rouvrir avec un motif.
 */
import { prisma } from '../config/prisma';
import type {
  CategorieDepense,
  CreerDepenseDto,
  DepenseProgrammeeView,
  DepenseView,
  DepensesMoisView,
  DetteFournisseurView,
  DettesFournisseursView,
  EnregistrerDepenseProgrammeeDto,
  FactureFournisseurView,
  PayerFournisseurDto,
  PaiementFournisseurView,
  ResultatMoisView,
} from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { bornesMois, moisDe } from './argent.service';

const PLAFOND_GNF = 2_000_000_000;
const JOUR_MS = 24 * 60 * 60 * 1000;

async function officineDe(user: JwtPayload): Promise<string> {
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return u.idStructure;
}

function montantValide(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > PLAFOND_GNF) throw new ValidationError('Montant invalide');
  return n;
}

/** Une date AAAA-MM-JJ, a midi UTC (Conakry est a UTC) pour ne pas glisser de jour. */
function jourDe(v: string | undefined, maintenant: Date): Date {
  if (!v) return maintenant;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ValidationError('Date invalide (AAAA-MM-JJ)');
  if (d.getTime() > maintenant.getTime() + JOUR_MS) throw new ValidationError('La date ne peut pas etre dans le futur');
  return d;
}

// ── Cloture ──────────────────────────────────────────────────────────────

async function clotureActive(idStructure: string, mois: string) {
  const c = await prisma.clotureMoisOfficine.findUnique({ where: { idStructure_mois: { idStructure, mois } } });
  return c && !c.reouvertLe ? c : null;
}

/** Plus rien ne s'ecrit dans un mois cloture. */
async function exigerMoisOuvert(idStructure: string, date: Date): Promise<void> {
  if (await clotureActive(idStructure, moisDe(date))) {
    throw new ConflictError(`Le mois ${moisDe(date)} est cloture : rouvrez-le d'abord`);
  }
}

// ── Dettes fournisseurs ──────────────────────────────────────────────────

type Facture = { id: string; numero: string; numeroFacture: string | null; dateFacture: Date; montantTotalGnf: number; idFournisseur: string | null };
type Paiement = { id: string; montantGnf: number; mode: PaiementFournisseurView['mode']; reference: string | null; payeLe: Date; idFournisseur: string; idApprovisionnement: string | null };

/**
 * Le reste de chaque facture : d'abord les reglements qui la nomment, puis
 * les reglements sans facture et les retours, aux plus anciennes d'abord.
 */
export function repartir(factures: Facture[], paiements: Paiement[], retoursGnf: number): Map<string, number> {
  const reste = new Map<string, number>();
  const triees = [...factures].sort((a, b) => a.dateFacture.getTime() - b.dateFacture.getTime());
  for (const f of triees) reste.set(f.id, f.montantTotalGnf);
  let libre = retoursGnf;
  for (const p of paiements) {
    const r = p.idApprovisionnement ? reste.get(p.idApprovisionnement) : undefined;
    if (r === undefined) { libre += p.montantGnf; continue; }
    const pris = Math.min(r, p.montantGnf);
    reste.set(p.idApprovisionnement!, r - pris);
    libre += p.montantGnf - pris;
  }
  for (const f of triees) {
    if (libre <= 0) break;
    const r = reste.get(f.id)!;
    const pris = Math.min(r, libre);
    reste.set(f.id, r - pris);
    libre -= pris;
  }
  return reste;
}

async function dettesDe(idStructure: string, idFournisseur?: string, maintenant = new Date()): Promise<DetteFournisseurView[]> {
  const filtre = idFournisseur ? { idFournisseur } : { idFournisseur: { not: null } };
  const [fiches, factures, paiements, retours] = await Promise.all([
    prisma.fournisseur.findMany({ where: { idStructure, ...(idFournisseur ? { id: idFournisseur } : {}) }, select: { id: true, nom: true, delaiPaiementJours: true }, orderBy: { nom: 'asc' } }),
    prisma.approvisionnement.findMany({ where: { idStructure, ...filtre }, select: { id: true, numero: true, numeroFacture: true, dateFacture: true, montantTotalGnf: true, idFournisseur: true }, orderBy: { dateFacture: 'asc' } }),
    prisma.paiementFournisseur.findMany({ where: { idStructure, ...(idFournisseur ? { idFournisseur } : {}) }, select: { id: true, montantGnf: true, mode: true, reference: true, payeLe: true, idFournisseur: true, idApprovisionnement: true }, orderBy: { payeLe: 'desc' } }),
    prisma.retourFournisseur.findMany({ where: { idStructure, ...(idFournisseur ? { idFournisseur } : {}) }, select: { idFournisseur: true, valeurGnf: true } }),
  ]);
  const vues: DetteFournisseurView[] = [];
  for (const fiche of fiches) {
    const fs = factures.filter((f) => f.idFournisseur === fiche.id);
    const ps = paiements.filter((p) => p.idFournisseur === fiche.id) as Paiement[];
    const retoursGnf = retours.filter((r) => r.idFournisseur === fiche.id).reduce((s, r) => s + r.valeurGnf, 0);
    if (!fs.length && !ps.length && !retoursGnf) continue;
    const reste = repartir(fs, ps, retoursGnf);
    const numeroDe = new Map(fs.map((f) => [f.id, f.numeroFacture ?? f.numero]));
    const ouvertes: FactureFournisseurView[] = fs
      .filter((f) => (reste.get(f.id) ?? 0) > 0)
      .map((f) => {
        const echeance = new Date(f.dateFacture.getTime() + fiche.delaiPaiementJours * JOUR_MS);
        return {
          idApprovisionnement: f.id, numero: f.numero, numeroFacture: f.numeroFacture,
          dateFacture: f.dateFacture.toISOString(), echeance: echeance.toISOString(),
          montantGnf: f.montantTotalGnf, resteGnf: reste.get(f.id)!, echue: echeance.getTime() < maintenant.getTime(),
        };
      });
    const facturesGnf = fs.reduce((s, f) => s + f.montantTotalGnf, 0);
    const payeGnf = ps.reduce((s, p) => s + p.montantGnf, 0);
    vues.push({
      idFournisseur: fiche.id, nom: fiche.nom, delaiPaiementJours: fiche.delaiPaiementJours,
      facturesGnf, payeGnf, retoursGnf, soldeGnf: facturesGnf - payeGnf - retoursGnf,
      echuGnf: ouvertes.filter((f) => f.echue).reduce((s, f) => s + f.resteGnf, 0),
      factures: ouvertes,
      paiements: ps.slice(0, 10).map((p) => ({
        id: p.id, montantGnf: p.montantGnf, mode: p.mode, reference: p.reference, payeLe: p.payeLe.toISOString(),
        numeroFacture: p.idApprovisionnement ? numeroDe.get(p.idApprovisionnement) ?? null : null,
      })),
    });
  }
  return vues;
}

export async function dettesFournisseurs(user: JwtPayload): Promise<DettesFournisseursView> {
  const fournisseurs = await dettesDe(await officineDe(user));
  fournisseurs.sort((a, b) => b.echuGnf - a.echuGnf || b.soldeGnf - a.soldeGnf);
  return {
    totalGnf: fournisseurs.reduce((s, f) => s + Math.max(0, f.soldeGnf), 0),
    echuGnf: fournisseurs.reduce((s, f) => s + f.echuGnf, 0),
    fournisseurs,
  };
}

export async function payerFournisseur(user: JwtPayload, dto: PayerFournisseurDto, maintenant = new Date()): Promise<DetteFournisseurView> {
  const idStructure = await officineDe(user);
  const montant = montantValide(dto.montantGnf);
  const payeLe = jourDe(dto.payeLe, maintenant);
  await exigerMoisOuvert(idStructure, payeLe);
  const fiche = await prisma.fournisseur.findFirst({ where: { id: dto.idFournisseur, idStructure }, select: { id: true } });
  if (!fiche) throw new NotFoundError('Fournisseur introuvable');
  const [dette] = await dettesDe(idStructure, fiche.id, maintenant);
  const solde = dette?.soldeGnf ?? 0;
  if (dto.idApprovisionnement) {
    const facture = dette?.factures.find((f) => f.idApprovisionnement === dto.idApprovisionnement);
    if (!facture) throw new ValidationError('Cette facture est deja reglee, ou n\'est pas de ce fournisseur');
    if (montant > facture.resteGnf) throw new ValidationError(`Le reglement depasse le reste de la facture (${facture.resteGnf} GNF)`);
  } else if (montant > solde) {
    throw new ValidationError(`Le reglement depasse ce qui est du (${Math.max(0, solde)} GNF)`);
  }
  await prisma.paiementFournisseur.create({
    data: {
      idStructure, idFournisseur: fiche.id, idApprovisionnement: dto.idApprovisionnement ?? null,
      montantGnf: montant, mode: dto.mode, reference: dto.reference?.trim() || null, payeLe, idSaisiPar: user.userId,
    },
  });
  const [apres] = await dettesDe(idStructure, fiche.id, maintenant);
  return apres!;
}

// ── Depenses ─────────────────────────────────────────────────────────────

function libelleValide(v: string): string {
  const t = v?.trim() ?? '';
  if (t.length < 2 || t.length > 120) throw new ValidationError('Le libelle fait de 2 a 120 caracteres');
  return t;
}

type LigneDepense = { id: string; categorie: CategorieDepense; libelle: string; montantGnf: number; dateDepense: Date; idProgrammee: string | null; annuleeLe: Date | null; motifAnnulation: string | null };
const versDepense = (d: LigneDepense): DepenseView => ({
  id: d.id, categorie: d.categorie, libelle: d.libelle, montantGnf: d.montantGnf, dateDepense: d.dateDepense.toISOString(),
  programmee: !!d.idProgrammee, annulee: !!d.annuleeLe, motifAnnulation: d.motifAnnulation,
});
type LigneProgrammee = { id: string; categorie: CategorieDepense; libelle: string; montantGnf: number; jourDuMois: number; actif: boolean };
const versProgrammee = (p: LigneProgrammee): DepenseProgrammeeView => ({
  id: p.id, categorie: p.categorie, libelle: p.libelle, montantGnf: p.montantGnf, jourDuMois: p.jourDuMois, actif: p.actif,
});

/**
 * Ecrit les depenses programmees du mois dont le jour est passe. Sans tache
 * de fond : a la lecture, une seule fois par mois grace a la cle unique.
 */
async function genererProgrammees(idStructure: string, mois: string, maintenant: Date): Promise<void> {
  if (mois > moisDe(maintenant) || (await clotureActive(idStructure, mois))) return;
  const { debut } = bornesMois(mois);
  const lignes = await prisma.depenseProgrammee.findMany({ where: { idStructure, actif: true, depuis: { lte: mois } } });
  const aEcrire = lignes
    .map((p) => ({ p, date: new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth(), p.jourDuMois, 12)) }))
    .filter(({ date }) => date.getTime() <= maintenant.getTime());
  if (!aEcrire.length) return;
  await prisma.depenseOfficine.createMany({
    data: aEcrire.map(({ p, date }) => ({
      idStructure, categorie: p.categorie, libelle: p.libelle, montantGnf: p.montantGnf, dateDepense: date,
      idProgrammee: p.id, moisProgramme: mois, idSaisiPar: p.idCreePar,
    })),
    skipDuplicates: true,
  });
}

export async function depensesDuMois(user: JwtPayload, mois: string, maintenant = new Date()): Promise<DepensesMoisView> {
  const idStructure = await officineDe(user);
  const { debut, fin } = bornesMois(mois);
  await genererProgrammees(idStructure, mois, maintenant);
  const [depenses, programmees, cloture] = await Promise.all([
    prisma.depenseOfficine.findMany({ where: { idStructure, dateDepense: { gte: debut, lt: fin } }, orderBy: { dateDepense: 'desc' } }),
    prisma.depenseProgrammee.findMany({ where: { idStructure }, orderBy: [{ actif: 'desc' }, { jourDuMois: 'asc' }] }),
    clotureActive(idStructure, mois),
  ]);
  return {
    mois, cloture: !!cloture,
    totalGnf: depenses.filter((d) => !d.annuleeLe).reduce((s, d) => s + d.montantGnf, 0),
    depenses: depenses.map(versDepense),
    programmees: programmees.map(versProgrammee),
  };
}

export async function creerDepense(user: JwtPayload, dto: CreerDepenseDto, maintenant = new Date()): Promise<DepenseView> {
  const idStructure = await officineDe(user);
  const dateDepense = jourDe(dto.dateDepense, maintenant);
  await exigerMoisOuvert(idStructure, dateDepense);
  return versDepense(await prisma.depenseOfficine.create({
    data: { idStructure, categorie: dto.categorie, libelle: libelleValide(dto.libelle), montantGnf: montantValide(dto.montantGnf), dateDepense, idSaisiPar: user.userId },
  }));
}

export async function annulerDepense(user: JwtPayload, id: string, motif: string): Promise<DepenseView> {
  const idStructure = await officineDe(user);
  const d = await prisma.depenseOfficine.findFirst({ where: { id, idStructure } });
  if (!d) throw new NotFoundError('Depense introuvable');
  if (d.annuleeLe) throw new ConflictError('Cette depense est deja annulee');
  await exigerMoisOuvert(idStructure, d.dateDepense);
  const r = await prisma.depenseOfficine.updateMany({
    where: { id, annuleeLe: null },
    data: { annuleeLe: new Date(), motifAnnulation: motif.trim(), idAnnuleePar: user.userId },
  });
  if (r.count !== 1) throw new ConflictError('Cette depense est deja annulee');
  return versDepense({ ...d, annuleeLe: new Date(), motifAnnulation: motif.trim() });
}

function donneesProgrammee(dto: EnregistrerDepenseProgrammeeDto) {
  if (!Number.isInteger(dto.jourDuMois) || dto.jourDuMois < 1 || dto.jourDuMois > 28) throw new ValidationError('Le jour du mois va de 1 a 28');
  return {
    categorie: dto.categorie, libelle: libelleValide(dto.libelle), montantGnf: montantValide(dto.montantGnf), jourDuMois: dto.jourDuMois,
    ...(dto.actif !== undefined ? { actif: dto.actif } : {}),
  };
}

export async function creerProgrammee(user: JwtPayload, dto: EnregistrerDepenseProgrammeeDto, maintenant = new Date()): Promise<DepenseProgrammeeView> {
  const idStructure = await officineDe(user);
  return versProgrammee(await prisma.depenseProgrammee.create({
    data: { ...donneesProgrammee(dto), idStructure, depuis: moisDe(maintenant), idCreePar: user.userId },
  }));
}

/** Change les mois a venir ; ce qui est deja ecrit reste tel quel. */
export async function modifierProgrammee(user: JwtPayload, id: string, dto: EnregistrerDepenseProgrammeeDto): Promise<DepenseProgrammeeView> {
  const idStructure = await officineDe(user);
  const r = await prisma.depenseProgrammee.updateMany({ where: { id, idStructure }, data: donneesProgrammee(dto) });
  if (r.count !== 1) throw new NotFoundError('Depense programmee introuvable');
  return versProgrammee((await prisma.depenseProgrammee.findFirst({ where: { id, idStructure } }))!);
}

// ── Resultat du mois ─────────────────────────────────────────────────────

type ChiffresMois = Pick<ResultatMoisView, 'ventesGnf' | 'remboursementsGnf' | 'chiffreAffairesGnf' | 'coutAchatsVendusGnf' | 'margeBruteGnf' | 'depensesGnf' | 'depensesParCategorie' | 'resultatGnf' | 'achatsGnf' | 'paiementsFournisseursGnf' | 'lotsSansPrix'>;

function lotsDe(json: unknown): { idLot: string; quantite: number }[] {
  if (!Array.isArray(json)) return [];
  return json.filter((l): l is { idLot: string; quantite: number } =>
    !!l && typeof (l as { idLot?: unknown }).idLot === 'string' && Number.isInteger((l as { quantite?: unknown }).quantite));
}

async function chiffresDuMois(idStructure: string, mois: string): Promise<ChiffresMois> {
  const { debut, fin } = bornesMois(mois);
  const periode = { gte: debut, lt: fin };
  const [ventes, remb, depenses, achats, paiements] = await Promise.all([
    prisma.venteComptoir.findMany({ where: { idStructure, statut: 'PAYEE', creeLe: periode }, select: { montantNetGnf: true, lignes: { select: { lotsConsommes: true } } } }),
    prisma.remboursementVente.aggregate({ where: { idStructure, creeLe: periode }, _sum: { montantGnf: true } }),
    prisma.depenseOfficine.findMany({ where: { idStructure, dateDepense: periode, annuleeLe: null }, select: { categorie: true, montantGnf: true } }),
    prisma.approvisionnement.aggregate({ where: { idStructure, dateFacture: periode }, _sum: { montantTotalGnf: true } }),
    prisma.paiementFournisseur.aggregate({ where: { idStructure, payeLe: periode }, _sum: { montantGnf: true } }),
  ]);
  const consommes = ventes.flatMap((v) => v.lignes.flatMap((l) => lotsDe(l.lotsConsommes)));
  const ids = [...new Set(consommes.map((c) => c.idLot))];
  const lots = ids.length ? await prisma.lotStock.findMany({ where: { id: { in: ids } }, select: { id: true, prixAchatGnf: true } }) : [];
  const prix = new Map(lots.map((l) => [l.id, l.prixAchatGnf]));
  const coutAchatsVendusGnf = consommes.reduce((s, c) => s + c.quantite * (prix.get(c.idLot) ?? 0), 0);
  const lotsSansPrix = ids.filter((id) => !prix.get(id)).length;
  const ventesGnf = ventes.reduce((s, v) => s + v.montantNetGnf, 0);
  const remboursementsGnf = remb._sum.montantGnf ?? 0;
  const chiffreAffairesGnf = ventesGnf - remboursementsGnf;
  const parCategorie = new Map<CategorieDepense, number>();
  for (const d of depenses) parCategorie.set(d.categorie, (parCategorie.get(d.categorie) ?? 0) + d.montantGnf);
  const depensesGnf = depenses.reduce((s, d) => s + d.montantGnf, 0);
  return {
    ventesGnf, remboursementsGnf, chiffreAffairesGnf, coutAchatsVendusGnf,
    margeBruteGnf: chiffreAffairesGnf - coutAchatsVendusGnf,
    depensesGnf,
    depensesParCategorie: [...parCategorie].map(([categorie, montantGnf]) => ({ categorie, montantGnf })).sort((a, b) => b.montantGnf - a.montantGnf),
    resultatGnf: chiffreAffairesGnf - coutAchatsVendusGnf - depensesGnf,
    achatsGnf: achats._sum.montantTotalGnf ?? 0,
    paiementsFournisseursGnf: paiements._sum.montantGnf ?? 0,
    lotsSansPrix,
  };
}

export async function resultatDuMois(user: JwtPayload, mois: string, maintenant = new Date()): Promise<ResultatMoisView> {
  const idStructure = await officineDe(user);
  await genererProgrammees(idStructure, mois, maintenant);
  const chiffres = await chiffresDuMois(idStructure, mois);
  const c = await prisma.clotureMoisOfficine.findUnique({
    where: { idStructure_mois: { idStructure, mois } },
    include: { closPar: { select: { prenom: true, nom: true } } },
  });
  const active = c && !c.reouvertLe ? c : null;
  // Un mois cloture garde ses chiffres, meme si une vente ancienne bouge.
  const figes = active ? {
    chiffreAffairesGnf: active.chiffreAffairesGnf, coutAchatsVendusGnf: active.coutAchatsVendusGnf, depensesGnf: active.depensesGnf,
    resultatGnf: active.resultatGnf, margeBruteGnf: active.chiffreAffairesGnf - active.coutAchatsVendusGnf,
  } : {};
  return {
    mois, ...chiffres, ...figes,
    cloture: active ? { closLe: active.closLe.toISOString(), par: `${active.closPar.prenom} ${active.closPar.nom}`.trim() } : null,
    derniereReouverture: c?.motifReouverture && c.reouvertLe ? { le: c.reouvertLe.toISOString(), motif: c.motifReouverture } : null,
    peutCloturer: !active && mois < moisDe(maintenant),
  };
}

export async function cloturerMois(user: JwtPayload, mois: string, maintenant = new Date()): Promise<ResultatMoisView> {
  const idStructure = await officineDe(user);
  bornesMois(mois);
  if (mois >= moisDe(maintenant)) throw new ValidationError('Seul un mois fini se cloture');
  if (await clotureActive(idStructure, mois)) throw new ConflictError('Ce mois est deja cloture');
  await genererProgrammees(idStructure, mois, maintenant);
  const ch = await chiffresDuMois(idStructure, mois);
  const figes = {
    chiffreAffairesGnf: ch.chiffreAffairesGnf, coutAchatsVendusGnf: ch.coutAchatsVendusGnf, depensesGnf: ch.depensesGnf, resultatGnf: ch.resultatGnf,
    closLe: maintenant, idClosPar: user.userId, reouvertLe: null, idReouvertPar: null,
  };
  await prisma.clotureMoisOfficine.upsert({
    where: { idStructure_mois: { idStructure, mois } },
    create: { idStructure, mois, ...figes },
    update: figes,
  });
  return resultatDuMois(user, mois, maintenant);
}

export async function rouvrirMois(user: JwtPayload, mois: string, motif: string, maintenant = new Date()): Promise<ResultatMoisView> {
  const idStructure = await officineDe(user);
  const r = await prisma.clotureMoisOfficine.updateMany({
    where: { idStructure, mois, reouvertLe: null },
    data: { reouvertLe: maintenant, motifReouverture: motif.trim(), idReouvertPar: user.userId },
  });
  if (r.count !== 1) throw new ConflictError('Ce mois n\'est pas cloture');
  return resultatDuMois(user, mois, maintenant);
}

// ── Export comptable ─────────────────────────────────────────────────────

/** Un champ CSV sur, y compris contre les formules (=, +, -, @) d'un tableur. */
export function champCsv(v: string | number): string {
  if (typeof v === 'number') return String(v);
  let t = v;
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

const jour = (d: Date) => d.toISOString().slice(0, 10);

export async function exportComptable(user: JwtPayload, mois: string): Promise<{ nom: string; csv: string }> {
  const idStructure = await officineDe(user);
  const { debut, fin } = bornesMois(mois);
  const periode = { gte: debut, lt: fin };
  const [ventes, remb, achats, retours, paiements, depenses] = await Promise.all([
    prisma.venteComptoir.findMany({ where: { idStructure, statut: 'PAYEE', creeLe: periode }, select: { creeLe: true, montantNetGnf: true, modePaiement: true } }),
    prisma.remboursementVente.findMany({ where: { idStructure, creeLe: periode }, select: { creeLe: true, montantGnf: true, modePaiement: true, motif: true, vente: { select: { numero: true } } } }),
    prisma.approvisionnement.findMany({ where: { idStructure, dateFacture: periode }, select: { dateFacture: true, numero: true, numeroFacture: true, fournisseur: true, montantTotalGnf: true } }),
    prisma.retourFournisseur.findMany({ where: { idStructure, creeLe: periode }, select: { creeLe: true, numero: true, valeurGnf: true, motif: true, fournisseur: { select: { nom: true } } } }),
    prisma.paiementFournisseur.findMany({ where: { idStructure, payeLe: periode }, select: { payeLe: true, montantGnf: true, mode: true, reference: true, fournisseur: { select: { nom: true } } } }),
    prisma.depenseOfficine.findMany({ where: { idStructure, dateDepense: periode, annuleeLe: null }, select: { dateDepense: true, categorie: true, libelle: true, montantGnf: true } }),
  ]);
  type Ligne = [string, string, string, string, string, number, string];
  const lignes: Ligne[] = [];
  // Les ventes, un total par jour et par moyen de paiement.
  const parJour = new Map<string, number>();
  for (const v of ventes) {
    const k = `${jour(v.creeLe)}|${v.modePaiement}`;
    parJour.set(k, (parJour.get(k) ?? 0) + v.montantNetGnf);
  }
  for (const [k, montant] of parJour) {
    const [d, mode] = k.split('|') as [string, string];
    lignes.push([d, 'VENTES', '', 'Ventes au comptoir', '', montant, mode]);
  }
  for (const r of remb) lignes.push([jour(r.creeLe), 'REMBOURSEMENT', r.vente.numero, r.motif, '', -r.montantGnf, r.modePaiement]);
  for (const a of achats) lignes.push([jour(a.dateFacture), 'ACHAT', a.numeroFacture ?? a.numero, 'Facture fournisseur', a.fournisseur, -a.montantTotalGnf, '']);
  for (const r of retours) lignes.push([jour(r.creeLe), 'RETOUR_FOURNISSEUR', r.numero, r.motif, r.fournisseur.nom, r.valeurGnf, '']);
  for (const p of paiements) lignes.push([jour(p.payeLe), 'REGLEMENT_FOURNISSEUR', p.reference ?? '', 'Reglement fournisseur', p.fournisseur.nom, -p.montantGnf, p.mode]);
  for (const d of depenses) lignes.push([jour(d.dateDepense), 'DEPENSE', '', `${d.categorie} - ${d.libelle}`, '', -d.montantGnf, '']);
  lignes.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const entete = 'Date;Type;Piece;Libelle;Tiers;MontantGNF;Mode';
  const corps = lignes.map((l) => l.map(champCsv).join(';'));
  // Le BOM fait lire les accents a Excel.
  return { nom: `comptes-${mois}.csv`, csv: `\uFEFF${[entete, ...corps].join('\r\n')}\r\n` };
}
