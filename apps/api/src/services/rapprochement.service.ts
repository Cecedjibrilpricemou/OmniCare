// Le rapprochement quotidien des paiements (EF-08-08, 2026-11-29).
//
// Chaque nuit, chaque operation de la passerelle ouverte la veille - factures
// (consultations, commandes) et ventes au comptoir payees par mobile - est
// relue aupres de Chap Chap Pay, et comparee a ce que dit notre base.
//
//   - **Abouti chez l'operateur, en attente chez nous** : le patient a paye et
//     nous ne l'avons pas enregistre (rappel perdu). On rattrape aussitot, par
//     le meme chemin que la relecture manuelle, et on le garde pour trace.
//   - **Paye chez nous, pas chez l'operateur** : le plus grave ; a verifier.
//   - **Abouti chez l'operateur, mais annule chez nous** : de l'argent encaisse
//     sur une vente ou une facture annulee, donc a rendre.
//   - **Un autre montant** que celui attendu.
//   - **Illisible** : l'operation n'a pas pu etre relue ; a reprendre.
//
// Les ecarts attendent l'administration, qui les marque traites avec une note.
// Un jour se rapproche une fois ; le relancer ne cree pas de doublon (un ecart
// par operation et par jour).
import { InvoiceStatus, StatutVente, TypeEcartPaiement } from '../config/generated/client/client';
import type { Prisma } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import type { JwtPayload } from '../types/auth.types';
import { NotFoundError, ValidationError } from '../utils/app-error';
import * as chapchap from './chapchap.service';
import { appliquerStatutPasserelle } from './paiement.service';
import { appliquerPaiementVente } from './vente.service';
import { notifierSansBloquer } from './notification.service';
import type { EcartPaiementView, RapprochementJourView, RapprochementsView } from '@baobaoheath/shared-types';

const JOUR_MS = 24 * 60 * 60 * 1000;

/** Minuit UTC du jour de `date` : l'heure de Conakry est celle de Greenwich. */
export function debutDuJour(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

interface Constat {
  type: TypeEcartPaiement;
  montantAttenduGnf: number;
  montantOperateurGnf: number | null;
  statutPlateforme: string;
  statutOperateur: string | null;
  detail: string;
  corrigeAuto?: boolean;
}

/**
 * Ce que l'operateur dit d'un paiement, compare a ce que dit notre base. Pur :
 * aucune ecriture ici, le rattrapage se decide a part.
 */
export function comparer(
  plateforme: { paye: boolean; annule: boolean; statut: string; montantGnf: number },
  operateur: { statut: string | undefined; montantGnf: number },
  comparerMontant: boolean,
): Constat | null {
  const opPaye = chapchap.estPaye(operateur.statut);
  const base = {
    montantAttenduGnf: plateforme.montantGnf,
    montantOperateurGnf: operateur.montantGnf,
    statutPlateforme: plateforme.statut,
    statutOperateur: operateur.statut ?? null,
  };
  if (plateforme.paye && !opPaye) {
    return { ...base, type: 'PAYE_SANS_OPERATEUR', detail: "Enregistre comme paye, mais l'operateur ne confirme pas le paiement." };
  }
  if (opPaye && plateforme.annule) {
    return { ...base, type: 'ENCAISSE_ANNULE', detail: "L'operateur a encaisse un paiement annule chez nous : l'argent est a rendre." };
  }
  if (opPaye && comparerMontant && operateur.montantGnf !== plateforme.montantGnf) {
    return { ...base, type: 'MONTANT_DIFFERENT', detail: "L'operateur a encaisse un autre montant que celui attendu." };
  }
  if (opPaye && !plateforme.paye) {
    return { ...base, type: 'ENCAISSE_NON_ENREGISTRE', detail: "Paye chez l'operateur, en attente chez nous : rattrape par le rapprochement.", corrigeAuto: true };
  }
  return null;
}

/**
 * Rapprocher un jour. `forcer` le refait meme s'il est termine (bouton de
 * l'administration) ; sinon un jour termine n'est pas relu.
 */
export async function rapprocherJour(jourDemande: Date, forcer = false): Promise<RapprochementJourView | null> {
  if (!chapchap.chapchapEstConfigure()) return null;
  const jour = debutDuJour(jourDemande);
  const lendemain = new Date(jour.getTime() + JOUR_MS);

  const existant = await prisma.rapprochementJour.findUnique({ where: { jour } });
  if (existant?.termineLe && !forcer) return null;
  await prisma.rapprochementJour.upsert({
    where: { jour },
    create: { jour },
    update: { commenceLe: new Date(), termineLe: null },
  });

  const comparerMontant = chapchap.configurationChapChap().fraisPortesPar === 'deduct';
  const [factures, ventes] = await Promise.all([
    // Les paiements demo (2026-12-30) n'ont rien encaisse : rien a rapprocher.
    prisma.facture.findMany({
      where: { idOperation: { not: null }, NOT: { idOperation: { startsWith: chapchap.PREFIXE_DEMO } }, creeLe: { gte: jour, lt: lendemain } },
      select: { id: true, idOperation: true, statut: true, montantGnf: true, commande: { select: { idPharmacie: true } } },
    }),
    prisma.venteComptoir.findMany({
      where: { idOperation: { not: null }, NOT: { idOperation: { startsWith: chapchap.PREFIXE_DEMO } }, creeLe: { gte: jour, lt: lendemain } },
      select: { id: true, idOperation: true, statut: true, montantPatientGnf: true, idStructure: true },
    }),
  ]);

  let lues = 0, ecarts = 0, corriges = 0;
  const noter = async (idOperation: string, c: Constat, lien: { idFacture?: string; idVente?: string; idStructure?: string | null }) => {
    await prisma.ecartPaiement.upsert({
      where: { jour_idOperation: { jour, idOperation } },
      create: { jour, idOperation, ...c, corrigeAuto: c.corrigeAuto ?? false, ...lien, idStructure: lien.idStructure ?? null },
      update: { ...c, corrigeAuto: c.corrigeAuto ?? false },
    });
    if (c.corrigeAuto) corriges++; else ecarts++;
  };

  for (const f of factures) {
    const idOperation = f.idOperation!;
    const lien = { idFacture: f.id, idStructure: f.commande?.idPharmacie ?? null };
    let operation: chapchap.OperationChapChap;
    try {
      operation = await chapchap.relireOperation(idOperation);
      lues++;
    } catch (e) {
      await noter(idOperation, illisible(f.statut, f.montantGnf, e), lien);
      continue;
    }
    const constat = comparer(
      { paye: f.statut === InvoiceStatus.PAYEE, annule: f.statut === InvoiceStatus.ANNULEE, statut: f.statut, montantGnf: f.montantGnf },
      { statut: operation.statut, montantGnf: operation.montantGnf },
      comparerMontant,
    );
    if (!constat) continue;
    if (constat.corrigeAuto && operation.statut) {
      await appliquerStatutPasserelle(f.id, operation.statut, {
        referenceTransaction: operation.referenceTransaction, moyenPaiement: operation.moyenPaiement,
      });
    }
    await noter(idOperation, constat, lien);
  }

  for (const v of ventes) {
    const idOperation = v.idOperation!;
    const lien = { idVente: v.id, idStructure: v.idStructure };
    let operation: chapchap.OperationChapChap;
    try {
      operation = await chapchap.relireOperation(idOperation);
      lues++;
    } catch (e) {
      await noter(idOperation, illisible(v.statut, v.montantPatientGnf, e), lien);
      continue;
    }
    const constat = comparer(
      { paye: v.statut === StatutVente.PAYEE, annule: v.statut === StatutVente.ANNULEE, statut: v.statut, montantGnf: v.montantPatientGnf },
      { statut: operation.statut, montantGnf: operation.montantGnf },
      comparerMontant,
    );
    if (!constat) continue;
    if (constat.corrigeAuto && operation.statut) {
      await appliquerPaiementVente(v.id, operation.statut, { referenceTransaction: operation.referenceTransaction });
    }
    await noter(idOperation, constat, lien);
  }

  const fini = await prisma.rapprochementJour.update({
    where: { jour },
    data: { termineLe: new Date(), lues, ecarts, corriges },
  });
  logger.info('[RAPPROCHEMENT] jour rapproche', { jour: jour.toISOString().slice(0, 10), lues, ecarts, corriges });
  if (ecarts > 0) await prevenirAdministration(jour, ecarts);
  return versJour(fini);
}

function illisible(statut: string, montantGnf: number, e: unknown): Constat {
  return {
    type: 'ILLISIBLE',
    montantAttenduGnf: montantGnf,
    montantOperateurGnf: null,
    statutPlateforme: statut,
    statutOperateur: null,
    detail: `L'operation n'a pas pu etre relue : ${e instanceof Error ? e.message : 'erreur inconnue'}`,
  };
}

/** Le super administrateur est prevenu des qu'un jour a des ecarts a traiter. */
async function prevenirAdministration(jour: Date, ecarts: number): Promise<void> {
  const admins = await prisma.utilisateur.findMany({ where: { role: 'SUPER_ADMIN', estActif: true }, select: { id: true } });
  const date = jour.toISOString().slice(0, 10);
  for (const a of admins) {
    await notifierSansBloquer({
      idUtilisateur: a.id,
      type: 'ECART_PAIEMENT',
      titre: 'Ecarts de paiement a traiter',
      contenu: `Le rapprochement du ${date} avec la passerelle a trouve ${ecarts} ecart(s) a verifier.`,
      lienAction: '/admin/rapprochement',
      metadonnees: { jour: date },
    });
  }
}

/**
 * Ce que le job appelle toutes les heures : la veille et l'avant-veille, si
 * elles ne sont pas encore rapprochees. Un serveur arrete une nuit rattrape
 * ainsi le jour manque.
 */
export async function rapprocherJoursManquants(maintenant = new Date()): Promise<number> {
  let faits = 0;
  for (const recul of [1, 2]) {
    const r = await rapprocherJour(new Date(debutDuJour(maintenant).getTime() - recul * JOUR_MS));
    if (r) faits++;
  }
  return faits;
}

// ── L'ecran de l'administration ──────────────────────────────────────

function versJour(j: { jour: Date; commenceLe: Date; termineLe: Date | null; lues: number; ecarts: number; corriges: number }): RapprochementJourView {
  return {
    jour: j.jour.toISOString().slice(0, 10),
    commenceLe: j.commenceLe.toISOString(),
    termineLe: j.termineLe?.toISOString() ?? null,
    lues: j.lues, ecarts: j.ecarts, corriges: j.corriges,
  };
}

const ECART_SELECT = {
  id: true, jour: true, type: true, idOperation: true, montantAttenduGnf: true, montantOperateurGnf: true,
  statutPlateforme: true, statutOperateur: true, detail: true, corrigeAuto: true, creeLe: true,
  idFacture: true, idVente: true, idStructure: true, traiteLe: true, noteTraitement: true,
  traitePar: { select: { prenom: true, nom: true } },
} satisfies Prisma.EcartPaiementSelect;

type LigneEcart = Prisma.EcartPaiementGetPayload<{ select: typeof ECART_SELECT }>;

function versEcart(e: LigneEcart, structures: Map<string, string>): EcartPaiementView {
  return {
    id: e.id,
    jour: e.jour.toISOString().slice(0, 10),
    type: e.type,
    idOperation: e.idOperation,
    montantAttenduGnf: e.montantAttenduGnf,
    montantOperateurGnf: e.montantOperateurGnf,
    statutPlateforme: e.statutPlateforme,
    statutOperateur: e.statutOperateur,
    detail: e.detail,
    corrigeAuto: e.corrigeAuto,
    origine: e.idVente ? 'VENTE' : 'FACTURE',
    structure: e.idStructure ? structures.get(e.idStructure) ?? null : null,
    traiteLe: e.traiteLe?.toISOString() ?? null,
    noteTraitement: e.noteTraitement,
    traitePar: e.traitePar ? `${e.traitePar.prenom} ${e.traitePar.nom}` : null,
  };
}

/** Les trente derniers jours, et les ecarts : a traiter d'abord. */
export async function listerRapprochements(): Promise<RapprochementsView> {
  const [jours, ecarts] = await Promise.all([
    prisma.rapprochementJour.findMany({ orderBy: { jour: 'desc' }, take: 30 }),
    prisma.ecartPaiement.findMany({
      where: { OR: [{ traiteLe: null, corrigeAuto: false }, { creeLe: { gte: new Date(Date.now() - 30 * JOUR_MS) } }] },
      select: ECART_SELECT,
      orderBy: [{ jour: 'desc' }, { creeLe: 'desc' }],
      take: 300,
    }),
  ]);
  const ids = [...new Set(ecarts.map((e) => e.idStructure).filter((x): x is string => !!x))];
  const structures = new Map(
    (ids.length ? await prisma.structureSante.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true } }) : [])
      .map((s) => [s.id, s.nom]),
  );
  const vues = ecarts.map((e) => versEcart(e, structures));
  return {
    configure: chapchap.chapchapEstConfigure(),
    jours: jours.map(versJour),
    aTraiter: vues.filter((e) => !e.traiteLe && !e.corrigeAuto),
    traites: vues.filter((e) => e.traiteLe || e.corrigeAuto),
  };
}

/** Marquer un ecart traite, avec ce qui a ete fait. */
export async function traiterEcart(user: JwtPayload, idEcart: string, note: string): Promise<void> {
  const propre = note.replace(/\s+/g, ' ').trim();
  if (propre.length < 5) throw new ValidationError('Dites en quelques mots ce qui a ete fait.');
  const fait = await prisma.ecartPaiement.updateMany({
    where: { id: idEcart, traiteLe: null },
    data: { traiteLe: new Date(), noteTraitement: propre, idTraitePar: user.userId },
  });
  if (fait.count === 0) throw new NotFoundError('Ecart introuvable, ou deja traite');
}

/** Relancer un jour, a la demande : la passerelle etait injoignable, par exemple. */
export async function relancerJour(jour: string): Promise<RapprochementJourView | null> {
  const date = new Date(`${jour}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new ValidationError('Jour invalide');
  if (date.getTime() >= debutDuJour(new Date()).getTime()) {
    throw new ValidationError("Seul un jour termine se rapproche : aujourd'hui n'est pas fini.");
  }
  if (!chapchap.chapchapEstConfigure()) throw new ValidationError("La passerelle de paiement n'est pas configuree.");
  return rapprocherJour(date, true);
}
