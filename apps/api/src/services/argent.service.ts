/**
 * R1 / R2 (2026-12-26) : l'argent que la plateforme recoit pour les structures.
 *
 * - La commission : un taux par type de structure, une exception possible
 *   pour une structure, en points de base (100 = 1 %). L'historique est en
 *   ajout seul ; le taux d'un paiement est celui en vigueur quand il a ete
 *   recu, donc changer le taux ne touche jamais le passe.
 * - Le compte de reversement : le numero Mobile Money de la structure. Le
 *   changer demande le mot de passe, ne sert qu'apres 48 h, et previent par
 *   e-mail le responsable.
 * - Le releve mensuel : paiements en ligne recus pour la structure, moins ce
 *   qui a ete rendu par mobile money, moins la commission, plus les
 *   regularisations = a reverser. Les especes du guichet n'y sont pas. Un
 *   releve arrete ne change plus.
 *
 * Choix par defaut (2026-12-26) : sans taux fixe, la commission vaut 0 ; les
 * frais de Chap Chap Pay sont compris dans la commission ; la part de
 * l'assureur n'entre pas au releve.
 */
import { Prisma, Role, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import type {
  AjouterRegularisationDto,
  ChangerCompteReversementDto,
  CommissionsView,
  CompteReversementView,
  FixerCommissionDto,
  JourReleveView,
  LigneReleveView,
  MesRelevesView,
  ReleveAdminView,
  ReleveMensuelView,
  SourcePaiementEnLigne,
} from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../utils/app-error';
import { verifyPassword } from '../utils/password.utils';
import { estTitulaire } from './vente.service';
import { envoyerAvisStructure } from './email.service';
import { notifierSansBloquer } from './notification.service';
import { PREFIXE_DEMO } from './chapchap.service';

export const DELAI_NOUVEAU_NUMERO_MS = 48 * 3_600_000;
/** Les types qui recoivent de l'argent par la plateforme. */
export const TYPES_COMMISSION: TypeStructure[] = (Object.values(TypeStructure) as TypeStructure[]).filter((t) => t !== 'ASSURANCE');
const TAUX_MAX_BP = 5000;

// ── Le taux ──────────────────────────────────────────────────────────────

export type LigneHistorique = { typeStructure: TypeStructure | null; idStructure: string | null; tauxBp: number | null; creeLe: Date };

/**
 * Le taux en vigueur a une date : l'exception de la structure si elle a
 * cours, sinon celui de son type, sinon 0.
 */
export function tauxA(historique: LigneHistorique[], idStructure: string, type: TypeStructure, date: Date): number {
  const avant = historique.filter((h) => h.creeLe <= date).sort((a, b) => b.creeLe.getTime() - a.creeLe.getTime());
  const exception = avant.find((h) => h.idStructure === idStructure);
  if (exception && exception.tauxBp !== null) return exception.tauxBp;
  return avant.find((h) => h.typeStructure === type && h.idStructure === null)?.tauxBp ?? 0;
}

export const commissionDe = (montantGnf: number, tauxBp: number) => Math.round((montantGnf * tauxBp) / 10_000);

export async function historiqueComplet(): Promise<LigneHistorique[]> {
  return prisma.historiqueCommission.findMany({ select: { typeStructure: true, idStructure: true, tauxBp: true, creeLe: true }, orderBy: { creeLe: 'asc' } });
}

export async function commissions(): Promise<CommissionsView> {
  const lignes = await prisma.historiqueCommission.findMany({
    include: { auteur: { select: { prenom: true, nom: true } }, structure: { select: { nom: true, type: true } } },
    orderBy: { creeLe: 'asc' },
  });
  const maintenant = new Date();
  const precedent = new Map<string, number | null>();
  const historique = lignes.map((l) => {
    const cle = l.idStructure ?? `type:${l.typeStructure}`;
    const ancien = precedent.has(cle) ? precedent.get(cle)! : null;
    precedent.set(cle, l.tauxBp);
    return {
      id: l.id,
      cible: l.structure?.nom ?? String(l.typeStructure),
      typeStructure: l.typeStructure,
      idStructure: l.idStructure,
      ancienBp: ancien,
      nouveauBp: l.tauxBp,
      motif: l.motif,
      le: l.creeLe.toISOString(),
      auteur: `${l.auteur.prenom} ${l.auteur.nom}`.trim(),
    };
  });
  const exceptions = new Map<string, (typeof lignes)[number]>();
  for (const l of lignes) if (l.idStructure) exceptions.set(l.idStructure, l);
  return {
    taux: TYPES_COMMISSION.map((t) => ({ typeStructure: t, tauxBp: tauxA(lignes, '', t, maintenant) })),
    exceptions: [...exceptions.values()]
      .filter((l) => l.tauxBp !== null)
      .map((l) => ({ idStructure: l.idStructure!, nomStructure: l.structure!.nom, typeStructure: l.structure!.type as TypeStructure, tauxBp: l.tauxBp!, motif: l.motif, depuis: l.creeLe.toISOString() })),
    historique: historique.reverse().slice(0, 200),
  };
}

export async function fixerCommission(user: JwtPayload, dto: FixerCommissionDto): Promise<CommissionsView> {
  if (!!dto.typeStructure === !!dto.idStructure) throw new ValidationError('Indiquez un type de structure ou une structure, pas les deux');
  if (dto.tauxBp !== null && (!Number.isInteger(dto.tauxBp) || dto.tauxBp < 0 || dto.tauxBp > TAUX_MAX_BP)) {
    throw new ValidationError('Le taux est compris entre 0 et 50 %');
  }
  const motif = dto.motif?.trim() || null;
  if (dto.typeStructure) {
    if (!TYPES_COMMISSION.includes(dto.typeStructure)) throw new ValidationError("Ce type de structure ne recoit pas d'argent par la plateforme");
    if (dto.tauxBp === null) throw new ValidationError('Un type de structure a toujours un taux');
  } else {
    const s = await prisma.structureSante.findUnique({ where: { id: dto.idStructure! }, select: { type: true } });
    if (!s) throw new NotFoundError('Structure introuvable');
    if (dto.tauxBp !== null && (!motif || motif.length < 5)) throw new ValidationError("Une exception demande un motif d'au moins cinq caracteres");
  }
  await prisma.historiqueCommission.create({
    data: { typeStructure: dto.typeStructure ?? null, idStructure: dto.idStructure ?? null, tauxBp: dto.tauxBp, motif, idAuteur: user.userId },
  });
  return commissions();
}

// ── Le responsable et son compte ─────────────────────────────────────────

/** Le directeur de l'etablissement, ou le titulaire de la pharmacie. */
export async function structureDuResponsable(user: JwtPayload): Promise<{ idStructure: string; nom: string; type: TypeStructure; email: string | null }> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: user.userId },
    select: { idStructure: true, email: true, structure: { select: { nom: true, type: true } } },
  });
  if (!u?.idStructure || !u.structure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  const responsable = user.role === Role.ADMIN_STRUCTURE || (user.role === Role.PHARMACIEN && (await estTitulaire(user.userId)));
  if (!responsable) throw new ForbiddenError("Reserve au responsable de l'etablissement");
  return { idStructure: u.idStructure, nom: u.structure.nom, type: u.structure.type as TypeStructure, email: u.email };
}

export function masquer(numero: string | null | undefined): string | null {
  if (!numero) return null;
  const n = numero.replace(/\D/g, '');
  return n.length <= 4 ? '••••' : `${n.slice(0, 2)}${'•'.repeat(n.length - 4)}${n.slice(-2)}`;
}

type Compte = { operateur: string | null; numeroMobileMoney: string | null; operateurEnAttente: string | null; numeroEnAttente: string | null; applicableLe: Date | null };

/** Le numero en attente prend la place de l'ancien une fois les 48 h passees. */
async function compteAJour(idStructure: string, maintenant: Date): Promise<Compte | null> {
  const c = await prisma.compteReversement.findUnique({ where: { idStructure } });
  if (!c) return null;
  if (c.numeroEnAttente && c.applicableLe && c.applicableLe <= maintenant) {
    const promu = await prisma.compteReversement.update({
      where: { idStructure },
      data: { operateur: c.operateurEnAttente, numeroMobileMoney: c.numeroEnAttente, operateurEnAttente: null, numeroEnAttente: null, applicableLe: null },
    });
    return promu;
  }
  return c;
}

function versCompte(c: Compte | null): CompteReversementView {
  return {
    operateur: (c?.operateur as CompteReversementView['operateur']) ?? null,
    numero: masquer(c?.numeroMobileMoney),
    enAttente: c?.numeroEnAttente && c.applicableLe
      ? { operateur: c.operateurEnAttente as 'ORANGE_MONEY' | 'MTN_MOMO', numero: masquer(c.numeroEnAttente)!, applicableLe: c.applicableLe.toISOString() }
      : null,
  };
}

export async function monCompte(user: JwtPayload, maintenant = new Date()): Promise<CompteReversementView> {
  const { idStructure } = await structureDuResponsable(user);
  return versCompte(await compteAJour(idStructure, maintenant));
}

export async function changerCompte(user: JwtPayload, dto: ChangerCompteReversementDto, maintenant = new Date()): Promise<CompteReversementView> {
  const s = await structureDuResponsable(user);
  if (dto.operateur !== 'ORANGE_MONEY' && dto.operateur !== 'MTN_MOMO') throw new ValidationError('Operateur inconnu');
  const numero = dto.numero.replace(/[\s.-]/g, '').replace(/^(\+?224)/, '');
  if (!/^6\d{8}$/.test(numero)) throw new ValidationError('Le numero Mobile Money a 9 chiffres et commence par 6');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { motDePasseHash: true } });
  if (!u || !(await verifyPassword(dto.motDePasse, u.motDePasseHash))) throw new UnauthorizedError('Mot de passe incorrect');

  const applicableLe = new Date(maintenant.getTime() + DELAI_NOUVEAU_NUMERO_MS);
  const c = await prisma.compteReversement.upsert({
    where: { idStructure: s.idStructure },
    create: { idStructure: s.idStructure, operateurEnAttente: dto.operateur, numeroEnAttente: numero, applicableLe, idModifiePar: user.userId },
    update: { operateurEnAttente: dto.operateur, numeroEnAttente: numero, applicableLe, idModifiePar: user.userId },
  });

  const heure = applicableLe.toISOString().slice(0, 16).replace('T', ' a ');
  await notifierSansBloquer({
    idUtilisateur: user.userId,
    type: 'SECURITE_COMPTE',
    titre: 'Numero de reversement modifie',
    contenu: `Le nouveau numero ${masquer(numero)} recevra les reversements a partir du ${heure} (heure de Conakry).`,
    metadonnees: { idStructure: s.idStructure },
  });
  if (s.email) {
    try {
      await envoyerAvisStructure({
        destinataire: s.email,
        nomStructure: s.nom,
        sujet: 'Numéro de reversement modifié',
        titre: 'Le numéro qui reçoit votre argent a changé',
        lignes: [
          `Nouveau numéro : ${masquer(numero)} (${dto.operateur === 'ORANGE_MONEY' ? 'Orange Money' : 'MTN MoMo'}).`,
          `Il ne servira qu'à partir du ${heure} (heure de Conakry).`,
          "Si vous n'êtes pas à l'origine de ce changement, changez votre mot de passe et remettez votre numéro avant cette heure.",
        ],
        lien: `${process.env['FRONTEND_URL'] ?? ''}`,
        libelleLien: 'Ouvrir mon espace',
        mention: 'Vous recevez cet e-mail parce que vous êtes responsable de cet établissement.',
      });
    } catch (e) {
      logger.warn('[REVERSEMENT] e-mail non envoye', { idStructure: s.idStructure, erreur: (e as Error).message });
    }
  }
  return versCompte(c);
}

// ── Le releve ────────────────────────────────────────────────────────────

export function bornesMois(mois: string): { debut: Date; fin: Date } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(mois);
  if (!m) throw new ValidationError('Mois invalide (AAAA-MM)');
  const a = Number(m[1]);
  const mm = Number(m[2]) - 1;
  return { debut: new Date(Date.UTC(a, mm, 1)), fin: new Date(Date.UTC(a, mm + 1, 1)) };
}

export const moisDe = (d: Date) => d.toISOString().slice(0, 7);

export type Paiement = { idStructure: string; source: SourcePaiementEnLigne; idSource: string; jour: Date; montantGnf: number; rembourseGnf: number };

/**
 * Les paiements de demonstration (interrupteur du super admin) ne sont pas de
 * l'argent recu : ni au releve, ni au bilan.
 */
const SANS_DEMO = { NOT: { idOperation: { startsWith: PREFIXE_DEMO } } } as const;

/** Les paiements en ligne recus dans le mois, par structure, pas encore arretes. */
export async function paiementsDuMois(mois: string, idStructure?: string): Promise<Paiement[]> {
  const { debut, fin } = bornesMois(mois);
  return paiementsEntre(debut, fin, idStructure);
}

/** Les paiements en ligne recus entre deux dates, par structure, pas encore arretes. */
export async function paiementsEntre(debut: Date, fin: Date, idStructure?: string): Promise<Paiement[]> {
  const periode = { gte: debut, lt: fin };
  const [ventes, visites, factures] = await Promise.all([
    prisma.venteComptoir.findMany({
      where: { ...(idStructure ? { idStructure } : {}), statut: 'PAYEE', idOperation: { not: null }, ...SANS_DEMO, encaisseParQrMarchand: false, creeLe: periode },
      select: { id: true, idStructure: true, montantPatientGnf: true, creeLe: true, remboursements: { select: { montantGnf: true, modePaiement: true } } },
    }),
    prisma.encaissementVisite.findMany({
      where: { ...(idStructure ? { idStructure } : {}), statut: 'CONFIRME', canal: { not: 'GUICHET' }, idOperation: { not: null }, ...SANS_DEMO, creeLe: periode },
      select: { id: true, idStructure: true, montantGnf: true, creeLe: true, remboursementSeance: { select: { montantGnf: true } } },
    }),
    prisma.facture.findMany({
      where: { statut: { in: ['PAYEE', 'REMBOURSEE'] }, idOperation: { not: null }, ...SANS_DEMO, idCommande: { not: null }, payeeLe: periode, commande: idStructure ? { idPharmacie: idStructure } : { idPharmacie: { not: null } } },
      select: { id: true, montantGnf: true, payeeLe: true, statut: true, commande: { select: { idPharmacie: true } } },
    }),
  ]);
  const tous: Paiement[] = [
    // Rendu en especes au comptoir : l'argent est sorti de la caisse de la
    // structure, la plateforme lui doit toujours le paiement. Seul ce qui est
    // rendu par mobile money se deduit.
    ...ventes.map((v) => ({
      idStructure: v.idStructure, source: 'VENTE' as const, idSource: v.id, jour: v.creeLe, montantGnf: v.montantPatientGnf,
      rembourseGnf: v.remboursements.filter((r) => r.modePaiement !== 'ESPECES').reduce((t, r) => t + r.montantGnf, 0),
    })),
    ...visites.map((v) => ({
      idStructure: v.idStructure, source: 'VISITE' as const, idSource: v.id, jour: v.creeLe, montantGnf: v.montantGnf,
      rembourseGnf: v.remboursementSeance?.montantGnf ?? 0,
    })),
    ...factures.map((f) => ({
      idStructure: f.commande!.idPharmacie!, source: 'COMMANDE' as const, idSource: f.id, jour: f.payeeLe!, montantGnf: f.montantGnf,
      rembourseGnf: f.statut === 'REMBOURSEE' ? f.montantGnf : 0,
    })),
  ];
  if (tous.length === 0) return [];
  const deja = await prisma.ligneReleve.findMany({ where: { idSource: { in: tous.map((p) => p.idSource) } }, select: { source: true, idSource: true } });
  const pris = new Set(deja.map((d) => `${d.source}:${d.idSource}`));
  return tous.filter((p) => !pris.has(`${p.source}:${p.idSource}`));
}

export function lignesAvecCommission(paiements: Paiement[], historique: LigneHistorique[], type: TypeStructure): LigneReleveView[] {
  return paiements.map((p) => {
    const tauxBp = tauxA(historique, p.idStructure, type, p.jour);
    return { source: p.source, idSource: p.idSource, jour: p.jour.toISOString(), montantGnf: p.montantGnf, rembourseGnf: Math.min(p.rembourseGnf, p.montantGnf), tauxBp, commissionGnf: commissionDe(p.montantGnf, tauxBp) };
  });
}

export function parJour(lignes: LigneReleveView[]): JourReleveView[] {
  const jours = new Map<string, JourReleveView>();
  for (const l of lignes) {
    const j = String(l.jour).slice(0, 10);
    const cumul = jours.get(j) ?? { jour: j, encaisseGnf: 0, rembourseGnf: 0, commissionGnf: 0, paiements: 0 };
    cumul.encaisseGnf += l.montantGnf; cumul.rembourseGnf += l.rembourseGnf; cumul.commissionGnf += l.commissionGnf; cumul.paiements += 1;
    jours.set(j, cumul);
  }
  return [...jours.values()].sort((a, b) => a.jour.localeCompare(b.jour));
}

function totaux(lignes: LigneReleveView[], regularisationGnf: number) {
  const encaisseGnf = lignes.reduce((t, l) => t + l.montantGnf, 0);
  const rembourseGnf = lignes.reduce((t, l) => t + l.rembourseGnf, 0);
  const commissionGnf = lignes.reduce((t, l) => t + l.commissionGnf, 0);
  return { encaisseGnf, rembourseGnf, commissionGnf, regularisationGnf, aReverserGnf: encaisseGnf - rembourseGnf - commissionGnf + regularisationGnf };
}

/** Le releve d'un mois pas encore arrete : calcule, il peut encore bouger. */
async function releveProvisoire(idStructure: string, nom: string, type: TypeStructure, mois: string): Promise<ReleveMensuelView> {
  const [paiements, historique, regs] = await Promise.all([
    paiementsDuMois(mois, idStructure),
    historiqueComplet(),
    prisma.regularisationReleve.findMany({ where: { idStructure, idReleve: null }, orderBy: { creeLe: 'asc' } }),
  ]);
  const lignes = lignesAvecCommission(paiements, historique, type);
  const regularisationGnf = regs.reduce((t, r) => t + r.montantGnf, 0);
  return {
    mois, arrete: false, arreteLe: null, nomStructure: nom, ...totaux(lignes, regularisationGnf),
    regularisations: regs.map((r) => ({ montantGnf: r.montantGnf, motif: r.motif, le: r.creeLe.toISOString() })),
    jours: parJour(lignes),
  };
}

async function releveArrete(idStructure: string, mois: string): Promise<ReleveMensuelView | null> {
  const r = await prisma.releveMensuel.findUnique({
    where: { idStructure_mois: { idStructure, mois } },
    include: { lignes: true, regularisations: { orderBy: { creeLe: 'asc' } }, structure: { select: { nom: true } } },
  });
  if (!r) return null;
  return {
    mois, arrete: true, arreteLe: r.arreteLe.toISOString(), nomStructure: r.structure.nom,
    encaisseGnf: r.encaisseGnf, rembourseGnf: r.rembourseGnf, commissionGnf: r.commissionGnf, regularisationGnf: r.regularisationGnf, aReverserGnf: r.aReverserGnf,
    regularisations: r.regularisations.map((g) => ({ montantGnf: g.montantGnf, motif: g.motif, le: g.creeLe.toISOString() })),
    jours: parJour(r.lignes.map((l) => ({ ...l, jour: l.jour.toISOString() }))),
  };
}

export async function mesReleves(user: JwtPayload, maintenant = new Date()): Promise<MesRelevesView> {
  const s = await structureDuResponsable(user);
  const arretes = await prisma.releveMensuel.findMany({
    where: { idStructure: s.idStructure }, select: { mois: true, aReverserGnf: true, arreteLe: true }, orderBy: { mois: 'desc' }, take: 24,
  });
  return {
    courant: await releveProvisoire(s.idStructure, s.nom, s.type, moisDe(maintenant)),
    arretes: arretes.map((a) => ({ mois: a.mois, aReverserGnf: a.aReverserGnf, arreteLe: a.arreteLe.toISOString() })),
  };
}

export async function monReleve(user: JwtPayload, mois: string): Promise<ReleveMensuelView> {
  const s = await structureDuResponsable(user);
  bornesMois(mois);
  return (await releveArrete(s.idStructure, mois)) ?? releveProvisoire(s.idStructure, s.nom, s.type, mois);
}

// ── Le super admin ───────────────────────────────────────────────────────

export async function relevesDuMois(mois: string): Promise<ReleveAdminView[]> {
  bornesMois(mois);
  const [paiements, historique, arretes, regs] = await Promise.all([
    paiementsDuMois(mois),
    historiqueComplet(),
    prisma.releveMensuel.findMany({ where: { mois }, select: { idStructure: true, aReverserGnf: true } }),
    prisma.regularisationReleve.findMany({ where: { idReleve: null }, select: { idStructure: true, montantGnf: true } }),
  ]);
  const ids = [...new Set([...paiements.map((p) => p.idStructure), ...arretes.map((a) => a.idStructure), ...regs.map((r) => r.idStructure)])];
  if (ids.length === 0) return [];
  const structures = await prisma.structureSante.findMany({
    where: { id: { in: ids } }, select: { id: true, nom: true, type: true, compteReversement: { select: { numeroMobileMoney: true } } },
  });
  return structures.map((s) => {
    const arrete = arretes.find((a) => a.idStructure === s.id);
    const type = s.type as TypeStructure;
    const lignes = lignesAvecCommission(paiements.filter((p) => p.idStructure === s.id), historique, type);
    const regularisationGnf = regs.filter((r) => r.idStructure === s.id).reduce((t, r) => t + r.montantGnf, 0);
    return {
      idStructure: s.id, nomStructure: s.nom, typeStructure: type,
      aReverserGnf: arrete ? arrete.aReverserGnf : totaux(lignes, regularisationGnf).aReverserGnf,
      compteRenseigne: !!s.compteReversement?.numeroMobileMoney,
      arrete: !!arrete,
    };
  }).sort((a, b) => b.aReverserGnf - a.aReverserGnf);
}

/** Arreter un mois termine, pour toutes les structures qui ont de l'argent. */
export async function arreterMois(user: JwtPayload, mois: string, maintenant = new Date()): Promise<{ arretes: number }> {
  const { fin } = bornesMois(mois);
  if (fin > maintenant) throw new ConflictError("Un mois s'arrete une fois termine");
  const [paiements, historique] = await Promise.all([paiementsDuMois(mois), historiqueComplet()]);
  const regs = await prisma.regularisationReleve.findMany({ where: { idReleve: null, creeLe: { lt: fin } }, select: { id: true, idStructure: true, montantGnf: true } });
  const ids = [...new Set([...paiements.map((p) => p.idStructure), ...regs.map((r) => r.idStructure)])];
  if (ids.length === 0) return { arretes: 0 };
  const deja = new Set((await prisma.releveMensuel.findMany({ where: { mois, idStructure: { in: ids } }, select: { idStructure: true } })).map((r) => r.idStructure));
  const structures = await prisma.structureSante.findMany({ where: { id: { in: ids.filter((i) => !deja.has(i)) } }, select: { id: true, type: true } });
  let arretes = 0;
  for (const s of structures) {
    const lignes = lignesAvecCommission(paiements.filter((p) => p.idStructure === s.id), historique, s.type as TypeStructure);
    const siennes = regs.filter((r) => r.idStructure === s.id);
    const t = totaux(lignes, siennes.reduce((a, r) => a + r.montantGnf, 0));
    try {
      await prisma.$transaction(async (tx) => {
        const releve = await tx.releveMensuel.create({ data: { mois, idStructure: s.id, idArretePar: user.userId, ...t }, select: { id: true } });
        if (lignes.length) {
          await tx.ligneReleve.createMany({
            data: lignes.map((l) => ({ idReleve: releve.id, source: l.source, idSource: l.idSource, jour: new Date(l.jour), montantGnf: l.montantGnf, rembourseGnf: l.rembourseGnf, tauxBp: l.tauxBp, commissionGnf: l.commissionGnf })),
          });
        }
        if (siennes.length) {
          const r = await tx.regularisationReleve.updateMany({ where: { id: { in: siennes.map((g) => g.id) }, idReleve: null }, data: { idReleve: releve.id } });
          if (r.count !== siennes.length) throw new ConflictError('Une regularisation vient de changer');
        }
      });
      arretes += 1;
    } catch (e) {
      // Deux arrets en meme temps : le second bute sur l'unicite, il passe.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
      throw e;
    }
  }
  return { arretes };
}

export async function ajouterRegularisation(user: JwtPayload, dto: AjouterRegularisationDto): Promise<{ id: string }> {
  if (!Number.isInteger(dto.montantGnf) || dto.montantGnf === 0 || Math.abs(dto.montantGnf) > 2_000_000_000) {
    throw new ValidationError('Le montant est un entier non nul, positif en faveur de la structure');
  }
  const motif = dto.motif?.trim() ?? '';
  if (motif.length < 5) throw new ValidationError("Une regularisation demande un motif d'au moins cinq caracteres");
  const s = await prisma.structureSante.findUnique({ where: { id: dto.idStructure }, select: { id: true } });
  if (!s) throw new NotFoundError('Structure introuvable');
  return prisma.regularisationReleve.create({ data: { idStructure: s.id, montantGnf: dto.montantGnf, motif, idAuteur: user.userId }, select: { id: true } });
}

export async function releveAdmin(idStructure: string, mois: string): Promise<ReleveMensuelView> {
  bornesMois(mois);
  const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { nom: true, type: true } });
  if (!s) throw new NotFoundError('Structure introuvable');
  return (await releveArrete(idStructure, mois)) ?? releveProvisoire(idStructure, s.nom, s.type as TypeStructure, mois);
}
