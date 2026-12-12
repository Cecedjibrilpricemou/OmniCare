// src/services/seance-video.service.ts
//
// Lot T4 (2026-12-12) : la seance video de la consultation en ligne.
//
// Les regles, validees le 2026-12-12 :
//   - le medecin clique « Commencer » sur un patient de la salle : la fiche de
//     consultation s'ouvre, marquee « en ligne », et l'appel part ; le patient
//     decroche d'un clic, la seance passe en consultation ;
//   - l'appel est **strictement entre le medecin et le patient de la seance** :
//     personne d'autre ne peut le rejoindre ;
//   - l'audio seul est autorise. Si le medecin juge que l'examen demande la
//     video, il interrompt la seance, qui sera reprogrammee sans nouvelle
//     facture ;
//   - l'un ou l'autre relance l'appel jusqu'a la fin prevue + 10 minutes.
//     Au-dela, une seance qui n'a pas pu se faire passe en « interrompue »,
//     et l'accueil la reprogramme sans nouvelle facture ;
//   - **seul le medecin termine** la seance ; le patient voit alors un resume
//     sans contenu medical : la date, la duree, le medecin ;
//   - rien n'est enregistre, ni image ni son. Le journal d'audit garde le
//     debut, la fin et la duree, jamais de texte medical ;
//   - sans relais TURN en service, pas d'appel : on le dit clairement.
import {
  fenetreSalle, limiteRelance,
  type AppelLanceReponse, type CommencerSeanceView, type DeclarerConstantesDto, type InterrompreSeanceDto,
  type SeancePatientView,
} from '@baobaoheath/shared-types';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { diffuserRendezVous } from '../realtime/rendez-vous.events';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estPraticien, nomDuPraticien } from '../utils/praticien.util';
import { cacheDel } from '../utils/cache';
import { relaisDisponible } from '../utils/relais-turn.util';
import * as appels from './appels.service';
import { formaterQuand } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';
import { lancerRecherchePharmacie } from './commande.service';
import { envoyerCourrielOrdonnanceDisponible } from './email.service';
import { getValeursParametres } from './parametres.service';
import { CHAMPS_DECLARES_PATIENT, CHAMPS_SEANCE, SELECTION_FACTURE_SEANCE, argentSeance, vueSeancePatient } from './seance-teleconsultation';
import { prevenirInterruption } from './teleconsultation-accueil.service';
import { exigerOuverte } from './teleconsultation.service';

const SELECTION = {
  ...CHAMPS_SEANCE,
  // Seuls le patient et le medecin de la seance passent par ce service.
  ...CHAMPS_DECLARES_PATIENT,
  mode: true, idConsultation: true, idEpisode: true, idMedecin: true,
  medecin: { select: { id: true, prenom: true, nom: true, role: true, photoUrl: true } },
  patient: { select: { id: true, idUtilisateur: true, utilisateur: { select: { id: true, prenom: true, nom: true, photoUrl: true, email: true, langue: true } } } },
  episode: { select: { idStructure: true, motif: true, factureVisite: { select: SELECTION_FACTURE_SEANCE } } },
} as const;

/** Une seance ou l'appel peut encore partir. */
const STATUTS_APPEL = ['PRESENT', 'EN_CONSULTATION'];

export { relaisDisponible };

const SANS_RELAIS = "Le relais video n'est pas encore installe sur le serveur : la consultation en ligne est indisponible.";

async function lire(idRendezVous: string) {
  const rdv = await prisma.rendezVous.findUnique({ where: { id: idRendezVous }, select: SELECTION });
  if (!rdv || rdv.mode !== 'EN_LIGNE' || !rdv.medecin) throw new NotFoundError('Seance en ligne introuvable');
  return { ...rdv, medecin: rdv.medecin };
}
type Seance = Awaited<ReturnType<typeof lire>>;

/** Le medecin de la seance, et lui seul. */
async function seanceDuMedecin(user: JwtPayload, idRendezVous: string): Promise<Seance> {
  if (!estPraticien(user.role)) throw new ForbiddenError('Reserve au medecin de la seance');
  const rdv = await lire(idRendezVous);
  if (rdv.idMedecin !== user.userId) throw new NotFoundError('Seance en ligne introuvable');
  return rdv;
}

function vue(rdv: Seance): SeancePatientView {
  return vueSeancePatient(rdv, rdv.episode?.factureVisite);
}

/** L'appel peut-il partir maintenant ? Payee, dans la fenetre, relais en service. */
function exigerAppelPossible(rdv: Seance, maintenant: Date): void {
  if (!relaisDisponible()) throw new ConflictError(SANS_RELAIS);
  if (!STATUTS_APPEL.includes(rdv.statut)) throw new ConflictError("Cette seance n'est plus ouverte");
  if (maintenant < fenetreSalle(rdv.prevuLe).ouvre) throw new ConflictError("La seance n'a pas encore commence");
  if (maintenant > limiteRelance(rdv.prevuLe, rdv.dureeMinutes ?? 0)) {
    throw new ConflictError("L'heure de la seance est passee : elle ne peut plus etre relancee");
  }
  if (argentSeance(rdv.episode?.factureVisite).resteGnf > 0) throw new ForbiddenError("La seance n'est pas payee");
}

/**
 * « Commencer » : le medecin ouvre la fiche de consultation de la seance,
 * marquee « en ligne ». Ce que le patient a declare dans la salle y entre,
 * marque « declare par le patient ». Une seance reprogrammee reprend sa
 * fiche. L'appel part ensuite du navigateur du medecin.
 */
export async function commencerSeance(user: JwtPayload, idRendezVous: string, maintenant = new Date()): Promise<CommencerSeanceView> {
  await exigerOuverte();
  const rdv = await seanceDuMedecin(user, idRendezVous);
  exigerAppelPossible(rdv, maintenant);
  if (!rdv.entreSalleLe) throw new ConflictError("Le patient n'est pas encore entre dans la salle");

  let idConsultation = rdv.idConsultation;
  if (!idConsultation) {
    idConsultation = await prisma.$transaction(async (tx) => {
      const creee = await tx.consultation.create({
        data: {
          idPatient: rdv.patient.id,
          idEpisode: rdv.idEpisode,
          motifPrincipal: rdv.episode?.motif?.trim() || 'Consultation en ligne',
          symptomes: [],
          statut: 'EN_COURS',
          enLigne: true,
          idMedecinValideur: user.userId,
          ...(rdv.temperatureDeclaree != null || rdv.poidsDeclareKg != null
            ? { constantes: { create: { temperature: rdv.temperatureDeclaree, poidsKg: rdv.poidsDeclareKg, alertes: [], declareesParPatient: true } } }
            : {}),
        },
        select: { id: true },
      });
      // Une seule fiche par seance : deux clics simultanes n'en ouvrent pas deux.
      const lien = await tx.rendezVous.updateMany({
        where: { id: idRendezVous, idConsultation: null },
        data: { idConsultation: creee.id },
      });
      if (lien.count === 0) throw new ConflictError('La fiche de cette seance vient d etre ouverte : rechargez');
      return creee.id;
    });
    if (rdv.idEpisode) {
      await prisma.episodeSoins.updateMany({ where: { id: rdv.idEpisode, statut: 'OUVERT' }, data: { statut: 'EN_COURS' } });
    }
  }

  return {
    idRendezVous,
    idConsultation,
    patient: { prenom: rdv.patient.utilisateur.prenom, nom: rdv.patient.utilisateur.nom, photoUrl: rdv.patient.utilisateur.photoUrl },
    relanceJusquA: limiteRelance(rdv.prevuLe, rdv.dureeMinutes ?? 0).toISOString(),
  };
}

/**
 * L'appel d'une seance, lance depuis le socket. Le medecin appelle une fois
 * la fiche ouverte ; le patient ne fait que relancer une seance deja
 * commencee. Personne d'autre ne peut appeler, ni etre appele.
 */
export async function lancerAppel(
  user: JwtPayload,
  socketId: string,
  idRendezVous: string,
  video: boolean,
  maintenant = new Date(),
): Promise<AppelLanceReponse> {
  let rdv: Seance;
  try {
    await exigerOuverte();
    rdv = await lire(idRendezVous);
  } catch (e) {
    return { ok: false, raison: 'interdit', message: (e as Error).message };
  }
  const estMedecin = rdv.idMedecin === user.userId;
  const estPatient = user.role === 'PATIENT' && rdv.patient.idUtilisateur === user.userId;
  if (!estMedecin && !estPatient) return { ok: false, raison: 'interdit', message: 'Seance en ligne introuvable.' };
  if (!relaisDisponible()) return { ok: false, raison: 'relais', message: SANS_RELAIS };
  try {
    exigerAppelPossible(rdv, maintenant);
  } catch (e) {
    return { ok: false, raison: 'interdit', message: (e as Error).message };
  }
  if (estMedecin && !rdv.idConsultation) return { ok: false, raison: 'interdit', message: 'Ouvrez d abord la seance.' };
  if (estPatient && rdv.statut !== 'EN_CONSULTATION') {
    return { ok: false, raison: 'interdit', message: 'Le medecin va vous appeler.' };
  }

  const appelant = estMedecin
    ? { id: rdv.medecin.id, prenom: nomDuPraticien(rdv.medecin), nom: '', photoUrl: rdv.medecin.photoUrl }
    : { id: rdv.patient.utilisateur.id, prenom: rdv.patient.utilisateur.prenom, nom: rdv.patient.utilisateur.nom, photoUrl: rdv.patient.utilisateur.photoUrl };
  const idAppele = estMedecin ? rdv.patient.idUtilisateur : rdv.medecin.id;
  if (!idAppele) return { ok: false, raison: 'interdit', message: 'Seance en ligne introuvable.' };

  return appels.lancerSeance(user, socketId, {
    idAppele,
    appelant,
    video,
    absent: estMedecin
      ? "Le patient n'a pas la plateforme ouverte. Il est prevenu : rappelez-le dans un instant."
      : "Le medecin n'a pas la plateforme ouverte. Il vous rappellera.",
    crochets: { idRendezVous, surDecroche: () => debuterSeance(idRendezVous) },
  }).then(async (r) => {
    if (!r.ok && r.raison === 'absent' && estMedecin) {
      await notifierSansBloquer({
        idUtilisateur: idAppele,
        type: 'RAPPEL_RENDEZ_VOUS',
        titre: 'Le medecin vous appelle',
        contenu: 'Votre consultation en ligne commence. Ouvrez votre espace pour repondre.',
        lienAction: '/patient/rendez-vous',
        metadonnees: { idRendezVous },
      });
    }
    return r;
  });
}

/**
 * Premiere fois que l'appel aboutit : la seance passe en consultation, et son
 * debut va au journal d'audit. Une relance ne change pas le debut.
 */
export async function debuterSeance(idRendezVous: string, maintenant = new Date()): Promise<void> {
  const prise = await prisma.rendezVous.updateMany({
    where: { id: idRendezVous, statut: 'PRESENT', seanceDebutLe: null },
    data: { statut: 'EN_CONSULTATION', seanceDebutLe: maintenant, dansLaSalle: false },
  });
  if (prise.count === 0) return;
  const rdv = await prisma.rendezVous.findUnique({ where: { id: idRendezVous }, select: { idMedecin: true } });
  if (rdv?.idMedecin) {
    await prisma.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_DEBUT', ressource: 'rendez_vous', idRessource: idRendezVous,
        idUtilisateur: rdv.idMedecin, metadonnees: { debutLe: maintenant.toISOString() },
      },
    });
  }
  await diffuserRendezVous(idRendezVous);
}

/**
 * « Terminer » : le medecin seul. L'appel s'arrete ; le patient voit un
 * resume sans contenu medical. Debut, fin et duree vont au journal d'audit.
 */
export async function terminerSeance(user: JwtPayload, idRendezVous: string, maintenant = new Date()): Promise<SeancePatientView> {
  const rdv = await seanceDuMedecin(user, idRendezVous);
  if (rdv.statut !== 'EN_CONSULTATION' || !rdv.seanceDebutLe) {
    throw new ConflictError("La seance n'a pas commence : si elle ne peut pas se faire, interrompez-la");
  }
  // Lot T5 : « Terminer », c'est aussi signer la fiche et ses ordonnances.
  // Le passage a TERMINE et la signature se font d'un seul coup : si la
  // signature echoue, la seance reste EN_CONSULTATION et « Terminer » reste
  // possible (sinon la fiche en ligne ne pourrait plus etre signee).
  const signees = await terminerEtSigner(rdv, user, maintenant);
  appels.terminerAppelsDeLaSeance(idRendezVous);
  await cacheDel(`medecin:dashboard:${user.userId}`);

  const dureeSecondes = Math.max(0, Math.round((maintenant.getTime() - rdv.seanceDebutLe.getTime()) / 1000));
  await prisma.journalAudit.create({
    data: {
      action: 'TELECONSULTATION_FIN', ressource: 'rendez_vous', idRessource: idRendezVous, idUtilisateur: user.userId,
      metadonnees: { debutLe: rdv.seanceDebutLe.toISOString(), finLe: maintenant.toISOString(), dureeSecondes },
    },
  });
  if (rdv.patient.idUtilisateur) {
    const minutes = Math.max(1, Math.round(dureeSecondes / 60));
    await notifierSansBloquer({
      idUtilisateur: rdv.patient.idUtilisateur,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Consultation en ligne terminee',
      contenu: `Consultation en ligne du ${formaterQuand(rdv.seanceDebutLe)}, ${minutes} min, avec ${nomDuPraticien(rdv.medecin)}.`,
      lienAction: '/patient/rendez-vous',
      metadonnees: { idRendezVous },
    });
  }
  await apresSignature(rdv, user, signees);
  await diffuserRendezVous(idRendezVous);
  return vue(await lire(idRendezVous));
}

type OrdonnanceSignee = { id: string; numero: string; nombreLignes: number };

/**
 * Lot T5 : a « Terminer », la seance passe TERMINE et la fiche en ligne est
 * signee comme le « Valider et signer » du cabinet, dans la MEME transaction :
 * la consultation passe TERMINEE, et chaque ordonnance redigee pendant la
 * seance est signee par le medecin, avec la meme validite qu'au cabinet
 * (parametre prescription.dureeValiditeJours). Apres, plus aucune ligne ne
 * s'ajoute : il faut une nouvelle consultation.
 */
async function terminerEtSigner(rdv: Seance, user: JwtPayload, maintenant: Date): Promise<OrdonnanceSignee[]> {
  const idConsultation = rdv.idConsultation;
  const { prescription } = await getValeursParametres();
  const valideJusquau = new Date(maintenant);
  valideJusquau.setDate(valideJusquau.getDate() + prescription.dureeValiditeJours);
  return prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: rdv.id, statut: 'EN_CONSULTATION' },
      data: { statut: 'TERMINE', seanceFinLe: maintenant, dansLaSalle: false },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient de changer : rechargez');
    if (!idConsultation) return [];
    await tx.consultation.update({ where: { id: idConsultation }, data: { statut: 'TERMINEE', signeLe: maintenant } });
    const aSigner = await tx.ordonnance.findMany({
      where: { idConsultation, signePar: null, lignes: { some: {} } },
      select: { id: true, numero: true, _count: { select: { lignes: true } } },
    });
    if (aSigner.length === 0) return [];
    await tx.ordonnance.updateMany({
      where: { id: { in: aSigner.map((o) => o.id) }, signePar: null },
      data: { signePar: user.userId, signeLe: maintenant, valideJusquau },
    });
    return aSigner.map((o) => ({ id: o.id, numero: o.numero, nombreLignes: o._count.lignes }));
  });
}

/**
 * Lot T5 : apres la signature. Le journal garde le numero, le medecin,
 * l'heure et le nombre de lignes, jamais un nom de medicament. Le patient est
 * prevenu dans son espace et par e-mail (« une ordonnance est disponible »,
 * rien d'autre), ou invite a ajouter une adresse. Puis le meme circuit
 * qu'au cabinet : l'appel aux pharmacies.
 */
async function apresSignature(rdv: Seance, user: JwtPayload, signees: OrdonnanceSignee[]): Promise<void> {
  if (signees.length === 0) return;
  for (const o of signees) {
    await prisma.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_ORDONNANCE_SIGNEE', ressource: 'ordonnances', idRessource: o.id, idUtilisateur: user.userId,
        metadonnees: { numero: o.numero, idRendezVous: rdv.id, nombreLignes: o.nombreLignes },
      },
    });
  }
  const patient = rdv.patient.utilisateur;
  if (rdv.patient.idUtilisateur && patient) {
    await notifierSansBloquer({
      idUtilisateur: rdv.patient.idUtilisateur,
      type: 'ORDONNANCE_SIGNEE',
      titre: 'Ordonnance disponible',
      contenu: patient.email
        ? 'Une ordonnance est disponible dans votre espace.'
        : 'Une ordonnance est disponible dans votre espace. Ajoutez une adresse e-mail dans votre profil pour recevoir aussi ces messages par e-mail.',
      lienAction: '/patient/ordonnances',
      metadonnees: { idOrdonnances: signees.map((o) => o.id) },
    });
    if (patient.email) {
      try {
        await envoyerCourrielOrdonnanceDisponible({
          destinataire: patient.email,
          prenomNom: `${patient.prenom} ${patient.nom}`,
          langue: patient.langue === 'en' ? 'en' : 'fr',
        });
      } catch (e) {
        logger.warn('[TELECONSULTATION] e-mail d ordonnance non envoye', { erreur: (e as Error).message });
      }
    }
  }
  for (const o of signees) {
    try {
      await lancerRecherchePharmacie(o.id);
    } catch (e) {
      logger.warn('[ORDONNANCE] appel aux pharmacies impossible', { idOrdonnance: o.id, erreur: (e as Error).message });
    }
  }
}

/** Passer la seance en « interrompue » : un seul gagnant, puis on previent. */
async function interrompre(
  idRendezVous: string,
  raison: 'VIDEO_REQUISE' | 'COUPURE' | 'NON_FAITE',
  idAuteur: string | null,
  maintenant: Date,
  statuts: string[],
): Promise<boolean> {
  const prise = await prisma.rendezVous.updateMany({
    where: { id: idRendezVous, statut: { in: statuts as never } },
    data: { statut: 'INTERROMPU', interrompueLe: maintenant, raisonInterruption: raison, dansLaSalle: false },
  });
  if (prise.count === 0) return false;
  appels.terminerAppelsDeLaSeance(idRendezVous);
  if (idAuteur) {
    await prisma.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_INTERROMPUE', ressource: 'rendez_vous', idRessource: idRendezVous, idUtilisateur: idAuteur,
        metadonnees: { interrompueLe: maintenant.toISOString(), raison, automatique: raison === 'NON_FAITE' },
      },
    });
  }
  await prevenirInterruption(idRendezVous);
  await diffuserRendezVous(idRendezVous);
  return true;
}

/**
 * Le medecin interrompt : l'examen demande la video, ou l'appel a coupe et
 * ne reprend pas. L'accueil reprogramme, sans nouvelle facture.
 */
export async function interrompreSeance(
  user: JwtPayload,
  idRendezVous: string,
  dto: InterrompreSeanceDto,
  maintenant = new Date(),
): Promise<SeancePatientView> {
  if (dto.raison !== 'VIDEO_REQUISE' && dto.raison !== 'COUPURE') throw new ValidationError("Raison d'interruption inconnue");
  const rdv = await seanceDuMedecin(user, idRendezVous);
  if (!STATUTS_APPEL.includes(rdv.statut)) throw new ConflictError("Cette seance n'est plus ouverte");
  const ok = await interrompre(idRendezVous, dto.raison, user.userId, maintenant, STATUTS_APPEL);
  if (!ok) throw new ConflictError('La seance vient de changer : rechargez');
  return vue(await lire(idRendezVous));
}

/**
 * Le passage du temps : une seance dont le patient etait dans la salle mais
 * dont l'appel n'a jamais abouti, passee la fin prevue + 10 minutes, est
 * interrompue (« non faite »). Une seance commencee reste au medecin : lui
 * seul la termine, ou l'interrompt.
 */
export async function interrompreSeancesNonFaites(maintenant = new Date()): Promise<number> {
  const candidates = await prisma.rendezVous.findMany({
    where: {
      mode: 'EN_LIGNE', statut: 'PRESENT', seanceDebutLe: null,
      prevuLe: { lt: new Date(maintenant.getTime() - 10 * 60_000) },
    },
    select: { id: true, prevuLe: true, dureeMinutes: true, idMedecin: true },
    take: 200,
  });
  let n = 0;
  for (const r of candidates) {
    if (maintenant <= limiteRelance(r.prevuLe, r.dureeMinutes ?? 0)) continue;
    try {
      if (await interrompre(r.id, 'NON_FAITE', r.idMedecin, maintenant, ['PRESENT'])) n++;
    } catch (e) {
      logger.error('[TELECONSULTATION] interruption automatique', { idRendezVous: r.id, erreur: (e as Error).message });
    }
  }
  return n;
}

/**
 * Le patient declare lui-meme sa temperature et son poids, dans la salle.
 * Facultatif ; la fiche les montre « declare par le patient ».
 */
export async function declarerConstantes(
  idUtilisateur: string,
  idRendezVous: string,
  dto: DeclarerConstantesDto,
): Promise<SeancePatientView> {
  const rdv = await lire(idRendezVous);
  if (rdv.patient.idUtilisateur !== idUtilisateur) throw new NotFoundError('Seance en ligne introuvable');
  if (!['PLANIFIE', ...STATUTS_APPEL].includes(rdv.statut)) throw new ConflictError("Cette seance n'est plus ouverte");
  const temperature = dto.temperature ?? null;
  const poidsKg = dto.poidsKg ?? null;
  if (temperature !== null && (!Number.isFinite(temperature) || temperature < 30 || temperature > 45)) {
    throw new ValidationError('Temperature entre 30 et 45 degres');
  }
  if (poidsKg !== null && (!Number.isFinite(poidsKg) || poidsKg < 0.5 || poidsKg > 400)) {
    throw new ValidationError('Poids entre 0,5 et 400 kg');
  }
  await prisma.rendezVous.update({
    where: { id: idRendezVous },
    data: { temperatureDeclaree: temperature, poidsDeclareKg: poidsKg },
  });
  // La fiche deja ouverte les recoit aussi, si le medecin n'y a encore rien
  // saisi : ce qu'il a ecrit ne s'efface pas.
  if (rdv.idConsultation) {
    const c = await prisma.constantesVitales.findUnique({ where: { idConsultation: rdv.idConsultation }, select: { id: true } });
    if (!c) {
      await prisma.constantesVitales.create({
        data: { idConsultation: rdv.idConsultation, temperature, poidsKg, alertes: [], declareesParPatient: true },
      });
    }
  }
  await diffuserRendezVous(idRendezVous);
  return vue(await lire(idRendezVous));
}
