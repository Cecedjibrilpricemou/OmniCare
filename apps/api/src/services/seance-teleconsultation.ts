// src/services/seance-teleconsultation.ts
//
// La vue d'une seance en ligne, commune a l'espace du patient et a l'onglet
// de l'accueil : l'heure, le medecin, le prix fige et ce qui reste a payer
// (lot T2), la salle d'attente et sa fenetre (lot T3).
import {
  DELAI_ANNULATION_DEFAUT_HEURES, REMBOURSEMENT_TARDIF_DEFAUT_POURCENT,
  fenetreSalle, limiteAnnulation, limiteRelance, type RaisonInterruption,
  type ChoixApresAnnulation, type EtatRemboursementSeance, type MotifAnnulationSeance, type OrigineAnnulationSeance,
  type RaisonRemboursementSeance, type RegleAnnulationSeance, type StatutRemboursementSeance, type Role, type SeanceTeleconsultationView, type StatutRendezVous,
  type DeclarationsPatientSeance, type SeancePatientView, type CreneauSecondeChance, type SecondeChanceView,
} from '@baobaoheath/shared-types';
import { resteAPayer } from './part-assureur';

export const SELECTION_FACTURE_SEANCE = {
  id: true, statut: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true,
} as const;

export type FactureSeance = {
  id: string; statut: string; totalGnf: number; remiseGnf: number; payeGnf: number; partAssureurGnf: number;
} | null | undefined;

/**
 * Les champs d'une seance que toutes les vues lisent : la salle (lot T3) et
 * la seance video (lot T4). A etaler dans chaque `select`.
 */
export const CHAMPS_SEANCE = {
  id: true, prevuLe: true, dureeMinutes: true, statut: true,
  entreSalleLe: true, dansLaSalle: true, presenceConfirmeeLe: true,
  seanceDebutLe: true, seanceFinLe: true, interrompueLe: true, raisonInterruption: true,
  // Lot T6 : la regle d'annulation figee, l'annulation, l'absence, le remboursement.
  delaiAnnulationHeures: true, remboursementTardifPourcent: true,
  annuleeLe: true, origineAnnulation: true, motifAnnulation: true, choixPatient: true, choixLe: true,
  autreHeureDemandeeLe: true, absentLe: true,
  // Seconde chance (2026-12-31).
  secondeChanceJusquA: true, secondeChanceDemandeeLe: true, creneauxSecondeChance: true,
  secondeChanceVueLe: true, secondeChanceUtiliseeLe: true, secondeChanceExpireeLe: true,
  remboursements: {
    select: { numero: true, raison: true, montantGnf: true, statut: true, rembourseLe: true },
    orderBy: { creeLe: 'asc' },
  },
} as const;

/**
 * Lot T4 : la temperature et le poids que le patient a declares. Des donnees
 * medicales, hors de CHAMPS_SEANCE : a ne selectionner que pour le patient
 * lui-meme ou le medecin de la seance, jamais pour l'accueil.
 */
export const CHAMPS_DECLARES_PATIENT = { temperatureDeclaree: true, poidsDeclareKg: true } as const;

export type RendezVousSeance = {
  id: string; prevuLe: Date; dureeMinutes: number | null; statut: string;
  entreSalleLe: Date | null; dansLaSalle: boolean; presenceConfirmeeLe: Date | null;
  seanceDebutLe: Date | null; seanceFinLe: Date | null; interrompueLe: Date | null; raisonInterruption: string | null;
  delaiAnnulationHeures: number | null; remboursementTardifPourcent: number | null;
  annuleeLe: Date | null; origineAnnulation: string | null; motifAnnulation: string | null; choixPatient: string | null;
  autreHeureDemandeeLe: Date | null; absentLe: Date | null;
  secondeChanceJusquA?: Date | null; secondeChanceDemandeeLe?: Date | null; creneauxSecondeChance?: unknown;
  secondeChanceVueLe?: Date | null; secondeChanceUtiliseeLe?: Date | null; secondeChanceExpireeLe?: Date | null;
  remboursements: { numero: string; raison: string; montantGnf: number; statut: string; rembourseLe: Date | null }[];
  medecin: { id: string; prenom: string; nom: string; role: string };
};

/**
 * Lot T6 : la regle d'annulation de la seance. Figee a l'acceptation ; une
 * seance d'avant le lot T6 sans regle prend celle par defaut.
 */
export function regleDeLaSeance(rdv: Pick<RendezVousSeance, 'delaiAnnulationHeures' | 'remboursementTardifPourcent'>): RegleAnnulationSeance {
  return {
    delaiHeures: rdv.delaiAnnulationHeures ?? DELAI_ANNULATION_DEFAUT_HEURES,
    remboursementTardifPourcent: rdv.remboursementTardifPourcent ?? REMBOURSEMENT_TARDIF_DEFAUT_POURCENT,
  };
}

function etatRemboursement(r: RendezVousSeance['remboursements'][number]): EtatRemboursementSeance {
  return {
    numero: r.numero, raison: r.raison as RaisonRemboursementSeance, montantGnf: r.montantGnf,
    statut: r.statut as StatutRemboursementSeance, rembourseLe: r.rembourseLe?.toISOString() ?? null,
  };
}

/** Le prix fige et ce qui reste a payer ; une facture annulee ne doit rien. */
export function argentSeance(f: FactureSeance): { montantGnf: number; resteGnf: number; idFacture: string | null } {
  if (!f || f.statut === 'ANNULEE') return { montantGnf: f?.totalGnf ?? 0, resteGnf: 0, idFacture: f?.id ?? null };
  return { montantGnf: f.totalGnf, resteGnf: resteAPayer(f), idFacture: f.id };
}

/** Les creneaux enregistres, tels que le patient les a donnes. */
function creneauxDe(valeur: unknown): CreneauSecondeChance[] {
  return Array.isArray(valeur) ? (valeur as CreneauSecondeChance[]) : [];
}

/**
 * Seconde chance (2026-12-31) : nulle tant qu'elle n'a jamais ete offerte.
 * Ouverte tant que le patient, absent, peut encore donner ses creneaux.
 */
export function vueSecondeChance(rdv: RendezVousSeance, maintenant = new Date()): SecondeChanceView | null {
  if (!rdv.secondeChanceJusquA) return null;
  const ouverte = rdv.statut === 'ABSENT' && !rdv.secondeChanceDemandeeLe && !rdv.secondeChanceExpireeLe
    && maintenant.getTime() <= rdv.secondeChanceJusquA.getTime();
  return {
    jusquA: rdv.secondeChanceJusquA.toISOString(),
    ouverte,
    demandeeLe: rdv.secondeChanceDemandeeLe?.toISOString() ?? null,
    creneaux: creneauxDe(rdv.creneauxSecondeChance),
    vueLe: rdv.secondeChanceVueLe?.toISOString() ?? null,
    utiliseeLe: rdv.secondeChanceUtiliseeLe?.toISOString() ?? null,
    expireeLe: rdv.secondeChanceExpireeLe?.toISOString() ?? null,
  };
}

export function vueSeance(rdv: RendezVousSeance, f: FactureSeance, maintenant = new Date()): SeanceTeleconsultationView {
  const argent = argentSeance(f);
  const { ouvre, ferme } = fenetreSalle(rdv.prevuLe);
  const regle = regleDeLaSeance(rdv);
  return {
    idRendezVous: rdv.id,
    prevuLe: rdv.prevuLe.toISOString(),
    dureeMinutes: rdv.dureeMinutes ?? 0,
    medecin: { ...rdv.medecin, role: rdv.medecin.role as Role },
    ...argent,
    // Lot T6 : une facture annulee (seance annulee sans paiement) n'est pas « payee ».
    payee: argent.resteGnf === 0 && f?.statut !== 'ANNULEE',
    statut: rdv.statut as StatutRendezVous,
    entreSalleLe: rdv.entreSalleLe?.toISOString() ?? null,
    dansLaSalle: rdv.dansLaSalle,
    presenceConfirmeeLe: rdv.presenceConfirmeeLe?.toISOString() ?? null,
    salleOuvreLe: ouvre.toISOString(),
    salleFermeLe: ferme.toISOString(),
    seanceDebutLe: rdv.seanceDebutLe?.toISOString() ?? null,
    seanceFinLe: rdv.seanceFinLe?.toISOString() ?? null,
    relanceJusquA: limiteRelance(rdv.prevuLe, rdv.dureeMinutes ?? 0).toISOString(),
    interrompueLe: rdv.interrompueLe?.toISOString() ?? null,
    raisonInterruption: (rdv.raisonInterruption as RaisonInterruption | null) ?? null,
    regleAnnulation: regle,
    limiteAnnulationLe: limiteAnnulation(rdv.prevuLe, regle.delaiHeures).toISOString(),
    annuleeLe: rdv.annuleeLe?.toISOString() ?? null,
    origineAnnulation: (rdv.origineAnnulation as OrigineAnnulationSeance | null) ?? null,
    motifAnnulation: (rdv.motifAnnulation as MotifAnnulationSeance | null) ?? null,
    choixPatient: (rdv.choixPatient as ChoixApresAnnulation | null) ?? null,
    autreHeureDemandeeLe: rdv.autreHeureDemandeeLe?.toISOString() ?? null,
    absentLe: rdv.absentLe?.toISOString() ?? null,
    secondeChance: vueSecondeChance(rdv, maintenant),
    remboursements: (rdv.remboursements ?? []).map(etatRemboursement),
  };
}

/** Lot T4 : la seance et les declarations du patient, pour lui ou son medecin seulement. */
export function vueSeancePatient(
  rdv: RendezVousSeance & DeclarationsPatientSeance,
  f: FactureSeance,
): SeancePatientView {
  return { ...vueSeance(rdv, f), temperatureDeclaree: rdv.temperatureDeclaree, poidsDeclareKg: rdv.poidsDeclareKg };
}
