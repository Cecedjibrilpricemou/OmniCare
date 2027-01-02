// src/services/annulations-teleconsultation.service.ts
//
// Lot T6 (2026-12-12) : absences, retards et annulations des seances en ligne.
//
// - Le patient annule depuis son espace jusqu'a l'heure de la seance. Dans
//   le delai de la clinique (2 h par defaut), tout ce qu'il a paye lui est
//   rendu ; apres, le pourcentage de la clinique (0 % par defaut).
// - Avant ce delai, il peut aussi « demander une autre heure » : l'accueil
//   reprogramme, sans nouveau paiement. Il ne deplace jamais lui-meme.
// - La clinique (accueil ou responsable) annule avec un motif choisi dans une
//   liste. Si le patient avait paye, **il choisit** : remboursement entier ou
//   nouvelle heure sans payer.
// - Sans choix du patient 7 jours apres une annulation par la clinique, le
//   remboursement entier est cree tout seul : l'argent ne reste pas bloque.
// - Absent a H+15 sans etre entre dans la salle : « Absent » automatique, et
//   le pourcentage de la clinique. Pas tant qu'un paiement attend l'operateur :
//   la seance attend le passage suivant du job.
// - Seconde chance (2026-12-31) : payee et manquee une premiere fois, la
//   seance passe « Absent » sans remboursement tout de suite. Le patient a
//   7 jours pour donner 1 a 3 creneaux ; l'accueil fixe l'heure, sans nouveau
//   paiement. Sans reponse, ou manquee une seconde fois : le pourcentage.
// - Le medecin en retard : pas de regle ici. Celle du lot T4 tient (relance
//   jusqu'a la fin prevue + 10 min, puis « interrompue »).
//
// La regle de la clinique est figee sur la seance a l'acceptation, comme le
// prix : le patient la voit avant de payer, elle ne bouge plus ensuite.
//
// **L'argent en ligne arrive sur le compte Chap Chap Pay de la plateforme.**
// Un remboursement « a faire » va donc a l'administration de la plateforme,
// qui le fait a la main sur Chap Chap Pay et le marque fait. La clinique et le
// patient voient seulement son etat. Jamais plus que ce qui a ete paye.
// Jamais deux remboursements pour le meme argent : au plus un d'annulation
// ou d'absence par seance, au plus un par paiement (la base le tient).
//
// Un paiement confirme quand la seance ne peut plus avoir lieu (annulee,
// absente, facture annulee, ou salle fermee sans seance commencee) est rendu
// en entier : PAIEMENT_TARDIF. Le patient n'y est pour rien : c'est
// l'operateur qui a tarde. Le journal d'audit ne garde aucun texte medical.
import {
  DELAI_CHOIX_APRES_ANNULATION_JOURS, HORIZON_CRENEAUX_SECONDE_CHANCE_JOURS, MAX_CRENEAUX_SECONDE_CHANCE, MOMENTS_CRENEAU,
  MOTIFS_ANNULATION_SEANCE, fenetreSalle, limiteAnnulation, limiteChoixApresAnnulation, limiteSecondeChance,
  type CreneauSecondeChance, type MomentCreneau, type SecondeChanceDto,
  type ChoixApresAnnulation, type MotifAnnulationSeance, type RaisonRemboursementSeance,
  type RemboursementSeanceView, type SeanceTeleconsultationView, type StatutRemboursementSeance,
} from '@baobaoheath/shared-types';
import { Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { diffuserRendezVous } from '../realtime/rendez-vous.events';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, NotFoundError, ValidationError } from '../utils/app-error';
import { nomDuPraticien } from '../utils/praticien.util';
import { formaterQuand } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';
import { prochainNumero } from './numero.service';
import { CHAMPS_SEANCE, SELECTION_FACTURE_SEANCE, regleDeLaSeance, vueSeance } from './seance-teleconsultation';
import { courriel, structureDeLAccueil } from './teleconsultation-accueil.service';

/** Seul l'administrateur de la plateforme rembourse (comme le rapprochement). */
export const ROLES_REMBOURSEMENT: string[] = [Role.SUPER_ADMIN];

/** Une seance encore a venir, qu'on peut annuler. */
const STATUTS_ANNULABLES = ['PLANIFIE', 'PRESENT'] as const;

/** Les paiements qui comptent : confirmes, ou en attente de l'operateur. */
const STATUTS_PAIEMENT: ('CONFIRME' | 'EN_ATTENTE')[] = ['CONFIRME', 'EN_ATTENTE'];

const SELECTION = {
  ...CHAMPS_SEANCE, mode: true, idMedecin: true, idAnnuleePar: true,
  medecin: { select: { id: true, prenom: true, nom: true, role: true } },
  patient: { select: { id: true, utilisateur: { select: { id: true, prenom: true, nom: true, email: true, langue: true } } } },
  episode: {
    select: {
      idStructure: true,
      factureVisite: {
        select: {
          ...SELECTION_FACTURE_SEANCE,
          // Le paiement a rembourser : la reference et le numero qui a paye.
          encaissements: {
            where: { statut: { in: STATUTS_PAIEMENT }, annuleLe: null },
            select: { statut: true, referenceTransaction: true, numeroPayeur: true },
            orderBy: { creeLe: 'desc' },
          },
        },
      },
    },
  },
} as const;

type Seance = NonNullable<Awaited<ReturnType<typeof lire>>>;
type Client = Pick<typeof prisma, 'remboursementSeance' | 'factureVisite' | '$queryRaw'>;

function lire(idRendezVous: string) {
  return prisma.rendezVous.findUnique({ where: { id: idRendezVous }, select: SELECTION });
}

async function vue(idRendezVous: string): Promise<SeanceTeleconsultationView> {
  const s = (await lire(idRendezVous))!;
  return vueSeance({ ...s, medecin: s.medecin! }, s.episode?.factureVisite);
}

async function seanceDuPatient(idUtilisateur: string, idRendezVous: string): Promise<Seance> {
  const s = await lire(idRendezVous);
  if (!s || s.mode !== 'EN_LIGNE' || s.patient.utilisateur.id !== idUtilisateur || !s.medecin) {
    throw new NotFoundError('Seance en ligne introuvable');
  }
  return s;
}

function paiementEnAttente(s: Seance): boolean {
  return s.episode?.factureVisite?.encaissements.some((e) => e.statut === 'EN_ATTENTE') ?? false;
}

/** L'argent deja rendu en entier comme paiement tardif : il ne se rend pas deux fois. */
function dejaRenduTardif(s: { remboursements: { raison: string; montantGnf: number }[] }): number {
  return s.remboursements.filter((r) => r.raison === 'PAIEMENT_TARDIF').reduce((t, r) => t + r.montantGnf, 0);
}

function paye(s: Seance): number {
  const f = s.episode?.factureVisite;
  return f && f.statut !== 'ANNULEE' ? Math.max(0, f.payeGnf - dejaRenduTardif(s)) : 0;
}

/** Un remboursement d'annulation ou d'absence existe deja (au plus un par seance). */
function aUnRemboursementDeSeance(s: { remboursements: { raison: string }[] }): boolean {
  return s.remboursements.some((r) => r.raison !== 'PAIEMENT_TARDIF');
}

/** La part rendue, arrondie vers le bas : jamais plus que ce qui a ete paye. */
export function montantARendre(payeGnf: number, pourcentage: number): number {
  return Math.floor((Math.max(0, payeGnf) * Math.min(100, Math.max(0, pourcentage))) / 100);
}

/**
 * Le remboursement a faire, s'il y a quelque chose a rendre. Un seul par
 * seance : la base le refuse deux fois, et refuse plus que ce qui a ete paye.
 */
async function creerRemboursement(
  tx: Client,
  s: Seance,
  raison: RaisonRemboursementSeance,
  pourcentage: number,
): Promise<{ id: string; numero: string; montantGnf: number } | null> {
  const f = s.episode?.factureVisite;
  const payeGnf = paye(s);
  const montantGnf = montantARendre(payeGnf, pourcentage);
  if (!f || !s.episode || montantGnf <= 0) return null;
  const confirme = f.encaissements.find((e) => e.statut === 'CONFIRME');
  return tx.remboursementSeance.create({
    data: {
      numero: await prochainNumero('RS', tx),
      idRendezVous: s.id, idFacture: f.id, idStructure: s.episode.idStructure,
      payeGnf, pourcentage, montantGnf, raison,
      referencePaiement: confirme?.referenceTransaction ?? null,
      numeroPayeur: confirme?.numeroPayeur ?? null,
    },
    select: { id: true, numero: true, montantGnf: true },
  });
}

/** Une seance annulee ou manquee sans rien de paye ne laisse pas de dette. */
async function annulerFactureImpayee(tx: Client, s: Seance): Promise<void> {
  const f = s.episode?.factureVisite;
  if (!f || f.statut !== 'OUVERTE' || f.payeGnf > 0) return;
  await tx.factureVisite.updateMany({ where: { id: f.id, statut: 'OUVERTE', payeGnf: 0 }, data: { statut: 'ANNULEE' } });
}

async function prevenirAccueil(idStructure: string | undefined, titre: string, contenu: string, idRendezVous: string): Promise<void> {
  if (!idStructure) return;
  const accueil = await prisma.utilisateur.findMany({
    where: { idStructure, role: { in: [Role.AGENT_ACCUEIL, Role.ADMIN_STRUCTURE] }, estActif: true },
    select: { id: true },
    take: 10,
  });
  for (const a of accueil) {
    await notifierSansBloquer({
      idUtilisateur: a.id, type: 'RAPPEL_RENDEZ_VOUS', titre, contenu,
      lienAction: '/hopital/teleconsultations', metadonnees: { idRendezVous },
    });
  }
}

async function prevenirPatient(s: Seance, titre: string, contenu: string): Promise<void> {
  let texte = contenu;
  if (!s.patient.utilisateur.email) texte += ' Ajoutez une adresse e-mail dans votre profil pour recevoir aussi ces messages par e-mail.';
  await notifierSansBloquer({
    idUtilisateur: s.patient.utilisateur.id, type: 'RAPPEL_RENDEZ_VOUS', titre, contenu: texte,
    lienAction: '/patient/rendez-vous', metadonnees: { idRendezVous: s.id },
  });
}

function phraseRemboursement(r: { montantGnf: number } | null): string {
  return r
    ? ` Un remboursement de ${r.montantGnf} GNF va vous etre envoye ; son etat est dans votre espace.`
    : ' Aucun remboursement, selon la regle de la clinique montree avant le paiement.';
}

// ── Le patient ───────────────────────────────────────────────────────

/**
 * Le patient annule sa seance, jusqu'a l'heure prevue. Dans le delai : tout
 * est rendu ; apres : le pourcentage de la clinique, fige sur la seance.
 */
export async function annulerParPatient(
  idUtilisateur: string,
  idRendezVous: string,
  maintenant = new Date(),
): Promise<SeanceTeleconsultationView> {
  const s = await seanceDuPatient(idUtilisateur, idRendezVous);
  if (!(STATUTS_ANNULABLES as readonly string[]).includes(s.statut) || s.seanceDebutLe) {
    throw new ConflictError('Cette seance ne peut plus etre annulee');
  }
  if (maintenant.getTime() >= s.prevuLe.getTime()) {
    throw new ConflictError("L'heure de la seance est passee : elle ne s'annule plus");
  }
  if (paiementEnAttente(s)) throw new ConflictError('Un paiement attend sa confirmation : reessayez dans quelques minutes');

  const regle = regleDeLaSeance(s);
  const dansLeDelai = maintenant.getTime() <= limiteAnnulation(s.prevuLe, regle.delaiHeures).getTime();
  const pourcentage = dansLeDelai ? 100 : regle.remboursementTardifPourcent;

  const rembourse = await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: { in: [...STATUTS_ANNULABLES] }, seanceDebutLe: null },
      data: {
        statut: 'ANNULE', annuleeLe: maintenant, idAnnuleePar: idUtilisateur, origineAnnulation: 'PATIENT',
        dansLaSalle: false, autreHeureDemandeeLe: null,
      },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient de changer : rechargez');
    const r = await creerRemboursement(tx, s, dansLeDelai ? 'ANNULATION_PATIENT' : 'ANNULATION_TARDIVE', pourcentage);
    await annulerFactureImpayee(tx, s);
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_ANNULEE', ressource: 'rendez_vous', idRessource: idRendezVous, idUtilisateur,
        metadonnees: {
          origine: 'PATIENT', annuleeLe: maintenant.toISOString(), prevuLe: s.prevuLe.toISOString(),
          dansLeDelai, pourcentage, payeGnf: paye(s), remboursement: r ? { numero: r.numero, montantGnf: r.montantGnf } : null,
        },
      },
    });
    return r;
  });

  await prevenirPatient(s, 'Consultation en ligne annulee', `Votre consultation en ligne du ${formaterQuand(s.prevuLe)} est annulee.${paye(s) > 0 ? phraseRemboursement(rembourse) : ''}`);
  await courriel('ANNULEE', s.patient.utilisateur, {});
  if (s.medecin) {
    await notifierSansBloquer({
      idUtilisateur: s.medecin.id, type: 'RAPPEL_RENDEZ_VOUS', titre: 'Consultation en ligne annulee',
      contenu: `Le patient a annule la seance du ${formaterQuand(s.prevuLe)} : le creneau est libre.`,
      lienAction: '/medecin/agenda', metadonnees: { idRendezVous },
    });
  }
  await prevenirAccueil(s.episode?.idStructure, 'Consultation en ligne annulee par le patient',
    `${s.patient.utilisateur.prenom} ${s.patient.utilisateur.nom} a annule la seance du ${formaterQuand(s.prevuLe)}.`, idRendezVous);
  await diffuserRendezVous(idRendezVous);
  return vue(idRendezVous);
}

/**
 * Avant le delai, le patient demande une autre heure. Il ne la choisit pas :
 * l'accueil reprogramme, sans nouveau paiement.
 */
export async function demanderAutreHeure(
  idUtilisateur: string,
  idRendezVous: string,
  maintenant = new Date(),
): Promise<SeanceTeleconsultationView> {
  const s = await seanceDuPatient(idUtilisateur, idRendezVous);
  if (s.statut !== 'PLANIFIE') throw new ConflictError('Cette seance ne peut plus etre deplacee');
  if (s.autreHeureDemandeeLe) throw new ConflictError('Vous avez deja demande une autre heure : la clinique va vous la proposer');
  const limite = limiteAnnulation(s.prevuLe, regleDeLaSeance(s).delaiHeures);
  if (maintenant.getTime() > limite.getTime()) {
    throw new ConflictError('Le delai est passe : vous pouvez seulement annuler, selon la regle de la clinique');
  }
  await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: 'PLANIFIE', autreHeureDemandeeLe: null },
      data: { autreHeureDemandeeLe: maintenant },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient de changer : rechargez');
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_AUTRE_HEURE_DEMANDEE', ressource: 'rendez_vous', idRessource: idRendezVous, idUtilisateur,
        metadonnees: { demandeeLe: maintenant.toISOString(), prevuLe: s.prevuLe.toISOString() },
      },
    });
  });
  await prevenirAccueil(s.episode?.idStructure, 'Autre heure demandee',
    `${s.patient.utilisateur.prenom} ${s.patient.utilisateur.nom} demande une autre heure pour la seance du ${formaterQuand(s.prevuLe)}. Reprogrammez-la, sans nouveau paiement.`,
    idRendezVous);
  await diffuserRendezVous(idRendezVous);
  return vue(idRendezVous);
}

/**
 * Apres une annulation par la clinique, le patient qui avait paye choisit :
 * remboursement entier, ou nouvelle heure sans payer (l'accueil la fixe).
 */
export async function choisirApresAnnulation(
  idUtilisateur: string,
  idRendezVous: string,
  choix: ChoixApresAnnulation,
  maintenant = new Date(),
): Promise<SeanceTeleconsultationView> {
  if (choix !== 'REMBOURSEMENT' && choix !== 'REPROGRAMMATION') throw new ValidationError('Choix invalide');
  const s = await seanceDuPatient(idUtilisateur, idRendezVous);
  if (s.statut !== 'ANNULE' || s.origineAnnulation !== 'CLINIQUE') throw new ConflictError("Cette seance n'attend pas de choix");
  if (s.choixPatient) throw new ConflictError('Votre choix est deja enregistre');
  if (paye(s) <= 0) throw new ConflictError("Rien n'a ete paye pour cette seance");

  const rembourse = await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: null },
      data: { choixPatient: choix, choixLe: maintenant },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient de changer : rechargez');
    const r = choix === 'REMBOURSEMENT' ? await creerRemboursement(tx, s, 'ANNULATION_CLINIQUE', 100) : null;
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_CHOIX_PATIENT', ressource: 'rendez_vous', idRessource: idRendezVous, idUtilisateur,
        metadonnees: { choix, choixLe: maintenant.toISOString(), remboursement: r ? { numero: r.numero, montantGnf: r.montantGnf } : null },
      },
    });
    return r;
  });

  if (choix === 'REPROGRAMMATION') {
    await prevenirAccueil(s.episode?.idStructure, 'Consultation en ligne a reprogrammer',
      `${s.patient.utilisateur.prenom} ${s.patient.utilisateur.nom} choisit une nouvelle heure. Reprogrammez la seance, sans nouvelle facture.`,
      idRendezVous);
  } else {
    await prevenirPatient(s, 'Remboursement demande', `Votre choix est enregistre.${phraseRemboursement(rembourse)}`);
  }
  await diffuserRendezVous(idRendezVous);
  return vue(idRendezVous);
}

// ── La clinique ──────────────────────────────────────────────────────

/** L'accueil ou le responsable annule, avec un motif de la liste. */
export async function annulerParClinique(
  user: JwtPayload,
  idRendezVous: string,
  motif: MotifAnnulationSeance,
  maintenant = new Date(),
): Promise<SeanceTeleconsultationView> {
  const idStructure = await structureDeLAccueil(user);
  if (!MOTIFS_ANNULATION_SEANCE.includes(motif)) throw new ValidationError("Choisissez un motif dans la liste");
  const s = await lire(idRendezVous);
  if (!s || s.mode !== 'EN_LIGNE' || s.episode?.idStructure !== idStructure || !s.medecin) {
    throw new NotFoundError('Seance en ligne introuvable dans votre etablissement');
  }
  if (!(STATUTS_ANNULABLES as readonly string[]).includes(s.statut) || s.seanceDebutLe) {
    throw new ConflictError('Cette seance ne peut plus etre annulee : si elle a commence, le medecin peut l interrompre');
  }
  if (paiementEnAttente(s)) throw new ConflictError('Un paiement attend sa confirmation : reessayez dans quelques minutes');
  const payee = paye(s) > 0;

  await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: { in: [...STATUTS_ANNULABLES] }, seanceDebutLe: null },
      data: {
        statut: 'ANNULE', annuleeLe: maintenant, idAnnuleePar: user.userId, origineAnnulation: 'CLINIQUE',
        motifAnnulation: motif, dansLaSalle: false, autreHeureDemandeeLe: null,
      },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient de changer : rechargez la liste');
    await annulerFactureImpayee(tx, s);
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_ANNULEE', ressource: 'rendez_vous', idRessource: idRendezVous, idUtilisateur: user.userId,
        metadonnees: { origine: 'CLINIQUE', motif, annuleeLe: maintenant.toISOString(), prevuLe: s.prevuLe.toISOString(), payee },
      },
    });
  });

  await prevenirPatient(s, 'La clinique a annule votre consultation en ligne', payee
    ? `La clinique a du annuler votre consultation en ligne du ${formaterQuand(s.prevuLe)}. Choisissez dans votre espace : remboursement entier, ou nouvelle heure sans payer. Sans choix sous ${DELAI_CHOIX_APRES_ANNULATION_JOURS} jours, le remboursement entier sera fait automatiquement.`
    : `La clinique a du annuler votre consultation en ligne du ${formaterQuand(s.prevuLe)}. Vous n'avez rien a payer.`);
  await courriel('ANNULEE_CLINIQUE', s.patient.utilisateur, {});
  await notifierSansBloquer({
    idUtilisateur: s.medecin.id, type: 'RAPPEL_RENDEZ_VOUS', titre: 'Consultation en ligne annulee',
    contenu: `La seance du ${formaterQuand(s.prevuLe)} est annulee par la clinique.`,
    lienAction: '/medecin/agenda', metadonnees: { idRendezVous },
  });
  await diffuserRendezVous(idRendezVous);
  return vue(idRendezVous);
}

// ── Les absents ──────────────────────────────────────────────────────

/**
 * A H+15, une seance ou le patient n'est jamais entre dans la salle passe
 * « Absent ». Le pourcentage de la clinique s'applique ; une seance non
 * payee ne laisse pas de dette. Le patient et l'accueil sont prevenus.
 */
export async function marquerAbsents(maintenant = new Date()): Promise<number> {
  const candidates = await prisma.rendezVous.findMany({
    where: {
      mode: 'EN_LIGNE', statut: 'PLANIFIE', entreSalleLe: null,
      prevuLe: { lt: new Date(maintenant.getTime() - 15 * 60_000) },
      // Un paiement attend l'operateur : le patient n'a pas pu entrer. On
      // attend sa reponse (passage suivant du job), sans bloquer les autres.
      NOT: { episode: { factureVisite: { encaissements: { some: { statut: 'EN_ATTENTE' } } } } },
    },
    select: { id: true },
    orderBy: { prevuLe: 'asc' },
    take: 200,
  });
  let n = 0;
  for (const c of candidates) {
    try {
      if (await marquerAbsent(c.id, maintenant)) n++;
    } catch (e) {
      logger.error('[TELECONSULTATION] absence automatique', { idRendezVous: c.id, erreur: (e as Error).message });
    }
  }
  return n;
}

async function marquerAbsent(idRendezVous: string, maintenant: Date): Promise<boolean> {
  const s = await lire(idRendezVous);
  if (!s || s.statut !== 'PLANIFIE' || s.entreSalleLe) return false;
  if (maintenant.getTime() <= fenetreSalle(s.prevuLe).ferme.getTime()) return false;
  if (paiementEnAttente(s)) return false;
  const pourcentage = regleDeLaSeance(s).remboursementTardifPourcent;
  // Seconde chance : payee, et jamais offerte pour cette seance.
  const secondeChanceJusquA = paye(s) > 0 && !s.secondeChanceJusquA ? limiteSecondeChance(maintenant) : null;

  const resultat = await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: 'PLANIFIE', entreSalleLe: null },
      data: { statut: 'ABSENT', absentLe: maintenant, dansLaSalle: false, ...(secondeChanceJusquA ? { secondeChanceJusquA } : {}) },
    });
    if (prise.count === 0) return null;
    // Avec une seconde chance, le remboursement attend sa fin : jamais
    // rembourse ET consulte.
    const r = secondeChanceJusquA ? null : await creerRemboursement(tx, s, 'ABSENCE', pourcentage);
    await annulerFactureImpayee(tx, s);
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_ABSENT', ressource: 'rendez_vous', idRessource: idRendezVous,
        idUtilisateur: s.idMedecin ?? s.patient.utilisateur.id,
        metadonnees: {
          automatique: true, absentLe: maintenant.toISOString(), prevuLe: s.prevuLe.toISOString(),
          pourcentage, payeGnf: paye(s), remboursement: r ? { numero: r.numero, montantGnf: r.montantGnf } : null,
          secondeChanceJusquA: secondeChanceJusquA?.toISOString() ?? null,
        },
      },
    });
    return { r };
  });
  if (!resultat) return false;

  const nom = `${s.patient.utilisateur.prenom} ${s.patient.utilisateur.nom}`;
  const avecQui = s.medecin ? ` avec ${nomDuPraticien(s.medecin)}` : '';
  if (secondeChanceJusquA) {
    await prevenirPatient(s, 'Consultation en ligne manquee : seconde chance',
      `Vous n'etes pas entre dans la salle d'attente a temps pour la seance du ${formaterQuand(s.prevuLe)}. Vous pouvez la refaire une fois, sans payer : donnez vos disponibilites avant le ${formaterQuand(secondeChanceJusquA)}.`);
    await courriel('SECONDE_CHANCE', s.patient.utilisateur, {});
    await prevenirAccueil(s.episode?.idStructure, 'Patient absent : seconde chance',
      `${nom} n'est pas entre dans la salle pour la seance du ${formaterQuand(s.prevuLe)}${avecQui}. La seance etait payee : il a une seconde chance, ses disponibilites arriveront ici.`,
      idRendezVous);
  } else {
    await prevenirPatient(s, 'Consultation en ligne manquee',
      `Vous n'etes pas entre dans la salle d'attente a temps pour la seance du ${formaterQuand(s.prevuLe)} : elle est notee « absent ».${paye(s) > 0 ? phraseRemboursement(resultat.r) : ''}`);
    await courriel('ABSENT', s.patient.utilisateur, {});
    await prevenirAccueil(s.episode?.idStructure, 'Patient absent',
      `${nom} n'est pas entre dans la salle pour la seance du ${formaterQuand(s.prevuLe)}${avecQui}.`,
      idRendezVous);
  }
  await diffuserRendezVous(idRendezVous);
  return true;
}

// ── La seconde chance ────────────────────────────────────────────────

const LIBELLES_MOMENT: Record<MomentCreneau, string> = { MATIN: 'matin', APRES_MIDI: 'apres-midi', SOIR: 'soir' };

/** « mardi 23 decembre, matin » : pour la notification de l'accueil. */
function libelleCreneau(c: CreneauSecondeChance): string {
  const jour = new Date(`${c.date}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `${jour}, ${LIBELLES_MOMENT[c.moment]}`;
}

/** Le jour AAAA-MM-JJ d'une date (heure de Conakry = UTC). */
function jourDe(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * 1 a 3 creneaux distincts, des jours qui existent, du jour meme aux 30
 * jours suivants. Rendus dans l'ordre des jours.
 */
function creneauxValides(creneaux: CreneauSecondeChance[] | undefined, maintenant: Date): CreneauSecondeChance[] {
  if (!Array.isArray(creneaux) || creneaux.length < 1 || creneaux.length > MAX_CRENEAUX_SECONDE_CHANCE) {
    throw new ValidationError(`Donnez de 1 a ${MAX_CRENEAUX_SECONDE_CHANCE} disponibilites`);
  }
  const premier = jourDe(maintenant);
  const dernier = jourDe(new Date(maintenant.getTime() + HORIZON_CRENEAUX_SECONDE_CHANCE_JOURS * 86_400_000));
  const vus = new Set<string>();
  for (const c of creneaux) {
    const d = new Date(`${c.date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || Number.isNaN(d.getTime()) || jourDe(d) !== c.date) {
      throw new ValidationError('Une des dates est invalide');
    }
    if (!MOMENTS_CRENEAU.includes(c.moment)) throw new ValidationError('Choisissez matin, apres-midi ou soir');
    if (c.date < premier || c.date > dernier) {
      throw new ValidationError(`Choisissez des jours entre aujourd'hui et les ${HORIZON_CRENEAUX_SECONDE_CHANCE_JOURS} prochains jours`);
    }
    const cle = `${c.date}|${c.moment}`;
    if (vus.has(cle)) throw new ValidationError('Deux disponibilites sont identiques');
    vus.add(cle);
  }
  return creneaux
    .map((c) => ({ date: c.date, moment: c.moment }))
    .sort((a, b) => (a.date === b.date ? MOMENTS_CRENEAU.indexOf(a.moment) - MOMENTS_CRENEAU.indexOf(b.moment) : a.date < b.date ? -1 : 1));
}

/**
 * Le patient absent donne ses disponibilites, une seule fois, avant la
 * limite. L'accueil fixe l'heure, sans nouveau paiement.
 */
export async function demanderSecondeChance(
  idUtilisateur: string,
  idRendezVous: string,
  dto: SecondeChanceDto,
  maintenant = new Date(),
): Promise<SeanceTeleconsultationView> {
  const s = await seanceDuPatient(idUtilisateur, idRendezVous);
  if (s.statut !== 'ABSENT' || !s.secondeChanceJusquA) throw new ConflictError("Cette seance n'a pas de seconde chance");
  if (s.secondeChanceDemandeeLe) throw new ConflictError('Vos disponibilites sont deja envoyees : la clinique va vous proposer une heure');
  if (s.secondeChanceExpireeLe || maintenant.getTime() > s.secondeChanceJusquA.getTime()) {
    throw new ConflictError('Le delai pour donner vos disponibilites est passe');
  }
  const creneaux = creneauxValides(dto.creneaux, maintenant);
  // Un objet simple, pour la colonne JSON et le journal.
  const enJson = creneaux.map((c) => ({ date: c.date, moment: c.moment }));

  await prisma.$transaction(async (tx) => {
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: 'ABSENT', secondeChanceDemandeeLe: null, secondeChanceExpireeLe: null, secondeChanceJusquA: { gte: maintenant } },
      data: { secondeChanceDemandeeLe: maintenant, creneauxSecondeChance: enJson, secondeChanceVueLe: s.secondeChanceVueLe ?? maintenant },
    });
    if (prise.count === 0) throw new ConflictError('La seance vient de changer : rechargez');
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_SECONDE_CHANCE_DEMANDEE', ressource: 'rendez_vous', idRessource: idRendezVous, idUtilisateur,
        metadonnees: { demandeeLe: maintenant.toISOString(), prevuLe: s.prevuLe.toISOString(), creneaux: enJson },
      },
    });
  });
  await prevenirAccueil(s.episode?.idStructure, 'Seconde chance : disponibilites recues',
    `${s.patient.utilisateur.prenom} ${s.patient.utilisateur.nom}, absent a la seance du ${formaterQuand(s.prevuLe)}, est disponible : ${creneaux.map(libelleCreneau).join(' ; ')}. Reprogrammez la seance, sans nouveau paiement.`,
    idRendezVous);
  await diffuserRendezVous(idRendezVous);
  return vue(idRendezVous);
}

/** La fenetre de l'espace patient s'ouvre une seule fois : elle est notee vue. */
export async function marquerSecondeChanceVue(
  idUtilisateur: string,
  idRendezVous: string,
  maintenant = new Date(),
): Promise<SeanceTeleconsultationView> {
  const s = await seanceDuPatient(idUtilisateur, idRendezVous);
  if (s.secondeChanceJusquA && !s.secondeChanceVueLe) {
    await prisma.rendezVous.updateMany({
      where: { id: idRendezVous, secondeChanceJusquA: { not: null }, secondeChanceVueLe: null },
      data: { secondeChanceVueLe: maintenant },
    });
  }
  return vue(idRendezVous);
}

/**
 * Pas de disponibilites avant la limite : la seconde chance expire et la
 * regle d'absence de la clinique s'applique (son pourcentage, fige).
 */
export async function expirerSecondesChances(maintenant = new Date()): Promise<number> {
  const candidates = await prisma.rendezVous.findMany({
    where: {
      mode: 'EN_LIGNE', statut: 'ABSENT', secondeChanceJusquA: { lt: maintenant },
      secondeChanceDemandeeLe: null, secondeChanceExpireeLe: null,
    },
    select: { id: true },
    orderBy: { secondeChanceJusquA: 'asc' },
    take: 200,
  });
  let n = 0;
  for (const c of candidates) {
    try {
      if (await expirerUneSecondeChance(c.id, maintenant)) n++;
    } catch (e) {
      logger.error('[TELECONSULTATION] seconde chance expiree', { idRendezVous: c.id, erreur: (e as Error).message });
    }
  }
  return n;
}

async function expirerUneSecondeChance(idRendezVous: string, maintenant: Date): Promise<boolean> {
  const s = await lire(idRendezVous);
  if (!s || s.statut !== 'ABSENT' || !s.secondeChanceJusquA || s.secondeChanceDemandeeLe || s.secondeChanceExpireeLe) return false;
  if (maintenant.getTime() <= s.secondeChanceJusquA.getTime()) return false;
  const pourcentage = regleDeLaSeance(s).remboursementTardifPourcent;

  const resultat = await prisma.$transaction(async (tx) => {
    // Le meme verrou que l'envoi des creneaux : un seul gagnant.
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: 'ABSENT', secondeChanceDemandeeLe: null, secondeChanceExpireeLe: null },
      data: { secondeChanceExpireeLe: maintenant },
    });
    if (prise.count === 0) return null;
    const r = aUnRemboursementDeSeance(s) ? null : await creerRemboursement(tx, s, 'ABSENCE', pourcentage);
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_SECONDE_CHANCE_EXPIREE', ressource: 'rendez_vous', idRessource: idRendezVous,
        idUtilisateur: s.idMedecin ?? s.patient.utilisateur.id,
        metadonnees: {
          automatique: true, expireeLe: maintenant.toISOString(), jusquA: s.secondeChanceJusquA!.toISOString(),
          pourcentage, payeGnf: paye(s), remboursement: r ? { numero: r.numero, montantGnf: r.montantGnf } : null,
        },
      },
    });
    return { r };
  });
  if (!resultat) return false;

  await prevenirPatient(s, 'Seconde chance terminee',
    `Vous n'avez pas donne vos disponibilites a temps pour refaire la seance du ${formaterQuand(s.prevuLe)}.${phraseRemboursement(resultat.r)}`);
  await diffuserRendezVous(idRendezVous);
  return true;
}

// ── Sans choix du patient ────────────────────────────────────────────

/**
 * La clinique a annule une seance payee et le patient n'a pas choisi en
 * 7 jours : le remboursement entier est cree tout seul, pour que l'argent ne
 * reste pas bloque sur le compte de la plateforme. Le patient est prevenu
 * (espace + e-mail), le journal le note `automatique: true`.
 */
export async function rembourserSansChoix(maintenant = new Date()): Promise<number> {
  const avant = new Date(maintenant.getTime() - DELAI_CHOIX_APRES_ANNULATION_JOURS * 86_400_000);
  const candidates = await prisma.rendezVous.findMany({
    where: {
      mode: 'EN_LIGNE', statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: null,
      annuleeLe: { lte: avant }, remboursements: { none: { raison: { not: 'PAIEMENT_TARDIF' } } },
      episode: { factureVisite: { statut: { not: 'ANNULEE' }, payeGnf: { gt: 0 } } },
    },
    select: { id: true },
    orderBy: { annuleeLe: 'asc' },
    take: 200,
  });
  let n = 0;
  for (const c of candidates) {
    try {
      if (await rembourserUneSeanceSansChoix(c.id, maintenant)) n++;
    } catch (e) {
      logger.error('[TELECONSULTATION] remboursement sans choix', { idRendezVous: c.id, erreur: (e as Error).message });
    }
  }
  return n;
}

async function rembourserUneSeanceSansChoix(idRendezVous: string, maintenant: Date): Promise<boolean> {
  const s = await lire(idRendezVous);
  if (!s || s.statut !== 'ANNULE' || s.origineAnnulation !== 'CLINIQUE' || s.choixPatient || !s.annuleeLe) return false;
  if (maintenant.getTime() < limiteChoixApresAnnulation(s.annuleeLe).getTime()) return false;
  if (paye(s) <= 0 || aUnRemboursementDeSeance(s)) return false;

  const r = await prisma.$transaction(async (tx) => {
    // Le meme verrou que le choix du patient : un seul gagnant.
    const prise = await tx.rendezVous.updateMany({
      where: { id: idRendezVous, statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: null },
      data: { choixPatient: 'REMBOURSEMENT', choixLe: maintenant },
    });
    if (prise.count === 0) return null;
    const cree = await creerRemboursement(tx, s, 'ANNULATION_CLINIQUE', 100);
    await tx.journalAudit.create({
      data: {
        action: 'TELECONSULTATION_CHOIX_PATIENT', ressource: 'rendez_vous', idRessource: idRendezVous,
        idUtilisateur: s.idAnnuleePar ?? s.patient.utilisateur.id,
        metadonnees: {
          automatique: true, choix: 'REMBOURSEMENT', choixLe: maintenant.toISOString(), annuleeLe: s.annuleeLe!.toISOString(),
          delaiJours: DELAI_CHOIX_APRES_ANNULATION_JOURS,
          remboursement: cree ? { numero: cree.numero, montantGnf: cree.montantGnf } : null,
        },
      },
    });
    return { cree };
  });
  if (!r) return false;

  await prevenirPatient(s, 'Remboursement demande',
    `Sans choix de votre part sous ${DELAI_CHOIX_APRES_ANNULATION_JOURS} jours apres l'annulation par la clinique, le remboursement entier a ete demande.${phraseRemboursement(r.cree)}`);
  await courriel('REMBOURSEMENT_AUTOMATIQUE', s.patient.utilisateur, {});
  await diffuserRendezVous(idRendezVous);
  return true;
}

// ── Le paiement confirme trop tard ───────────────────────────────────

export interface PaiementTardif {
  idRendezVous: string;
  numero: string;
  montantGnf: number;
  /** La seance planifiee, salle fermee, vient de passer « Absent » (sans le pourcentage de la clinique). */
  devenuAbsent: boolean;
}

/**
 * Appele dans la transaction qui confirme un paiement de visite, apres la
 * hausse de `payeGnf` (caisse-clinique `appliquerStatutEncaissement`, que
 * rejoignent le webhook Chap Chap Pay, la verification du patient et celle
 * de la caisse ; aussi pour un paiement « echoue » confirme plus tard).
 *
 * Si la seance en ligne ne peut plus avoir lieu, ce paiement est rendu en
 * entier (PAIEMENT_TARDIF) :
 *   - seance ANNULE ou ABSENT, ou facture deja ANNULEE ;
 *   - seance encore PLANIFIE, salle fermee (H+15 passe), pas commencee : le
 *     patient n'a pas pu entrer, faute de confirmation. Elle passe « Absent »
 *     SANS le pourcentage de la clinique : l'argent paye avant ce paiement
 *     est rendu en entier lui aussi, et le job d'absence ne la voit plus.
 * Jamais plus que ce paiement ; un seul remboursement par paiement (la base
 * le refuse deux fois).
 */
export async function traiterPaiementTardif(
  tx: Pick<typeof prisma, 'encaissementVisite' | 'rendezVous' | 'remboursementSeance' | 'journalAudit' | '$queryRaw'>,
  idEncaissement: string,
  maintenant = new Date(),
): Promise<PaiementTardif | null> {
  const e = await tx.encaissementVisite.findUnique({
    where: { id: idEncaissement },
    select: {
      id: true, montantGnf: true, referenceTransaction: true, numeroPayeur: true, idFacture: true, idStructure: true,
      facture: { select: { statut: true, payeGnf: true, idEpisode: true } },
    },
  });
  if (!e || e.montantGnf <= 0) return null;
  const rdv = await tx.rendezVous.findFirst({
    where: { mode: 'EN_LIGNE', idEpisode: e.facture.idEpisode },
    select: {
      id: true, statut: true, prevuLe: true, seanceDebutLe: true,
      patient: { select: { utilisateur: { select: { id: true } } } },
      remboursements: { select: { raison: true, montantGnf: true } },
    },
  });
  if (!rdv) return null;

  const close = rdv.statut === 'ANNULE' || rdv.statut === 'ABSENT' || e.facture.statut === 'ANNULEE';
  const salleFermee = rdv.statut === 'PLANIFIE' && !rdv.seanceDebutLe
    && maintenant.getTime() > fenetreSalle(rdv.prevuLe).ferme.getTime();
  if (!close && !salleFermee) return null;

  let devenuAbsent = false;
  let renduAvant: { numero: string; montantGnf: number } | null = null;
  if (!close) {
    const prise = await tx.rendezVous.updateMany({
      where: { id: rdv.id, statut: 'PLANIFIE', seanceDebutLe: null },
      data: { statut: 'ABSENT', absentLe: maintenant, dansLaSalle: false },
    });
    // Le job d'absence a pu passer juste avant : il a traite l'argent d'avant.
    devenuAbsent = prise.count === 1;
    const avant = e.facture.payeGnf - e.montantGnf - dejaRenduTardif(rdv);
    if (devenuAbsent && avant > 0 && !aUnRemboursementDeSeance(rdv)) {
      const autre = await tx.encaissementVisite.findFirst({
        where: { idFacture: e.idFacture, statut: 'CONFIRME', annuleLe: null, id: { not: e.id } },
        select: { referenceTransaction: true, numeroPayeur: true },
        orderBy: { creeLe: 'desc' },
      });
      renduAvant = await tx.remboursementSeance.create({
        data: {
          numero: await prochainNumero('RS', tx),
          idRendezVous: rdv.id, idFacture: e.idFacture, idStructure: e.idStructure,
          payeGnf: avant, pourcentage: 100, montantGnf: avant, raison: 'ABSENCE',
          referencePaiement: autre?.referenceTransaction ?? null, numeroPayeur: autre?.numeroPayeur ?? null,
        },
        select: { numero: true, montantGnf: true },
      });
    }
  }

  const r = await tx.remboursementSeance.create({
    data: {
      numero: await prochainNumero('RS', tx),
      idRendezVous: rdv.id, idEncaissement: e.id, idFacture: e.idFacture, idStructure: e.idStructure,
      payeGnf: e.montantGnf, pourcentage: 100, montantGnf: e.montantGnf, raison: 'PAIEMENT_TARDIF',
      referencePaiement: e.referenceTransaction, numeroPayeur: e.numeroPayeur,
    },
    select: { numero: true, montantGnf: true },
  });
  await tx.journalAudit.create({
    data: {
      action: 'TELECONSULTATION_PAIEMENT_TARDIF', ressource: 'rendez_vous', idRessource: rdv.id,
      idUtilisateur: rdv.patient.utilisateur.id,
      metadonnees: {
        automatique: true, idEncaissement: e.id, statutSeance: devenuAbsent ? 'ABSENT' : rdv.statut,
        factureAnnulee: e.facture.statut === 'ANNULEE', devenuAbsent, sansPourcentageClinique: devenuAbsent,
        remboursement: { numero: r.numero, montantGnf: r.montantGnf },
        remboursementAvant: renduAvant, confirmeLe: maintenant.toISOString(),
      },
    },
  });
  return { idRendezVous: rdv.id, numero: r.numero, montantGnf: r.montantGnf + (renduAvant?.montantGnf ?? 0), devenuAbsent };
}

/** Apres la transaction : le patient est prevenu (espace + e-mail), l'accueil si la seance devient absente. */
export async function prevenirPaiementTardif(p: PaiementTardif): Promise<void> {
  const s = await lire(p.idRendezVous);
  if (!s) return;
  await prevenirPatient(s, 'Paiement arrive trop tard',
    `Votre paiement est arrive alors que la consultation en ligne du ${formaterQuand(s.prevuLe)} ne pouvait plus avoir lieu. Il vous sera rendu en entier : ${p.montantGnf} GNF ; son etat est dans votre espace.`);
  await courriel('PAIEMENT_TARDIF', s.patient.utilisateur, {});
  if (p.devenuAbsent) {
    await prevenirAccueil(s.episode?.idStructure, 'Paiement arrive apres la seance',
      `Le paiement de ${s.patient.utilisateur.prenom} ${s.patient.utilisateur.nom} est arrive apres la fermeture de la salle (seance du ${formaterQuand(s.prevuLe)}) : seance notee absente, paiement rendu en entier par la plateforme.`,
      p.idRendezVous);
  }
  await diffuserRendezVous(p.idRendezVous);
}

// ── L'administration de la plateforme ────────────────────────────────

const SELECTION_REMBOURSEMENT = {
  id: true, numero: true, creeLe: true, payeGnf: true, pourcentage: true, montantGnf: true, raison: true, statut: true,
  referencePaiement: true, numeroPayeur: true, rembourseLe: true, referenceRemboursement: true, idRendezVous: true,
  facture: {
    select: {
      structure: { select: { id: true, nom: true } },
      patient: { select: { utilisateur: { select: { id: true, prenom: true, nom: true, telephone: true, email: true, langue: true } } } },
    },
  },
} as const;

type RemboursementRow = NonNullable<Awaited<ReturnType<typeof lireRemboursement>>>;

function lireRemboursement(id: string) {
  return prisma.remboursementSeance.findUnique({ where: { id }, select: SELECTION_REMBOURSEMENT });
}

function versVueRemboursement(r: RemboursementRow): RemboursementSeanceView {
  const u = r.facture.patient.utilisateur;
  return {
    id: r.id, numero: r.numero, creeLe: r.creeLe.toISOString(), payeGnf: r.payeGnf, pourcentage: r.pourcentage,
    montantGnf: r.montantGnf, raison: r.raison, statut: r.statut as StatutRemboursementSeance,
    referencePaiement: r.referencePaiement, numeroPayeur: r.numeroPayeur,
    rembourseLe: r.rembourseLe?.toISOString() ?? null, referenceRemboursement: r.referenceRemboursement,
    patient: { prenom: u.prenom, nom: u.nom, telephone: u.telephone ?? null },
    structure: r.facture.structure,
  };
}

/** Les remboursements a faire (les plus anciens d'abord), ou deja faits. */
export async function listerRemboursements(statut: StatutRemboursementSeance = 'A_FAIRE'): Promise<RemboursementSeanceView[]> {
  const rows = await prisma.remboursementSeance.findMany({
    where: { statut },
    select: SELECTION_REMBOURSEMENT,
    orderBy: { creeLe: statut === 'A_FAIRE' ? 'asc' : 'desc' },
    take: 200,
  });
  return rows.map(versVueRemboursement);
}

/**
 * Le remboursement est fait sur Chap Chap Pay : l'administration le marque,
 * avec la reference de l'operation. Un seul gagnant.
 */
export async function marquerRembourse(
  user: JwtPayload,
  idRemboursement: string,
  referenceRemboursement: string,
  maintenant = new Date(),
): Promise<RemboursementSeanceView> {
  if (!ROLES_REMBOURSEMENT.includes(user.role)) throw new NotFoundError('Remboursement introuvable');
  const reference = referenceRemboursement.trim();
  if (reference.length < 3 || reference.length > 100) throw new ValidationError("Indiquez la reference du remboursement sur Chap Chap Pay");
  const r = await lireRemboursement(idRemboursement);
  if (!r) throw new NotFoundError('Remboursement introuvable');

  await prisma.$transaction(async (tx) => {
    const prise = await tx.remboursementSeance.updateMany({
      where: { id: idRemboursement, statut: 'A_FAIRE' },
      data: { statut: 'REMBOURSE', rembourseLe: maintenant, idRemboursePar: user.userId, referenceRemboursement: reference },
    });
    if (prise.count === 0) throw new ConflictError('Ce remboursement est deja marque fait');
    await tx.journalAudit.create({
      data: {
        action: 'REMBOURSEMENT_SEANCE_FAIT', ressource: 'remboursements_seance', idRessource: idRemboursement, idUtilisateur: user.userId,
        metadonnees: { numero: r.numero, montantGnf: r.montantGnf, referenceRemboursement: reference, rembourseLe: maintenant.toISOString() },
      },
    });
  });

  const u = r.facture.patient.utilisateur;
  let contenu = `Le remboursement de ${r.montantGnf} GNF pour votre consultation en ligne a ete envoye au numero qui a paye.`;
  if (!u.email) contenu += ' Ajoutez une adresse e-mail dans votre profil pour recevoir aussi ces messages par e-mail.';
  await notifierSansBloquer({
    idUtilisateur: u.id, type: 'RAPPEL_RENDEZ_VOUS', titre: 'Remboursement fait', contenu,
    lienAction: '/patient/rendez-vous', metadonnees: { idRendezVous: r.idRendezVous },
  });
  await courriel('REMBOURSEE', u, {});
  await diffuserRendezVous(r.idRendezVous);
  return versVueRemboursement((await lireRemboursement(idRemboursement))!);
}
