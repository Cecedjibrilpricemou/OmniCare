// src/services/teleconsultation-accueil.service.ts
//
// Lot T2 (2026-12-11) : l'onglet « Teleconsultations » de l'accueil.
//
// **L'accueil ou le responsable de la clinique accepte**, jamais le medecin
// seul : il choisit le medecin et l'heure. Accepter ouvre la visite, cree le
// rendez-vous en ligne et facture l'acte choisi par la clinique, **au prix du
// moment** : un tarif change ensuite ne touche pas a cette seance. Le patient
// paie en ligne, apres l'acceptation et jamais avant.
//
// Un medecin ne peut pas avoir deux rendez-vous qui se chevauchent, au
// cabinet comme en ligne.
//
// Le patient est prevenu dans son espace, et par e-mail s'il en a un. Sans
// adresse, il est invite a en ajouter une. **Jamais de SMS.**
import type {
  AccepterTeleconsultationDto, DemandeRendezVousView, SeanceAccueilView,
} from '@baobaoheath/shared-types';
import { Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { ROLES_PRATICIENS, nomDuPraticien } from '../utils/praticien.util';
import { demanderAccesDossier } from './acces-dossier.service';
import { DEMANDE_INCLUDE, ouvrirVisite, structureDuProfessionnel, versVue } from './demande-rendez-vous.service';
import { envoyerCourrielTeleconsultation, type CourrielTeleconsultation } from './email.service';
import { facturerConsultation } from './facture-visite.service';
import { formaterQuand, langueDe } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';
import { resteAPayer } from './part-assureur';
import { exigerProposee } from './regles-teleconsultation.service';

/** Ceux qui acceptent : l'accueil et le responsable. Jamais le medecin seul. */
const ROLES_ACCUEIL: string[] = [Role.AGENT_ACCUEIL, Role.ADMIN_STRUCTURE];

/** Les rendez-vous qui occupent encore le medecin. */
const STATUTS_OCCUPES = ['PLANIFIE', 'PRESENT', 'EN_CONSULTATION'] as const;

const UNE_HEURE = 60 * 60 * 1000;
const UN_JOUR = 24 * UNE_HEURE;

async function structureDeLAccueil(user: JwtPayload): Promise<string> {
  if (!ROLES_ACCUEIL.includes(user.role)) throw new ForbiddenError('Reserve a l accueil et au responsable de l etablissement');
  return structureDuProfessionnel(user.userId);
}

/** Les demandes en ligne en attente, la plus ancienne d'abord. */
export async function demandesEnLigne(user: JwtPayload): Promise<DemandeRendezVousView[]> {
  const idStructure = await structureDeLAccueil(user);
  const rows = await prisma.demandeRendezVous.findMany({
    where: { idStructure, statut: 'EN_ATTENTE', mode: 'EN_LIGNE' },
    include: DEMANDE_INCLUDE,
    orderBy: { creeLe: 'asc' },
    take: 100,
  });
  return rows.map(versVue);
}

async function demandeEnAttente(idStructure: string, idDemande: string) {
  const d = await prisma.demandeRendezVous.findFirst({
    where: { id: idDemande, idStructure, mode: 'EN_LIGNE' },
    select: { id: true, statut: true, motif: true, idPatient: true },
  });
  if (!d) throw new NotFoundError('Demande en ligne introuvable dans votre etablissement');
  if (d.statut !== 'EN_ATTENTE') throw new ConflictError('Cette demande a deja ete traitee');
  return d;
}

/**
 * Le premier rendez-vous du medecin qui chevauche la seance, au cabinet comme
 * en ligne. Un rendez-vous au cabinet n'a pas de duree : il compte pour la
 * duree d'une seance.
 */
export async function chevauchement(idMedecin: string, prevuLe: Date, dureeMinutes: number): Promise<Date | null> {
  const marge = dureeMinutes * 60 * 1000;
  const autre = await prisma.rendezVous.findFirst({
    where: {
      idMedecin,
      statut: { in: [...STATUTS_OCCUPES] },
      prevuLe: { gt: new Date(prevuLe.getTime() - marge), lt: new Date(prevuLe.getTime() + marge) },
    },
    select: { prevuLe: true },
    orderBy: { prevuLe: 'asc' },
  });
  return autre?.prevuLe ?? null;
}

/**
 * Accepter : choisir le medecin et l'heure. Un seul gagnant si deux personnes
 * acceptent en meme temps.
 */
export async function accepterEnLigne(
  user: JwtPayload,
  idDemande: string,
  dto: AccepterTeleconsultationDto,
): Promise<DemandeRendezVousView> {
  const idStructure = await structureDeLAccueil(user);
  const prevuLe = new Date(dto.prevuLe);
  if (Number.isNaN(prevuLe.getTime())) throw new ValidationError('Date de seance invalide');
  const maintenant = new Date();
  if (prevuLe.getTime() <= maintenant.getTime()) throw new ValidationError('Choisissez une heure a venir');

  const d = await demandeEnAttente(idStructure, idDemande);
  const regles = await exigerProposee(idStructure);

  const medecin = await prisma.utilisateur.findFirst({
    where: {
      id: dto.idMedecin, role: { in: [...ROLES_PRATICIENS] }, estActif: true,
      OR: [{ idStructure }, { medecinProfile: { idStructure } }],
    },
    select: { id: true, prenom: true, nom: true, role: true },
  });
  if (!medecin) throw new ValidationError('Ce medecin n exerce pas dans votre etablissement');

  const occupe = await chevauchement(medecin.id, prevuLe, regles.dureeMinutes);
  if (occupe) {
    throw new ConflictError(`Ce medecin a deja un rendez-vous a ${formaterQuand(occupe)} : choisissez une autre heure`);
  }

  const delai = prevuLe.getTime() - maintenant.getTime();
  const cree = await prisma.$transaction(async (tx) => {
    // Le verrou : un seul gagnant, jamais deux seances pour une demande.
    const prise = await tx.demandeRendezVous.updateMany({
      where: { id: idDemande, statut: 'EN_ATTENTE' },
      data: { statut: 'ACCEPTEE', traiteeLe: maintenant, idTraitePar: user.userId, idMedecin: medecin.id },
    });
    if (prise.count === 0) throw new ConflictError('Cette demande vient d etre traitee par quelqu un d autre');

    const visite = await ouvrirVisite(tx, {
      idDemande, motif: d.motif, idStructure, idPatient: d.idPatient,
      idMedecin: medecin.id, idAuteur: user.userId, prevuLe,
      rendezVous: {
        mode: 'EN_LIGNE',
        dureeMinutes: regles.dureeMinutes,
        // Une seance fixee pour bientot : la confirmation tient lieu de rappel.
        rappel24h: delai <= UN_JOUR,
        rappel1h: delai <= UNE_HEURE,
      },
    });
    // Le prix du moment, fige sur la ligne de la facture.
    await facturerConsultation(tx, { id: visite.idEpisode, idStructure, idPatient: d.idPatient }, regles.idActe, user.userId);
    return visite;
  });

  // L'historique, au-dela de cette visite, demande l'accord du patient.
  await demanderAccesDossier({ idPatient: d.idPatient, idMedecin: medecin.id, ...cree, prevuLe });

  await prevenirPatient('FIXEE', cree.idRendezVous);
  await notifierSansBloquer({
    idUtilisateur: medecin.id,
    type: 'RAPPEL_RENDEZ_VOUS',
    titre: 'Consultation en ligne',
    contenu: `Une consultation en ligne vous est confiee le ${formaterQuand(prevuLe)}.`,
    lienAction: '/medecin/agenda',
    metadonnees: { idRendezVous: cree.idRendezVous },
  });

  const maj = await prisma.demandeRendezVous.findUniqueOrThrow({ where: { id: idDemande }, include: DEMANDE_INCLUDE });
  return versVue(maj);
}

/**
 * Refuser, avec un motif. **Le motif est montre au patient dans son espace**,
 * jamais dans un e-mail ni une notification.
 */
export async function refuserEnLigne(user: JwtPayload, idDemande: string, motif: string): Promise<DemandeRendezVousView> {
  const idStructure = await structureDeLAccueil(user);
  const raison = motif.trim();
  if (raison.length < 5) throw new ValidationError('Indiquez un motif de refus');
  const d = await demandeEnAttente(idStructure, idDemande);

  const prise = await prisma.demandeRendezVous.updateMany({
    where: { id: idDemande, statut: 'EN_ATTENTE' },
    data: { statut: 'REFUSEE', traiteeLe: new Date(), idTraitePar: user.userId, motifRefus: raison },
  });
  if (prise.count === 0) throw new ConflictError('Cette demande vient d etre traitee par quelqu un d autre');

  const patient = await prisma.utilisateur.findFirst({
    where: { patientProfile: { id: d.idPatient } },
    select: { id: true, prenom: true, nom: true, email: true, langue: true },
  });
  if (patient) {
    await notifierSansBloquer({
      idUtilisateur: patient.id,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Votre demande de consultation en ligne',
      contenu: "Votre demande de consultation en ligne n'a pas pu aboutir. Le motif est dans votre espace.",
      lienAction: '/patient/rendez-vous',
      metadonnees: { idDemande },
    });
    await courriel('REFUSEE', patient, {});
  }

  const maj = await prisma.demandeRendezVous.findUniqueOrThrow({ where: { id: idDemande }, include: DEMANDE_INCLUDE });
  return versVue(maj);
}

const SEANCE_SELECT = {
  id: true, prevuLe: true, dureeMinutes: true, statut: true,
  medecin: { select: { id: true, prenom: true, nom: true, role: true } },
  patient: { select: { id: true, utilisateur: { select: { id: true, prenom: true, nom: true, email: true, langue: true } } } },
  episode: { select: { factureVisite: { select: { id: true, statut: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true } } } },
} as const;

type SeanceRow = NonNullable<Awaited<ReturnType<typeof lireSeance>>>;

function lireSeance(idRendezVous: string) {
  return prisma.rendezVous.findUnique({ where: { id: idRendezVous }, select: SEANCE_SELECT });
}

function argent(s: SeanceRow): { montantGnf: number; resteGnf: number; idFacture: string | null } {
  const f = s.episode?.factureVisite;
  if (!f || f.statut === 'ANNULEE') return { montantGnf: f?.totalGnf ?? 0, resteGnf: 0, idFacture: f?.id ?? null };
  return { montantGnf: f.totalGnf, resteGnf: resteAPayer(f), idFacture: f.id };
}

/** Les seances en ligne a venir de l'etablissement, avec leur paiement. */
export async function seancesAVenir(user: JwtPayload): Promise<SeanceAccueilView[]> {
  const idStructure = await structureDeLAccueil(user);
  const rows = await prisma.rendezVous.findMany({
    where: {
      mode: 'EN_LIGNE',
      statut: { in: [...STATUTS_OCCUPES] },
      episode: { idStructure },
      // Une seance commencee il y a moins d'une heure reste a l'ecran.
      prevuLe: { gte: new Date(Date.now() - UNE_HEURE) },
    },
    select: SEANCE_SELECT,
    orderBy: { prevuLe: 'asc' },
    take: 200,
  });
  return rows
    .filter((s) => s.medecin)
    .map((s) => {
      const a = argent(s);
      return {
        idRendezVous: s.id,
        prevuLe: s.prevuLe.toISOString(),
        dureeMinutes: s.dureeMinutes ?? 0,
        statut: s.statut,
        medecin: s.medecin!,
        patient: { id: s.patient.id, prenom: s.patient.utilisateur.prenom, nom: s.patient.utilisateur.nom },
        ...a,
        payee: a.resteGnf === 0,
      };
    });
}

// ── Prevenir le patient ──────────────────────────────────────────────

type Destinataire = { id: string; prenom: string; nom: string; email: string | null; langue: string | null };

async function courriel(
  type: CourrielTeleconsultation,
  patient: Destinataire,
  details: { medecin?: string; quand?: string; resteGnf?: number },
): Promise<void> {
  if (!patient.email) return;
  try {
    await envoyerCourrielTeleconsultation({
      type,
      destinataire: patient.email,
      prenomNom: `${patient.prenom} ${patient.nom}`,
      langue: langueDe(patient),
      ...details,
    });
  } catch (e) {
    logger.error('[TELECONSULTATION] courriel non envoye', { type, erreur: e instanceof Error ? e.message : String(e) });
  }
}

const TITRES: Record<Exclude<CourrielTeleconsultation, 'REFUSEE'>, string> = {
  FIXEE: 'Votre consultation en ligne est fixee',
  RAPPEL_VEILLE: 'Rappel : consultation en ligne demain',
  RAPPEL_1H: 'Votre consultation en ligne commence dans une heure',
};

/**
 * Dans l'espace du patient, et par e-mail s'il en a un. Sans adresse, le
 * message l'invite a en ajouter une. Ni etablissement ni motif.
 */
async function prevenirPatient(type: Exclude<CourrielTeleconsultation, 'REFUSEE'>, idRendezVous: string): Promise<void> {
  const s = await lireSeance(idRendezVous);
  if (!s?.medecin) return;
  const patient = s.patient.utilisateur;
  const langue = langueDe(patient);
  const medecin = nomDuPraticien(s.medecin);
  const { resteGnf } = argent(s);

  let contenu = `Consultation en ligne le ${formaterQuand(s.prevuLe)} avec ${medecin}.`;
  if (resteGnf > 0) contenu += ` A payer avant l'heure de la seance : ${resteGnf} GNF.`;
  if (!patient.email) contenu += ' Ajoutez une adresse e-mail dans votre profil pour recevoir aussi les rappels par e-mail.';

  await notifierSansBloquer({
    idUtilisateur: patient.id,
    type: 'RAPPEL_RENDEZ_VOUS',
    titre: TITRES[type],
    contenu,
    lienAction: resteGnf > 0 ? '/patient/paiements' : '/patient/rendez-vous',
    metadonnees: { idRendezVous },
  });
  await courriel(type, patient, { medecin, quand: formaterQuand(s.prevuLe, langue), resteGnf });
}

/**
 * Les rappels : la veille (moins de 24 h avant) et une heure avant. Chaque
 * rappel part une seule fois : la case est cochee avant l'envoi, et seul
 * celui qui la coche envoie. Jamais de SMS.
 */
export async function envoyerRappelsTeleconsultation(maintenant = new Date()): Promise<{ veille: number; uneHeure: number }> {
  const t = maintenant.getTime();
  const base = { mode: 'EN_LIGNE' as const, statut: 'PLANIFIE' as const };

  const uneHeure = await prisma.rendezVous.findMany({
    where: { ...base, rappel1h: false, prevuLe: { gt: maintenant, lte: new Date(t + UNE_HEURE) } },
    select: { id: true },
    take: 200,
  });
  let n1 = 0;
  for (const r of uneHeure) {
    // La veille n'a plus de sens une heure avant.
    const pris = await prisma.rendezVous.updateMany({ where: { id: r.id, rappel1h: false }, data: { rappel1h: true, rappel24h: true } });
    if (pris.count === 0) continue;
    await prevenirPatient('RAPPEL_1H', r.id);
    n1 += 1;
  }

  const veille = await prisma.rendezVous.findMany({
    where: { ...base, rappel24h: false, prevuLe: { gt: new Date(t + UNE_HEURE), lte: new Date(t + UN_JOUR) } },
    select: { id: true },
    take: 200,
  });
  let n24 = 0;
  for (const r of veille) {
    const pris = await prisma.rendezVous.updateMany({ where: { id: r.id, rappel24h: false }, data: { rappel24h: true } });
    if (pris.count === 0) continue;
    await prevenirPatient('RAPPEL_VEILLE', r.id);
    n24 += 1;
  }
  return { veille: n24, uneHeure: n1 };
}
