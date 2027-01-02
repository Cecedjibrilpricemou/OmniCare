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
  AccepterTeleconsultationDto, DemandeRendezVousView, ReprogrammerSeanceDto, SeanceAccueilView,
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
import { CHAMPS_SEANCE, SELECTION_FACTURE_SEANCE, argentSeance, vueSeance } from './seance-teleconsultation';
import { exigerProposee } from './regles-teleconsultation.service';
import { diffuserRendezVous } from '../realtime/rendez-vous.events';

/** Ceux qui acceptent : l'accueil et le responsable. Jamais le medecin seul. */
const ROLES_ACCUEIL: string[] = [Role.AGENT_ACCUEIL, Role.ADMIN_STRUCTURE];

/** Les rendez-vous qui occupent encore le medecin. */
const STATUTS_OCCUPES = ['PLANIFIE', 'PRESENT', 'EN_CONSULTATION'] as const;

const UNE_HEURE = 60 * 60 * 1000;
const UN_JOUR = 24 * UNE_HEURE;

export async function structureDeLAccueil(user: JwtPayload): Promise<string> {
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
    select: { id: true, statut: true, motif: true, idPatient: true, idActeEnLigne: true, prixEnLigneGnf: true },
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
export async function chevauchement(idMedecin: string, prevuLe: Date, dureeMinutes: number, sauf?: string): Promise<Date | null> {
  const marge = dureeMinutes * 60 * 1000;
  const autre = await prisma.rendezVous.findFirst({
    where: {
      idMedecin,
      // Lot T6 : la seance qu'on deplace ne se gene pas elle-meme.
      ...(sauf ? { id: { not: sauf } } : {}),
      statut: { in: [...STATUTS_OCCUPES] },
      prevuLe: { gt: new Date(prevuLe.getTime() - marge), lt: new Date(prevuLe.getTime() + marge) },
    },
    select: { prevuLe: true },
    orderBy: { prevuLe: 'asc' },
  });
  return autre?.prevuLe ?? null;
}

/**
 * L'accueil peut baisser le prix vu par le patient (un geste), jamais
 * l'augmenter : le patient a demande la seance a ce prix-la.
 */
async function prixBaisse(
  idStructure: string,
  acte: { idActe: string; prixGnf?: number },
  dto: AccepterTeleconsultationDto,
): Promise<{ prixGnf: number; avantGnf: number; motif: string } | null> {
  if (dto.prixGnf === undefined) return null;
  const avantGnf = acte.prixGnf ?? (await prisma.acteTarife.findFirst({
    where: { id: acte.idActe, idStructure }, select: { prixGnf: true },
  }))?.prixGnf;
  if (avantGnf === undefined) throw new ValidationError('Consultation introuvable dans votre etablissement');
  if (!Number.isInteger(dto.prixGnf) || dto.prixGnf < 1 || dto.prixGnf >= avantGnf) {
    throw new ValidationError(`Le prix peut seulement baisser : moins de ${avantGnf} GNF`);
  }
  const motif = dto.motifPrix?.trim() ?? '';
  if (motif.length < 3) throw new ValidationError('Dites pourquoi le prix baisse');
  return { prixGnf: dto.prixGnf, avantGnf, motif };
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
  const acte = d.idActeEnLigne
    ? { idActe: d.idActeEnLigne, prixGnf: d.prixEnLigneGnf ?? undefined }
    : regles.idActeAncien ? { idActe: regles.idActeAncien, prixGnf: undefined } : null;
  if (!acte) throw new ValidationError("Cette demande n'indique pas de consultation : refusez-la, le patient en enverra une nouvelle");

  const medecin = await prisma.utilisateur.findFirst({
    where: {
      id: dto.idMedecin, role: { in: [...ROLES_PRATICIENS] }, estActif: true,
      OR: [{ idStructure }, { medecinProfile: { idStructure } }],
    },
    select: { id: true, prenom: true, nom: true, role: true },
  });
  if (!medecin) throw new ValidationError('Ce medecin n exerce pas dans votre etablissement');

  const baisse = await prixBaisse(idStructure, acte, dto);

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
        // Lot T6 : la regle d'annulation, figee comme le prix.
        delaiAnnulationHeures: regles.delaiAnnulationHeures,
        remboursementTardifPourcent: regles.remboursementTardifPourcent,
      },
    });
    // Lot T7 : la consultation choisie par le patient, au prix qu'il a vu.
    // Une demande d'avant le lot T7 garde l'ancien acte, au prix du moment.
    await facturerConsultation(tx, { id: visite.idEpisode, idStructure, idPatient: d.idPatient }, acte.idActe, user.userId, baisse?.prixGnf ?? acte.prixGnf);
    if (baisse) {
      await tx.journalAudit.create({
        data: {
          action: 'PRIX_TELECONSULTATION_BAISSE', ressource: 'demande_rendez_vous', idRessource: idDemande,
          idUtilisateur: user.userId,
          metadonnees: { idStructure, avantGnf: baisse.avantGnf, apresGnf: baisse.prixGnf, motif: baisse.motif },
        },
      });
    }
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
  ...CHAMPS_SEANCE, mode: true, modifieLe: true,
  idMedecin: true, idEpisode: true,
  medecin: { select: { id: true, prenom: true, nom: true, role: true } },
  patient: { select: { id: true, utilisateur: { select: { id: true, prenom: true, nom: true, email: true, langue: true } } } },
  episode: { select: { idStructure: true, factureVisite: { select: SELECTION_FACTURE_SEANCE } } },
} as const;

type SeanceRow = NonNullable<Awaited<ReturnType<typeof lireSeance>>>;

function lireSeance(idRendezVous: string) {
  return prisma.rendezVous.findUnique({ where: { id: idRendezVous }, select: SEANCE_SELECT });
}

function argent(s: SeanceRow): { montantGnf: number; resteGnf: number; idFacture: string | null } {
  return argentSeance(s.episode?.factureVisite);
}

/**
 * Les seances en ligne a venir de l'etablissement, avec leur paiement. Lot
 * T4 : avec celles qui ont ete interrompues depuis moins de 30 jours, a
 * reprogrammer.
 */
export async function seancesAVenir(user: JwtPayload): Promise<SeanceAccueilView[]> {
  const idStructure = await structureDeLAccueil(user);
  const rows = await prisma.rendezVous.findMany({
    where: {
      mode: 'EN_LIGNE',
      episode: { idStructure },
      OR: [
        // Une seance commencee il y a moins d'une heure reste a l'ecran.
        { statut: { in: [...STATUTS_OCCUPES] }, prevuLe: { gte: new Date(Date.now() - UNE_HEURE) } },
        { statut: 'INTERROMPU', interrompueLe: { gte: new Date(Date.now() - 30 * UN_JOUR) } },
        // Lot T6 : les seances annulees ou manquees du mois, pour leur suite
        // (choix du patient, reprogrammation, etat du remboursement).
        { statut: { in: ['ANNULE', 'ABSENT'] }, prevuLe: { gte: new Date(Date.now() - 30 * UN_JOUR) } },
        // Seconde chance : des disponibilites recues restent a reprogrammer.
        { statut: 'ABSENT', secondeChanceDemandeeLe: { not: null }, secondeChanceUtiliseeLe: null, secondeChanceExpireeLe: null },
      ],
    },
    select: SEANCE_SELECT,
    orderBy: { prevuLe: 'asc' },
    take: 200,
  });
  return rows
    .filter((s) => s.medecin)
    .map((s) => ({
      ...vueSeance({ ...s, medecin: s.medecin! }, s.episode?.factureVisite),
      patient: { id: s.patient.id, prenom: s.patient.utilisateur.prenom, nom: s.patient.utilisateur.nom },
    }));
}

async function seanceDeLaStructure(user: JwtPayload, idRendezVous: string) {
  const idStructure = await structureDeLAccueil(user);
  const s = await lireSeance(idRendezVous);
  if (!s || s.mode !== 'EN_LIGNE' || s.episode?.idStructure !== idStructure || !s.medecin) {
    throw new NotFoundError('Seance en ligne introuvable dans votre etablissement');
  }
  return { ...s, medecin: s.medecin };
}

async function vueAccueil(idRendezVous: string): Promise<SeanceAccueilView> {
  const maj = (await lireSeance(idRendezVous))!;
  return {
    ...vueSeance({ ...maj, medecin: maj.medecin! }, maj.episode?.factureVisite),
    patient: { id: maj.patient.id, prenom: maj.patient.utilisateur.prenom, nom: maj.patient.utilisateur.nom },
  };
}

/**
 * Lot T3 : l'accueil confirme la presence notee par le clic du patient. Un
 * seul gagnant ; qui et quand vont au journal d'audit, sans texte medical.
 */
export async function confirmerPresence(user: JwtPayload, idRendezVous: string): Promise<SeanceAccueilView> {
  const s = await seanceDeLaStructure(user, idRendezVous);
  if (!s.entreSalleLe || !['PRESENT', 'EN_CONSULTATION'].includes(s.statut)) {
    throw new ConflictError("Le patient n'est pas encore entre dans la salle");
  }
  if (s.presenceConfirmeeLe) throw new ConflictError('La presence de ce patient est deja confirmee');

  const maintenant = new Date();
  await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, presenceConfirmeeLe: null, statut: { in: ['PRESENT', 'EN_CONSULTATION'] } },
      data: { presenceConfirmeeLe: maintenant, idPresenceConfirmeePar: user.userId },
    });
    if (prise.count === 0) throw new ConflictError('La presence vient d etre confirmee ou corrigee par quelqu un d autre');
    await tx.journalAudit.create({
      data: {
        action: 'PRESENCE_TELECONSULTATION_CONFIRMEE', ressource: 'rendez_vous', idRessource: idRendezVous,
        idUtilisateur: user.userId, metadonnees: { confirmeeLe: maintenant.toISOString(), entreSalleLe: s.entreSalleLe!.toISOString() },
      },
    });
  });
  await diffuserRendezVous(idRendezVous);
  return vueAccueil(idRendezVous);
}

/**
 * Lot T3 : l'accueil corrige une presence (« pas arrive ») : la seance
 * redevient PLANIFIE et sort de la file du medecin. Si le patient est bien
 * la, il entre de nouveau dans la salle pendant la fenetre. Qui et quand vont
 * au journal d'audit.
 */
export async function corrigerPresence(user: JwtPayload, idRendezVous: string): Promise<SeanceAccueilView> {
  const s = await seanceDeLaStructure(user, idRendezVous);
  if (s.statut !== 'PRESENT') throw new ConflictError('Seule une presence notee, et pas encore appelee, se corrige');

  const maintenant = new Date();
  await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: 'PRESENT' },
      data: {
        statut: 'PLANIFIE', arriveeLe: null, entreSalleLe: null, dansLaSalle: false,
        presenceConfirmeeLe: null, idPresenceConfirmeePar: null,
      },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient de changer : rechargez la liste');
    await tx.journalAudit.create({
      data: {
        action: 'PRESENCE_TELECONSULTATION_CORRIGEE', ressource: 'rendez_vous', idRessource: idRendezVous,
        idUtilisateur: user.userId,
        metadonnees: { corrigeeLe: maintenant.toISOString(), avant: { statut: 'PRESENT', entreSalleLe: s.entreSalleLe?.toISOString() ?? null }, apres: { statut: 'PLANIFIE' } },
      },
    });
  });

  await notifierSansBloquer({
    idUtilisateur: s.patient.utilisateur.id,
    type: 'RAPPEL_RENDEZ_VOUS',
    titre: "Votre presence n'a pas ete confirmee",
    contenu: "L'accueil n'a pas pu confirmer votre presence. Si vous etes la, entrez de nouveau dans la salle d'attente.",
    lienAction: '/patient/rendez-vous',
    metadonnees: { idRendezVous },
  });
  await diffuserRendezVous(idRendezVous);
  return vueAccueil(idRendezVous);
}

/**
 * Lot T4 (2026-12-12) : reprogrammer une seance interrompue. **Sans nouvelle
 * facture** (regle de la feuille de route) : c'est la meme seance, dans la
 * meme visite, avec la meme facture deja payee ; seule l'heure change. La
 * salle, la presence et les rappels repartent de zero. Qui, et l'heure
 * d'avant et d'apres, vont au journal d'audit.
 *
 * Lot T6 : aussi une seance dont le patient a demande une autre heure, et une
 * seance annulee par la clinique ou le patient a choisi une nouvelle heure.
 * La regle d'annulation figee reste celle de la seance.
 */
export async function reprogrammerSeance(
  user: JwtPayload,
  idRendezVous: string,
  dto: ReprogrammerSeanceDto,
): Promise<SeanceAccueilView> {
  const s = await seanceDeLaStructure(user, idRendezVous);
  const pourquoi = raisonDeReprogrammer(s);
  if (!pourquoi) {
    throw new ConflictError('Seule une seance interrompue, une autre heure demandee, un report choisi par le patient ou une seconde chance se reprogramme ici');
  }
  const prevuLe = new Date(dto.prevuLe);
  if (Number.isNaN(prevuLe.getTime())) throw new ValidationError('Date de seance invalide');
  if (prevuLe.getTime() <= Date.now()) throw new ValidationError('Choisissez une heure a venir');

  const occupe = await chevauchement(s.medecin.id, prevuLe, s.dureeMinutes ?? 20, idRendezVous);
  if (occupe) {
    throw new ConflictError(`Ce medecin a deja un rendez-vous a ${formaterQuand(occupe)} : choisissez une autre heure`);
  }

  const maintenant = new Date();
  await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: s.statut as 'INTERROMPU' | 'PLANIFIE' | 'ANNULE' | 'ABSENT', modifieLe: s.modifieLe },
      data: {
        statut: 'PLANIFIE', prevuLe,
        arriveeLe: null, entreSalleLe: null, dansLaSalle: false, presenceConfirmeeLe: null, idPresenceConfirmeePar: null,
        seanceDebutLe: null, seanceFinLe: null, interrompueLe: null, raisonInterruption: null,
        rappel24h: false, rappel2h: false, rappel1h: false,
        // Lot T6 : la demande ou l'annulation est traitee.
        autreHeureDemandeeLe: null, annuleeLe: null, idAnnuleePar: null, origineAnnulation: null,
        motifAnnulation: null, choixPatient: null, choixLe: null,
        // Seconde chance : l'absence est effacee, la chance est utilisee (une seule).
        absentLe: null,
        ...(pourquoi === 'SECONDE_CHANCE' ? { secondeChanceUtiliseeLe: maintenant } : {}),
      },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient d etre reprogrammee par quelqu un d autre');
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_REPROGRAMMEE', ressource: 'rendez_vous', idRessource: idRendezVous,
        idUtilisateur: user.userId,
        metadonnees: {
          reprogrammeeLe: maintenant.toISOString(), avant: s.prevuLe.toISOString(), apres: prevuLe.toISOString(),
          raison: pourquoi, sansNouvelleFacture: true,
        },
      },
    });
  });

  await prevenirPatient('FIXEE', idRendezVous);
  await notifierSansBloquer({
    idUtilisateur: s.medecin.id,
    type: 'RAPPEL_RENDEZ_VOUS',
    titre: 'Consultation en ligne reprogrammee',
    contenu: `La seance de ${s.patient.utilisateur.prenom} ${s.patient.utilisateur.nom} est reprogrammee le ${formaterQuand(prevuLe)}.`,
    lienAction: '/medecin/agenda',
    metadonnees: { idRendezVous },
  });
  await diffuserRendezVous(idRendezVous);
  return vueAccueil(idRendezVous);
}

/**
 * Lot T6 : pourquoi une seance peut etre reprogrammee par l'accueil, ou
 * `null` si elle ne le peut pas.
 */
function raisonDeReprogrammer(s: Pick<SeanceRow, 'statut' | 'raisonInterruption' | 'autreHeureDemandeeLe' | 'origineAnnulation' | 'choixPatient' | 'secondeChanceDemandeeLe' | 'secondeChanceUtiliseeLe' | 'secondeChanceExpireeLe'>): string | null {
  if (s.statut === 'INTERROMPU') return s.raisonInterruption ?? 'INTERROMPUE';
  if (s.statut === 'ABSENT' && s.secondeChanceDemandeeLe && !s.secondeChanceUtiliseeLe && !s.secondeChanceExpireeLe) return 'SECONDE_CHANCE';
  if (s.statut === 'PLANIFIE' && s.autreHeureDemandeeLe) return 'AUTRE_HEURE_DEMANDEE';
  if (s.statut === 'ANNULE' && s.origineAnnulation === 'CLINIQUE' && s.choixPatient === 'REPROGRAMMATION') return 'ANNULATION_CLINIQUE';
  return null;
}

// ── Prevenir le patient ──────────────────────────────────────────────

/**
 * Lot T4 : la seance n'a pas pu se faire. Le patient l'apprend dans son
 * espace et par e-mail ; l'accueil, qui doit la reprogrammer, dans le sien.
 * Ni motif ni texte medical.
 */
export async function prevenirInterruption(idRendezVous: string): Promise<void> {
  const s = await lireSeance(idRendezVous);
  if (!s) return;
  const patient = s.patient.utilisateur;
  let contenu = "Votre consultation en ligne n'a pas pu avoir lieu. La clinique va vous proposer une nouvelle heure, sans nouveau paiement.";
  if (!patient.email) contenu += ' Ajoutez une adresse e-mail dans votre profil pour recevoir aussi ces messages par e-mail.';
  await notifierSansBloquer({
    idUtilisateur: patient.id,
    type: 'RAPPEL_RENDEZ_VOUS',
    titre: "Votre consultation en ligne n'a pas pu avoir lieu",
    contenu,
    lienAction: '/patient/rendez-vous',
    metadonnees: { idRendezVous },
  });
  await courriel('INTERROMPUE', patient, {});

  if (!s.episode?.idStructure) return;
  const accueil = await prisma.utilisateur.findMany({
    where: { idStructure: s.episode.idStructure, role: { in: [Role.AGENT_ACCUEIL, Role.ADMIN_STRUCTURE] }, estActif: true },
    select: { id: true },
    take: 10,
  });
  for (const a of accueil) {
    await notifierSansBloquer({
      idUtilisateur: a.id,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Consultation en ligne a reprogrammer',
      contenu: `La seance de ${patient.prenom} ${patient.nom} a ete interrompue. Proposez une nouvelle heure, sans nouvelle facture.`,
      lienAction: '/hopital/teleconsultations',
      metadonnees: { idRendezVous },
    });
  }
}

type Destinataire = { id: string; prenom: string; nom: string; email: string | null; langue: string | null };

export async function courriel(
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

type CourrielAvecHeure = Extract<CourrielTeleconsultation, 'FIXEE' | 'RAPPEL_VEILLE' | 'RAPPEL_1H'>;

const TITRES: Record<CourrielAvecHeure, string> = {
  FIXEE: 'Votre consultation en ligne est fixee',
  RAPPEL_VEILLE: 'Rappel : consultation en ligne demain',
  RAPPEL_1H: 'Votre consultation en ligne commence dans une heure',
};

/**
 * Dans l'espace du patient, et par e-mail s'il en a un. Sans adresse, le
 * message l'invite a en ajouter une. Ni etablissement ni motif.
 */
async function prevenirPatient(type: CourrielAvecHeure, idRendezVous: string): Promise<void> {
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
