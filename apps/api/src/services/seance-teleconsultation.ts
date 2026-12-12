// src/services/seance-teleconsultation.ts
//
// La vue d'une seance en ligne, commune a l'espace du patient et a l'onglet
// de l'accueil : l'heure, le medecin, le prix fige et ce qui reste a payer
// (lot T2), la salle d'attente et sa fenetre (lot T3).
import {
  fenetreSalle, limiteRelance, type RaisonInterruption, type Role, type SeanceTeleconsultationView, type StatutRendezVous,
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
  temperatureDeclaree: true, poidsDeclareKg: true,
} as const;

export type RendezVousSeance = {
  id: string; prevuLe: Date; dureeMinutes: number | null; statut: string;
  entreSalleLe: Date | null; dansLaSalle: boolean; presenceConfirmeeLe: Date | null;
  seanceDebutLe: Date | null; seanceFinLe: Date | null; interrompueLe: Date | null; raisonInterruption: string | null;
  temperatureDeclaree: number | null; poidsDeclareKg: number | null;
  medecin: { id: string; prenom: string; nom: string; role: string };
};

/** Le prix fige et ce qui reste a payer ; une facture annulee ne doit rien. */
export function argentSeance(f: FactureSeance): { montantGnf: number; resteGnf: number; idFacture: string | null } {
  if (!f || f.statut === 'ANNULEE') return { montantGnf: f?.totalGnf ?? 0, resteGnf: 0, idFacture: f?.id ?? null };
  return { montantGnf: f.totalGnf, resteGnf: resteAPayer(f), idFacture: f.id };
}

export function vueSeance(rdv: RendezVousSeance, f: FactureSeance): SeanceTeleconsultationView {
  const argent = argentSeance(f);
  const { ouvre, ferme } = fenetreSalle(rdv.prevuLe);
  return {
    idRendezVous: rdv.id,
    prevuLe: rdv.prevuLe.toISOString(),
    dureeMinutes: rdv.dureeMinutes ?? 0,
    medecin: { ...rdv.medecin, role: rdv.medecin.role as Role },
    ...argent,
    payee: argent.resteGnf === 0,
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
    temperatureDeclaree: rdv.temperatureDeclaree,
    poidsDeclareKg: rdv.poidsDeclareKg,
  };
}
