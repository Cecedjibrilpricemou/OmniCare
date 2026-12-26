// src/services/hopital.service.ts
// P1 — Hopital (EF-03) : recherche patient avant admission, episode de soins,
// orientation vers un medecin, demande d'analyse structuree (referentiel
// LOINC) transmise au laboratoire, tableau de bord de l'etablissement.
//
// Perimetre : l'agent d'accueil, le medecin et l'admin de structure agissent
// pour LEUR structure (idStructure de leur compte). Un episode donne a la
// structure l'acces au dossier du patient (access-control.service).
import { Prisma, Role, StatutEpisode, Urgence } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { TYPES_RECEVEURS } from './plateau-technique.service';
import { langueDe } from './message-sortant.service';
import { JwtPayload } from '../types/auth.types';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { prochainNumero } from './numero.service';
import { randomBytes } from 'node:crypto';
import { logger } from '../config/logger';
import { hashPassword } from '../utils/password.utils';
import { initialiserConsentementsParDefaut } from './privacy.service';
import { notifierSansBloquer } from './notification.service';
import { envoyerCourrielLaboratoire, envoyerIdentifiantsPatient } from './email.service';
import { identiteDocument, structureDeDemandeAnalyse } from './document-emetteur.service';
import { normaliserSpecialite } from '../utils/specialite.util';
import { servicesOuverts } from './services-hospitaliers.service';
import { annulerLignesDeDemande, facturerConsultation, facturerExamensInternes } from './facture-visite.service';
import { diffuserRendezVous } from '../realtime/rendez-vous.events';
import type {
  DispensePaiementDto,
  OuvrirConsultationEpisodeDto,
  PresenceDuJourView,
  CreateDemandeAnalyseDto,
  CreateDemandesRepartiesDto,
  AnnulerOrientationDto,
  ChangerMedecinDto,
  CreateEpisodeDto,
  DroitsOrientationView,
  DemandeAnalyseView,
  EpisodePatientView,
  EpisodeSoinsResumeView,
  EpisodeSoinsView,
  ExamenView,
  OrientationDto,
  PatientRechercheView,
  StructureRefView,
  TableauDeBordHopitalView,
  UpdateEpisodeDto,
} from '@baobaoheath/shared-types';
import { ROLES_PRATICIENS, nomDuPraticien } from '../utils/praticien.util';
import { filsDesVisites } from './fil-parcours.service';
import { notifierArriveeDemande } from './arrivee-labo.service';
import { lireReglesDeLaStructure } from './tarifs-clinique.service';
import { resteAPayer } from './part-assureur';

// ── Selections partagees ─────────────────────────────────────────────
// Partagees avec laboratoire.service (P2) : une seule forme de demande.
export const PERSONNE_SELECT = { id: true, prenom: true, nom: true, role: true } as const;
export const STRUCTURE_SELECT = { id: true, nom: true, type: true, prefecture: true } as const;
export const EXAMEN_SELECT = {
  id: true, codeLoinc: true, libelle: true, categorie: true, specimen: true,
  unite: true, aJeun: true, consignes: true, prixGnf: true,
  refMin: true, refMax: true, refTexte: true, critiqueMin: true, critiqueMax: true,
} as const;

export const DEMANDE_INCLUDE = {
  // idStructure : le laboratoire autonome sait si la demande vient d'ailleurs (2026-12-16).
  episode: { select: { numero: true, idStructure: true } },
  patient: { select: { id: true, utilisateur: { select: { prenom: true, nom: true, telephone: true } } } },
  prescripteur: { select: PERSONNE_SELECT },
  // A1 (suite, 2026-12-25) : la personne du laboratoire qui a saisi l'ordonnance papier.
  saisiPar: { select: PERSONNE_SELECT },
  laboratoire: { select: STRUCTURE_SELECT },
  valideur: { select: PERSONNE_SELECT },
  liberePar: { select: PERSONNE_SELECT },
  echantillons: { include: { preleveur: { select: PERSONNE_SELECT } }, orderBy: { preleveLe: 'asc' } },
  lignes: {
    include: { examen: { select: EXAMEN_SELECT }, resultat: { include: { saisiPar: { select: PERSONNE_SELECT }, echantillon: { select: { code: true } } } } },
    orderBy: { examen: { libelle: 'asc' } },
  },
  _count: { select: { alertesCritiques: { where: { accuseeLe: null } } } },
  redirections: {
    include: {
      laboratoireDepart: { select: { id: true, nom: true } },
      laboratoireArrivee: { select: { id: true, nom: true } },
      auteur: { select: PERSONNE_SELECT },
    },
    orderBy: { creeLe: 'asc' },
  },
  // Lot O1 (2026-12-05) : le laborantin a qui la demande est confiee, et le chemin.
  laborantin: { select: PERSONNE_SELECT },
  attributions: {
    include: {
      laborantin: { select: PERSONNE_SELECT },
      precedent: { select: PERSONNE_SELECT },
      auteur: { select: PERSONNE_SELECT },
    },
    orderBy: { creeLe: 'asc' },
  },
} satisfies Prisma.DemandeAnalyseInclude;

const RDV_SELECT = {
  id: true, statut: true, motif: true, prevuLe: true,
  medecin: { select: PERSONNE_SELECT },
} satisfies Prisma.RendezVousSelect;

const EPISODE_INCLUDE = {
  patient: { select: { id: true, sexe: true, dateNaissance: true, utilisateur: { select: { prenom: true, nom: true, telephone: true } } } },
  structure: { select: STRUCTURE_SELECT },
  ouvertPar: { select: PERSONNE_SELECT },
  responsable: { select: PERSONNE_SELECT },
  demandesAnalyse: { include: DEMANDE_INCLUDE, orderBy: { creeLe: 'desc' } },
  rendezVous: { select: RDV_SELECT, orderBy: { prevuLe: 'asc' } },
  _count: { select: { consultations: true, demandesAnalyse: true } },
  // Lot O2 (2026-12-05) : le chemin du medecin responsable, et de quoi savoir
  // si la consultation a commence ou si le medecin a termine.
  orientations: {
    include: { medecin: { select: PERSONNE_SELECT }, precedent: { select: PERSONNE_SELECT }, auteur: { select: PERSONNE_SELECT } },
    orderBy: { creeLe: 'asc' },
  },
  consultations: { select: { statut: true, idMedecinValideur: true } },
} satisfies Prisma.EpisodeSoinsInclude;

export type DemandeRow = Prisma.DemandeAnalyseGetPayload<{ include: typeof DEMANDE_INCLUDE }>;
type EpisodeRow = Prisma.EpisodeSoinsGetPayload<{ include: typeof EPISODE_INCLUDE }>;

// Types de structures pouvant recevoir une demande d'analyse : laboratoires
// et etablissements disposant d'un plateau technique.
/**
 * Qui peut recevoir une demande d'analyse.
 *
 * **La liste vit desormais dans `plateau-technique.service`**, parce que le
 * meme ensemble sert a trois endroits : la liste proposee au medecin, la
 * verification a la creation de la demande, et la declaration d'un plateau
 * technique. Trois copies auraient diverge -- `CLINIQUE` manquait deja ici et
 * nulle part ailleurs, ce qui rendait impossible d'adresser un patient a une
 * clinique conseillee.
 */
const TYPES_LABO = TYPES_RECEVEURS;

// ── Mappeurs ─────────────────────────────────────────────────────────

/**
 * Le nom de qui a prescrit : le medecin de la plateforme, ou celui de
 * l'ordonnance papier (A1 suite, 2026-12-25).
 */
export function nomPrescripteur(d: { prescripteur: { prenom: string; nom: string } | null; medecinExterne?: string | null }): string {
  return d.prescripteur ? `${d.prescripteur.prenom} ${d.prescripteur.nom}` : (d.medecinExterne ?? '');
}

/**
 * Le prescripteur tel que les ecrans l'affichent. Pour une ordonnance papier,
 * le medecin n'a pas de compte : identifiant vide, et son nom tel que le
 * laboratoire l'a saisi. Les ecrans qui ecrivent « prenom nom » restent justes.
 */
function prescripteurAffiche(d: DemandeRow): DemandeAnalyseView['prescripteur'] {
  return d.prescripteur ?? { id: '', prenom: '', nom: d.medecinExterne ?? '', role: 'MEDECIN' };
}

export function versDemandeView(d: DemandeRow): DemandeAnalyseView {
  return {
    id: d.id,
    numero: d.numero,
    urgence: d.urgence,
    statut: d.statut,
    indicationClinique: d.indicationClinique,
    consignesPatient: d.consignesPatient,
    creeLe: d.creeLe,
    transmiseLe: d.transmiseLe,
    annuleeLe: d.annuleeLe,
    motifAnnulation: d.motifAnnulation,
    idEpisode: d.idEpisode,
    numeroEpisode: d.episode.numero,
    patient: { id: d.patient.id, prenom: d.patient.utilisateur.prenom, nom: d.patient.utilisateur.nom },
    prescripteur: prescripteurAffiche(d),
    laboratoire: d.laboratoire,
    lignes: d.lignes.map((l) => ({
      id: l.id,
      examen: l.examen,
      commentaire: l.commentaire,
      resultat: l.resultat
        ? {
            id: l.resultat.id, valeur: l.resultat.valeur, valeurNumerique: l.resultat.valeurNumerique, unite: l.resultat.unite,
            refMin: l.resultat.refMin, refMax: l.resultat.refMax, refTexte: l.resultat.refTexte,
            interpretation: l.resultat.interpretation, commentaire: l.resultat.commentaire, saisiLe: l.resultat.saisiLe,
            saisiPar: l.resultat.saisiPar, codeEchantillon: l.resultat.echantillon?.code ?? null,
          }
        : null,
    })),
    lieuPrelevement: d.lieuPrelevement,
    creneauPrelevement: d.creneauPrelevement,
    recueLe: d.recueLe,
    preleveeLe: d.preleveeLe,
    valideeLe: d.valideeLe,
    valideur: d.valideur,
    commentaireLaboratoire: d.commentaireLaboratoire,
    commentaireMedecin: d.commentaireMedecin,
    libereePar: d.liberePar ?? null,
    diffuseePatientLe: d.diffuseePatientLe,
    echantillons: d.echantillons.map((e) => ({ id: e.id, code: e.code, specimen: e.specimen, preleveLe: e.preleveLe, commentaire: e.commentaire, preleveur: e.preleveur })),
    alerteCritiqueEnAttente: d._count.alertesCritiques > 0,
    // `?? []` : une ligne lue par une requete sans cet include (ou un test)
    // n'a pas de redirections a montrer, pas une erreur.
    redirections: (d.redirections ?? []).map((r) => ({
      le: r.creeLe,
      depuis: r.laboratoireDepart,
      vers: r.laboratoireArrivee,
      motif: r.motif,
      par: r.auteur,
    })),
    laborantin: d.laborantin ?? null,
    confieeLe: d.confieeLe ?? null,
    attributions: (d.attributions ?? []).map((a) => ({
      le: a.creeLe,
      laborantin: a.laborantin,
      precedent: a.precedent,
      par: a.auteur,
      motif: a.motif,
    })),
    ordonnancePapier: d.origine === 'ORDONNANCE_PAPIER'
      ? {
          medecin: d.medecinExterne ?? '',
          lieuExercice: d.lieuExerciceExterne,
          dateOrdonnance: d.dateOrdonnance ?? d.creeLe,
          aPhoto: !!d.photoOrdonnance,
          saisiePar: d.saisiPar ?? null,
          telephonePatient: d.patient.utilisateur.telephone,
        }
      : null,
  };
}

/**
 * Vue patient : les resultats ne sont visibles qu'une fois diffuses
 * (validation du laboratoire, et accuse du prescripteur si critique — EF-04-09).
 */
export function versDemandeViewPatient(d: DemandeRow): DemandeAnalyseView {
  const complete = versDemandeView(d);
  // Le patient voit ou aller, pas les raisons internes des laboratoires - y
  // compris une fois ses resultats diffuses : la diffusion ouvre les
  // resultats, pas le motif d'un renvoi ni le nom de qui l'a fait.
  // Lot O1 : le choix du laborantin est interne au laboratoire, toujours.
  const vue: DemandeAnalyseView = {
    ...complete,
    redirections: complete.redirections?.map((r) => ({ ...r, motif: null, par: null })),
    laborantin: null, confieeLe: null, attributions: [],
    // A1 (suite) : le patient voit le medecin et la date de son ordonnance ;
    // la photo, son numero et qui a saisi restent au laboratoire.
    ordonnancePapier: complete.ordonnancePapier
      ? { ...complete.ordonnancePapier, aPhoto: false, saisiePar: null, telephonePatient: null }
      : null,
  };
  if (vue.diffuseePatientLe) return vue;
  return {
    ...vue, commentaireLaboratoire: null, commentaireMedecin: null, libereePar: null,
    lignes: vue.lignes.map((l) => ({ ...l, resultat: null })),
  };
}

function versEpisodeView(e: EpisodeRow): EpisodeSoinsView {
  return {
    id: e.id,
    numero: e.numero,
    motif: e.motif,
    service: e.service,
    statut: e.statut,
    notes: e.notes,
    ouvertLe: e.ouvertLe,
    closLe: e.closLe,
    patient: {
      id: e.patient.id,
      prenom: e.patient.utilisateur.prenom,
      nom: e.patient.utilisateur.nom,
      sexe: e.patient.sexe,
      dateNaissance: e.patient.dateNaissance,
      telephone: e.patient.utilisateur.telephone,
    },
    structure: e.structure,
    ouvertPar: e.ouvertPar,
    responsable: e.responsable,
    demandesAnalyse: e.demandesAnalyse.map(versDemandeView),
    rendezVous: e.rendezVous,
    nbConsultations: e._count.consultations,
    orientations: e.orientations.map((o) => ({
      id: o.id, type: o.type, le: o.creeLe, medecin: o.medecin, precedent: o.precedent,
      par: o.auteur, motif: o.motif, service: o.service,
    })),
  };
}

function versEpisodeResume(e: EpisodeRow): EpisodeSoinsResumeView {
  const { demandesAnalyse: _d, rendezVous: _r, orientations: _o, ...reste } = versEpisodeView(e);
  return { ...reste, nbDemandesAnalyse: e._count.demandesAnalyse };
}

// ── Contexte de l'agent ──────────────────────────────────────────────
async function structureDe(user: JwtPayload): Promise<string> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: user.userId },
    select: { idStructure: true, medecinProfile: { select: { idStructure: true } } },
  });
  const id = u?.idStructure ?? u?.medecinProfile?.idStructure;
  if (!id) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return id;
}

async function episodeDeLaStructure(user: JwtPayload, idEpisode: string) {
  const idStructure = await structureDe(user);
  const episode = await prisma.episodeSoins.findFirst({ where: { id: idEpisode, idStructure }, include: EPISODE_INCLUDE });
  if (!episode) throw new NotFoundError('Episode de soins introuvable');
  return episode;
}

/**
 * Ouvrir la consultation d'une visite (EF-03, EF-05).
 *
 * **Jusqu'ici seul un agent de sante communautaire pouvait ouvrir une
 * consultation.** `POST /consultations` est reserve a `ASC` : le parcours
 * hospitalier — le patient demande un rendez-vous, l'accueil l'oriente, le
 * medecin fixe l'heure, le patient arrive — s'arretait net. Le medecin avait
 * un episode de soins ouvert et aucun moyen d'y mener la consultation.
 *
 * L'ASC est une porte d'entree **communautaire**, pour les zones sans
 * medecin, avec un paquet d'actes protocolaire. En faire le seul createur de
 * consultations etait une erreur de modele : la plateforme avait une porte la
 * ou il en faut deux.
 *
 * Le patient et le motif viennent de **l'episode**, pas du corps de la
 * requete : ils y sont deja, et les redemander ouvrirait la porte a une
 * consultation rattachee a une visite qui parle d'autre chose.
 */
export async function ouvrirConsultationDeLEpisode(
  user: JwtPayload,
  idEpisode: string,
  dto: OuvrirConsultationEpisodeDto = {}
) {
  const episode = await episodeDeLaStructure(user, idEpisode);

  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') {
    throw new ValidationError(
      `Cette visite est ${episode.statut === 'CLOS' ? 'close' : 'annulee'} : rouvrez-en une pour consulter.`,
    );
  }

  // Lot O2 (2026-12-05) : un patient oriente est attendu par un medecin, et
  // par lui seul. Un confrere qui veut le reprendre le lui demande : c'est
  // lui qui passe la main.
  if (episode.idResponsable && episode.idResponsable !== user.userId) {
    throw new ForbiddenError(
      `Ce patient est oriente vers ${nomDuPraticien(episode.responsable!)} : lui seul ouvre sa consultation. Pour le reprendre, demandez-lui de vous passer la main.`,
    );
  }
  await exigerTicketPaye(user, episode, dto.dispensePaiement);

  // Personne ne l'attendait : le medecin qui ouvre la consultation le prend,
  // d'un geste que deux confreres ne peuvent pas faire en meme temps.
  if (!episode.idResponsable) {
    const prise = await prisma.episodeSoins.updateMany({ where: { id: episode.id, idResponsable: null }, data: { idResponsable: user.userId } });
    if (prise.count === 0) {
      throw new ConflictError('Un confrere vient de prendre ce patient : rechargez la fiche.');
    }
    await prisma.orientationEpisode.create({
      data: { type: 'PRISE', service: episode.service, idEpisode: episode.id, idMedecin: user.userId, idAuteur: user.userId },
    });
  }

  // **Une consultation ouverte a la fois par visite.** Deux consultations
  // pour une meme venue donneraient deux comptes rendus a signer, et le
  // patient ne saurait pas lequel fait foi.
  const deja = await prisma.consultation.findFirst({
    where: { idEpisode, statut: { in: ['EN_COURS', 'PLANIFIEE'] } },
    select: { id: true },
  });
  if (deja) return getConsultationOuverte(deja.id);

  const motifPrincipal = (dto.motifPrincipal ?? episode.motif).trim();
  if (motifPrincipal.length < 2) {
    throw new ValidationError('Le motif de la consultation est obligatoire.');
  }

  const creee = await prisma.consultation.create({
    data: {
      idPatient: episode.idPatient,
      idEpisode: episode.id,
      motifPrincipal,
      symptomes: [],
      statut: 'EN_COURS',
    },
    select: { id: true },
  });

  // La visite passe en cours : elle n'est plus seulement ouverte, quelqu'un
  // s'en occupe.
  if (episode.statut === 'OUVERT') {
    await prisma.episodeSoins.update({
      where: { id: episode.id },
      data: { statut: 'EN_COURS' },
    });
  }

  return getConsultationOuverte(creee.id);
}

/**
 * Paiement avant consultation (decision du 2026-12-26).
 *
 * Quand l'etablissement fait payer avant la consultation et que le ticket
 * n'est pas regle, le medecin ne l'ouvre pas — **sauf** :
 *   - une admission en urgence (acte de categorie URGENCE) : jamais bloquee ;
 *   - une dispense deja notee par l'accueil (accident, enfant, personne
 *     agee...) ;
 *   - le medecin qui consulte quand meme, en disant pourquoi.
 * La dispense ne remet rien : la facture reste due et se paie apres. Elle est
 * notee sur la visite et au journal.
 *
 * Une consultation deja ouverte se reprend toujours : le patient est devant
 * le medecin.
 */
async function exigerTicketPaye(
  user: JwtPayload,
  episode: { id: string; idStructure: string; dispensePaiementMotif: string | null },
  dispense: DispensePaiementDto | undefined,
): Promise<void> {
  if (episode.dispensePaiementMotif) return;
  const { paiementAvantConsultation } = await lireReglesDeLaStructure(episode.idStructure);
  if (!paiementAvantConsultation) return;
  const reprise = await prisma.consultation.findFirst({
    where: { idEpisode: episode.id, statut: { in: ['EN_COURS', 'PLANIFIEE'] } },
    select: { id: true },
  });
  if (reprise) return;

  const facture = await prisma.factureVisite.findUnique({
    where: { idEpisode: episode.id },
    select: {
      totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true,
      lignes: { where: { annuleeLe: null }, select: { categorie: true } },
    },
  });
  // Pas de ticket a l'admission : rien a payer avant.
  if (!facture || !facture.lignes.some((l) => l.categorie === 'CONSULTATION')) return;
  if (facture.lignes.some((l) => l.categorie === 'URGENCE')) return;
  const reste = resteAPayer(facture);
  if (reste <= 0) return;

  if (!dispense) {
    throw new AppError(
      `Le patient n'a pas encore paye son ticket (${reste.toLocaleString('fr-FR')} GNF) a la caisse. En cas d'urgence, consultez quand meme en indiquant pourquoi.`,
      409, true, { code: 'PAIEMENT_AVANT_CONSULTATION', resteGnf: reste },
    );
  }
  await noterDispense(user, episode.id, dispense, reste);
}

/** La dispense notee sur la visite, et au journal : qui, quand, pourquoi. */
async function noterDispense(user: JwtPayload, idEpisode: string, dispense: DispensePaiementDto, resteGnf: number | null): Promise<void> {
  const detail = dispense.detail?.trim() || null;
  if (dispense.motif === 'AUTRE' && (detail?.length ?? 0) < 3) {
    throw new ValidationError('Dites pourquoi le patient est dispense de payer avant la consultation');
  }
  await prisma.$transaction([
    prisma.episodeSoins.update({
      where: { id: idEpisode },
      data: {
        dispensePaiementMotif: dispense.motif, dispensePaiementDetail: detail,
        dispensePaiementLe: new Date(), idDispensePaiementPar: user.userId,
      },
    }),
    prisma.journalAudit.create({
      data: {
        action: 'PAIEMENT_PREALABLE_DISPENSE', ressource: 'episode_soins', idRessource: idEpisode, idUtilisateur: user.userId,
        metadonnees: { motif: dispense.motif, detail, role: user.role, resteGnf },
      },
    }),
  ]);
}

/** La consultation telle que l'ecran du medecin l'attend. */
async function getConsultationOuverte(idConsultation: string) {
  return prisma.consultation.findUniqueOrThrow({
    where: { id: idConsultation },
    include: {
      patient: { include: { utilisateur: { select: { id: true, prenom: true, nom: true, telephone: true } } } },
      constantes: true,
      diagnostics: true,
      ordonnances: { include: { lignes: { include: { medicament: true } } } },
    },
  });
}

// ── EF-03-01 : recherche avant toute creation de dossier ─────────────
/**
 * Comment on reconnait un patient a partir de ce que l'agent a tape.
 *
 * **Extrait pour etre partage.** L'assurance cherche le meme patient avec les
 * memes mots (`/assurance/patients/recherche`) : deux predicats voudraient
 * dire qu'un patient trouvable au comptoir ne l'est pas quand on lui
 * rattache une police, et qu'une correction n'en reparerait qu'un.
 */
export function filtreRecherchePatient(terme: string): Prisma.PatientProfileWhereInput {
  const mots = terme.split(/\s+/).filter(Boolean);
  return {
    OR: [
      { qrCode: terme },
      { utilisateur: { telephone: { contains: terme.replace(/\s/g, '') } } },
      // Chaque mot doit apparaitre dans le nom ou le prenom (« Diallo Ma » -> Mamadou Diallo).
      { AND: mots.map((m) => ({ utilisateur: { OR: [{ nom: { contains: m, mode: 'insensitive' as const } }, { prenom: { contains: m, mode: 'insensitive' as const } }] } })) },
    ],
  };
}

export async function rechercherPatients(user: JwtPayload, q: string): Promise<PatientRechercheView[]> {
  const idStructure = await structureDe(user);
  const terme = q.trim();
  if (terme.length < 3) throw new ValidationError('Saisissez au moins 3 caracteres');

  const patients = await prisma.patientProfile.findMany({
    where: filtreRecherchePatient(terme),
    select: {
      id: true, sexe: true, dateNaissance: true, prefecture: true,
      utilisateur: { select: { prenom: true, nom: true, telephone: true } },
      episodes: { where: { idStructure, statut: { in: ['OUVERT', 'EN_COURS'] } }, select: { id: true, numero: true }, take: 1 },
    },
    orderBy: [{ utilisateur: { nom: 'asc' } }, { utilisateur: { prenom: 'asc' } }],
    take: 20,
  });

  return patients.map((p) => ({
    id: p.id,
    prenom: p.utilisateur.prenom,
    nom: p.utilisateur.nom,
    sexe: p.sexe,
    dateNaissance: p.dateNaissance,
    prefecture: p.prefecture,
    telephoneMasque: p.utilisateur.telephone.replace(/.(?=.{3})/g, '•'),
    episodeOuvert: p.episodes[0] ?? null,
  }));
}

// ── EF-03-02 : episode de soins ──────────────────────────────────────
export async function creerEpisode(user: JwtPayload, dto: CreateEpisodeDto): Promise<EpisodeSoinsView> {
  const idStructure = await structureDe(user);

  const patient = await prisma.patientProfile.findUnique({
    where: { id: dto.idPatient },
    select: { id: true, utilisateur: { select: { id: true, telephone: true, prenom: true } } },
  });
  if (!patient) throw new NotFoundError('Patient introuvable');

  const ouvert = await prisma.episodeSoins.findFirst({
    where: { idPatient: dto.idPatient, idStructure, statut: { in: ['OUVERT', 'EN_COURS'] } },
    select: { numero: true },
  });
  if (ouvert) throw new ConflictError(`Un episode est deja ouvert pour ce patient dans votre structure (${ouvert.numero})`);

  const medecin = dto.idResponsable ? await verifierMedecinDeLaStructure(dto.idResponsable, idStructure) : null;
  // Lot 2 de l'argent des cliniques : seuls l'accueil et l'administrateur
  // facturent ; le medecin ne touche a aucun montant.
  if (dto.idActeConsultation && user.role !== 'AGENT_ACCUEIL' && user.role !== 'ADMIN_STRUCTURE') {
    throw new ForbiddenError('Seuls l accueil et l administrateur facturent');
  }
  // La dispense a l'admission est un geste de caisse : celui de l'accueil.
  if (dto.dispensePaiement && user.role !== 'AGENT_ACCUEIL' && user.role !== 'ADMIN_STRUCTURE') {
    throw new ForbiddenError('Seuls l accueil et l administrateur dispensent du paiement a l admission');
  }

  const episode = await prisma.$transaction(async (tx) => {
    const numero = await prochainNumero('EP', tx);
    const cree = await tx.episodeSoins.create({
      data: {
        numero,
        motif: dto.motif,
        service: dto.service ?? null,
        notes: dto.notes ?? null,
        idPatient: dto.idPatient,
        idStructure,
        idOuvertPar: user.userId,
        idResponsable: dto.idResponsable ?? null,
        // Lot O2 : orienter des l admission, c est deja orienter ; la fiche le garde.
        ...(dto.idResponsable && {
          orientations: { create: { type: 'ORIENTEE', service: dto.service ?? null, idMedecin: dto.idResponsable, idAuteur: user.userId } },
        }),
      },
      include: EPISODE_INCLUDE,
    });
    if (dto.idActeConsultation) {
      await facturerConsultation(tx, { id: cree.id, idStructure, idPatient: dto.idPatient }, dto.idActeConsultation, user.userId);
    }
    return cree;
  });
  if (dto.dispensePaiement) await noterDispense(user, episode.id, dto.dispensePaiement, null);

  // Notification neutre : aucune information medicale dans le message (EF-11-02).
  await notifierSansBloquer({
    idUtilisateur: patient.utilisateur.id,
    type: 'EPISODE_OUVERT',
    titre: 'Prise en charge ouverte',
    contenu: `Votre prise en charge ${episode.numero} a ete ouverte a ${episode.structure.nom}. Suivez son avancement dans votre espace.`,
    lienAction: '/patient/parcours',
    metadonnees: { idEpisode: episode.id },
  });

  // Lot O2 : le medecin choisi a l admission est prevenu, comme apres une
  // orientation. Il ne l etait pas : le patient arrivait sans qu il le sache.
  if (medecin) await prevenirMedecinOriente(medecin.id, episode, dto.motif);

  return versEpisodeView(episode);
}

async function verifierMedecinDeLaStructure(idMedecin: string, idStructure: string) {
  const medecin = await prisma.utilisateur.findFirst({
    where: {
      id: idMedecin, role: { in: [...ROLES_PRATICIENS] }, estActif: true,
      OR: [{ idStructure }, { medecinProfile: { idStructure } }],
    },
    select: PERSONNE_SELECT,
  });
  if (!medecin) throw new ValidationError("Ce medecin n'appartient pas a votre structure");
  return medecin;
}

export async function listerEpisodes(
  user: JwtPayload,
  filtres: { statut?: string; q?: string; page: number; limit: number },
): Promise<{ items: EpisodeSoinsResumeView[]; total: number; page: number; limit: number }> {
  const idStructure = await structureDe(user);
  const where: Prisma.EpisodeSoinsWhereInput = {
    idStructure,
    ...(filtres.statut ? { statut: filtres.statut as StatutEpisode } : {}),
    ...(filtres.q ? {
      OR: [
        { numero: { contains: filtres.q, mode: 'insensitive' } },
        { motif: { contains: filtres.q, mode: 'insensitive' } },
        { patient: { utilisateur: { OR: [{ nom: { contains: filtres.q, mode: 'insensitive' } }, { prenom: { contains: filtres.q, mode: 'insensitive' } }] } } },
      ],
    } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.episodeSoins.count({ where }),
    prisma.episodeSoins.findMany({ where, include: EPISODE_INCLUDE, orderBy: { ouvertLe: 'desc' }, skip: (filtres.page - 1) * filtres.limit, take: filtres.limit }),
  ]);
  return { items: rows.map(versEpisodeResume), total, page: filtres.page, limit: filtres.limit };
}

/**
 * Masque les valeurs d'analyse pour l'agent d'accueil (addendum du 2026-09-28).
 *
 * Fermer `/demandes-analyse/:id` ne suffisait pas : la fiche d'episode porte
 * elle aussi les lignes et leurs resultats, et elle lui reste ouverte — c'est
 * son ecran de travail. Sans ce filtre, le droit retire d'un cote revenait par
 * l'autre. Il garde ce dont il a besoin, la liste des examens demandes et
 * l'avancement, mais pas les valeurs.
 */
function sansValeursPourLAccueil(user: JwtPayload, vue: EpisodeSoinsView): EpisodeSoinsView {
  // L'administration de la structure non plus : elle dirige, elle ne soigne pas.
  if (user.role !== 'AGENT_ACCUEIL' && user.role !== 'ADMIN_STRUCTURE') return vue;
  return {
    ...vue,
    demandesAnalyse: vue.demandesAnalyse.map((d) => ({
      ...d,
      commentaireLaboratoire: null,
      commentaireMedecin: null,
      libereePar: null,
      lignes: d.lignes.map((l) => ({ ...l, resultat: null })),
    })),
  };
}

/** La fiche telle que la personne connectee la voit, avec ce qu'elle peut faire de l'orientation. */
function vuePour(user: JwtPayload, e: EpisodeRow): EpisodeSoinsView {
  return sansValeursPourLAccueil(user, { ...versEpisodeView(e), droitsOrientation: droitsOrientation(user, e) });
}

export async function getEpisode(user: JwtPayload, idEpisode: string): Promise<EpisodeSoinsView> {
  return vuePour(user, await episodeDeLaStructure(user, idEpisode));
}

export async function modifierEpisode(user: JwtPayload, idEpisode: string, dto: UpdateEpisodeDto): Promise<EpisodeSoinsView> {
  const episode = await episodeDeLaStructure(user, idEpisode);
  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') throw new ConflictError('Cet episode est termine');
  // Lot O2 : le medecin responsable ne se change plus ici. Ce chemin passait
  // a cote du verrou, du motif et des messages : il ne garde que le reste.
  if (dto.idResponsable !== undefined && dto.idResponsable !== episode.idResponsable) {
    throw new ValidationError('Le medecin responsable se change depuis l orientation : « Orienter », « Changer de medecin » ou « Annuler l orientation ».');
  }

  const maj = await prisma.episodeSoins.update({
    where: { id: idEpisode },
    data: {
      ...(dto.motif !== undefined && { motif: dto.motif }),
      ...(dto.service !== undefined && { service: dto.service }),
      ...(dto.notes !== undefined && { notes: dto.notes }),
      ...(dto.statut !== undefined && { statut: dto.statut }),
    },
    include: EPISODE_INCLUDE,
  });
  return vuePour(user, maj);
}

export async function cloturerEpisode(user: JwtPayload, idEpisode: string, annuler = false): Promise<EpisodeSoinsView> {
  const episode = await episodeDeLaStructure(user, idEpisode);
  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') throw new ConflictError('Cet episode est deja termine');
  const maj = await prisma.episodeSoins.update({
    where: { id: idEpisode },
    data: { statut: annuler ? 'ANNULE' : 'CLOS', closLe: new Date() },
    include: EPISODE_INCLUDE,
  });
  return vuePour(user, maj);
}

// ── EF-03-05 : orientation vers un medecin ou un service ─────────────
//
// Lot O2 (2026-12-05) : **un seul medecin responsable a la fois.** Un patient
// oriente est verrouille. On n'oriente librement que s'il n'attend personne,
// ou si son medecin a termine (consultation validee, ou rendez-vous termine).
// Sinon, c'est « Changer de medecin » avec un motif, ou « Annuler
// l'orientation ». Le verrou est en base : deux agents qui orientent en meme
// temps donnent un gagnant et un perdant, jamais deux medecins.

type TxHopital = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Au moins quelques lettres : l'ancien medecin et la fiche le liront. */
export const MOTIF_ORIENTATION_MIN = 3;

/** La consultation a commence ; le medecin responsable a termine. */
function etatOrientation(e: EpisodeRow): { commencee: boolean; libre: boolean } {
  const commencee = e.consultations.some((c) => c.statut === 'EN_COURS');
  const ouverte = e.consultations.some((c) => c.statut === 'EN_COURS' || c.statut === 'PLANIFIEE');
  const fini = !!e.idResponsable && !ouverte && (
    e.consultations.some((c) => c.statut === 'TERMINEE' && c.idMedecinValideur === e.idResponsable)
    || e.rendezVous.some((r) => r.statut === 'TERMINE' && r.medecin?.id === e.idResponsable)
  );
  return { commencee, libre: !e.idResponsable || fini };
}

/** Qui a oriente le patient vers son medecin actuel ; personne sur une fiche d'avant le lot. */
function auteurOrientation(e: EpisodeRow): string | null {
  const derniere = [...e.orientations].reverse().find((o) => o.type !== 'ANNULEE');
  return derniere && derniere.idMedecin === e.idResponsable ? derniere.idAuteur : null;
}

/**
 * Changer ou annuler revient a qui a oriente, au responsable de la structure
 * et au medecin lui-meme ; une fois la consultation commencee, a ce medecin
 * seul, et il ne peut que passer la main.
 */
function droitsOrientation(user: JwtPayload, e: EpisodeRow): DroitsOrientationView {
  const { commencee, libre } = etatOrientation(e);
  if (e.statut === 'CLOS' || e.statut === 'ANNULE') return { orienter: false, changer: false, annuler: false, consultationCommencee: commencee };
  if (!e.idResponsable) return { orienter: true, changer: false, annuler: false, consultationCommencee: commencee };
  const estSonMedecin = e.idResponsable === user.userId;
  if (commencee) return { orienter: libre, changer: estSonMedecin, annuler: false, consultationCommencee: true };
  const auteur = auteurOrientation(e);
  const peut = estSonMedecin || user.role === Role.ADMIN_STRUCTURE
    || (user.role === Role.AGENT_ACCUEIL && (auteur === null || auteur === user.userId));
  return { orienter: libre, changer: peut, annuler: peut, consultationCommencee: false };
}

function refusOrientation(user: JwtPayload, e: EpisodeRow, nom: string): ForbiddenError {
  if (etatOrientation(e).commencee) {
    return new ForbiddenError(`La consultation a commence : seul ${nom} peut passer la main a un confrere.`);
  }
  return new ForbiddenError(`Seuls la personne qui a oriente ce patient, le responsable de la structure et ${nom} peuvent changer ou annuler cette orientation.`);
}

const nomPatient = (e: EpisodeRow) => `${e.patient.utilisateur.prenom} ${e.patient.utilisateur.nom}`;

/** Le compte du patient, pour le prevenir. */
async function comptePatient(idPatient: string): Promise<string | null> {
  const u = await prisma.utilisateur.findFirst({ where: { patientProfile: { id: idPatient } }, select: { id: true } });
  return u?.id ?? null;
}

/** Le medecin qui recoit un patient doit le savoir : c'est a lui de fixer le rendez-vous. */
async function prevenirMedecinOriente(idMedecin: string, e: EpisodeRow, motif?: string | null) {
  await notifierSansBloquer({
    idUtilisateur: idMedecin,
    type: 'ORIENTATION',
    titre: 'Un patient vous est oriente',
    contenu: `${nomPatient(e)} — episode ${e.numero} — ${motif ?? e.motif}. Fixez-lui un rendez-vous.`,
    lienAction: '/medecin/orientations',
    metadonnees: { idEpisode: e.id },
  });
}

/** Les rendez-vous encore planifies avec l'ancien medecin tombent avec lui. */
async function annulerRendezVousDe(tx: TxHopital, idEpisode: string, idMedecin: string): Promise<number> {
  const r = await tx.rendezVous.updateMany({ where: { idEpisode, statut: 'PLANIFIE', idMedecin }, data: { statut: 'ANNULE' } });
  return r.count;
}

/**
 * Le verrou : l'episode ne change de medecin que s'il a encore celui qu'on a
 * lu. Sinon quelqu'un est passe entre-temps, et on ne l'ecrase pas.
 */
async function poserResponsable(
  tx: TxHopital, e: EpisodeRow, idMedecin: string | null, service?: string,
): Promise<void> {
  const r = await tx.episodeSoins.updateMany({
    where: { id: e.id, idResponsable: e.idResponsable, statut: { notIn: ['CLOS', 'ANNULE'] } },
    data: {
      idResponsable: idMedecin,
      ...(idMedecin && { statut: 'EN_COURS' }),
      ...(service !== undefined && { service }),
    },
  });
  if (r.count === 0) throw new ConflictError('Quelqu un vient de modifier l orientation de ce patient : rechargez la fiche.');
}

// L'accueil oriente, il ne fixe plus l'heure (addendum du 2026-09-28,
// point 3). Le creneau appartient au medecin, qui seul connait son agenda :
// jusqu'ici l'accueil posait une convocation que le medecin subissait.
export async function orienter(user: JwtPayload, idEpisode: string, dto: OrientationDto): Promise<EpisodeSoinsView> {
  const episode = await episodeDeLaStructure(user, idEpisode);
  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') throw new ConflictError('Cet episode est termine');
  if (!dto.idMedecin && !dto.service) throw new ValidationError('Indiquez un medecin ou un service');
  const medecin = dto.idMedecin ? await verifierMedecinDeLaStructure(dto.idMedecin, episode.idStructure) : null;
  const nouveau = !!medecin && medecin.id !== episode.idResponsable;

  if (nouveau && !etatOrientation(episode).libre) {
    throw new ConflictError(
      `Ce patient est deja oriente vers ${nomDuPraticien(episode.responsable!)}. Pour en changer, utilisez « Changer de medecin » avec un motif.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    if (medecin) {
      await poserResponsable(tx, episode, medecin.id, dto.service);
    } else {
      await tx.episodeSoins.update({ where: { id: idEpisode }, data: { statut: 'EN_COURS', service: dto.service } });
    }
    if (nouveau) {
      // Le medecin d'avant avait termine : ses rendez-vous encore planifies
      // n'ont plus lieu d'etre, on ne laisse pas un patient attendu par deux.
      if (episode.idResponsable) await annulerRendezVousDe(tx, idEpisode, episode.idResponsable);
      await tx.orientationEpisode.create({
        data: {
          type: 'ORIENTEE', motif: dto.motif ?? null, service: dto.service ?? episode.service,
          idEpisode, idMedecin: medecin.id, idPrecedent: episode.idResponsable, idAuteur: user.userId,
        },
      });
    }
  });

  // Le medecin destinataire doit etre prevenu : sans cela l'orientation
  // s'ecrit en base et personne ne voit arriver le patient.
  if (nouveau) await prevenirMedecinOriente(medecin.id, episode, dto.motif);

  // Le patient n'est prevenu d'aucune heure ici : il n'y en a pas encore. Lui
  // en annoncer une que le medecin n'a pas confirmee serait lui faire perdre
  // un deplacement. Il sait en revanche qui l'attend, et ou.
  const idComptePatient = await comptePatient(episode.idPatient);
  if (idComptePatient && (nouveau || !medecin)) {
    const service = dto.service ?? episode.service;
    const vers = medecin
      ? `${nomDuPraticien(medecin)}${service ? ` (${service})` : ''}`
      : (service ?? 'un service');
    await notifierSansBloquer({
      idUtilisateur: idComptePatient,
      type: 'ORIENTATION',
      titre: 'Orientation',
      contenu: `Vous etes oriente(e) vers ${vers} a ${episode.structure.nom}. Vous serez prevenu(e) des qu'un rendez-vous sera fixe.`,
      lienAction: '/patient/parcours',
      metadonnees: { idEpisode },
    });
  }

  return vuePour(user, await episodeDeLaStructure(user, idEpisode));
}

/**
 * « Changer de medecin » : annule l'orientation en cours et en pose une
 * nouvelle, d'un seul geste. Le motif est obligatoire ; l'ancien medecin, le
 * nouveau et le patient sont prevenus chacun de ce qui le concerne. Quand
 * c'est le medecin lui-meme qui le fait, il « passe la main ».
 */
export async function changerMedecin(user: JwtPayload, idEpisode: string, dto: ChangerMedecinDto): Promise<EpisodeSoinsView> {
  const episode = await episodeDeLaStructure(user, idEpisode);
  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') throw new ConflictError('Cet episode est termine');
  const ancien = episode.responsable;
  if (!ancien) throw new ValidationError('Ce patient n est oriente vers personne : orientez-le directement.');
  if (dto.idMedecin === ancien.id) throw new ValidationError(`Ce patient est deja suivi par ${nomDuPraticien(ancien)}.`);
  const motif = dto.motif.trim();
  if (motif.length < MOTIF_ORIENTATION_MIN) throw new ValidationError('Indiquez le motif du changement : l ancien medecin le lira.');
  if (!droitsOrientation(user, episode).changer) throw refusOrientation(user, episode, nomDuPraticien(ancien));

  const nouveau = await verifierMedecinDeLaStructure(dto.idMedecin, episode.idStructure);
  const { commencee } = etatOrientation(episode);
  const passe = user.userId === ancien.id;

  const rdvAnnules = await prisma.$transaction(async (tx) => {
    await poserResponsable(tx, episode, nouveau.id, dto.service);
    const n = await annulerRendezVousDe(tx, idEpisode, ancien.id);
    await tx.orientationEpisode.create({
      data: {
        type: passe ? 'PASSEE' : 'CHANGEE', motif, service: dto.service ?? episode.service,
        idEpisode, idMedecin: nouveau.id, idPrecedent: ancien.id, idAuteur: user.userId,
      },
    });
    return n;
  });

  await prisma.journalAudit.create({
    data: {
      action: passe ? 'ORIENTATION_PASSEE' : 'ORIENTATION_CHANGEE', ressource: 'EpisodeSoins', idRessource: idEpisode,
      idUtilisateur: user.userId, metadonnees: { ancien: ancien.id, nouveau: nouveau.id, motif, rendezVousAnnules: rdvAnnules },
    },
  }).catch((e: unknown) => logger.error(e));

  const nomAncien = nomDuPraticien(ancien);
  const nomNouveau = nomDuPraticien(nouveau);
  const patient = nomPatient(episode);
  const service = dto.service ?? episode.service;

  if (!passe) {
    await notifierSansBloquer({
      idUtilisateur: ancien.id,
      type: 'ORIENTATION',
      titre: 'Patient retire de votre liste',
      contenu: `${patient} (episode ${episode.numero}) ne vous est plus oriente : il est confie a ${nomNouveau}. Motif : ${motif}.${rdvAnnules ? ' Son rendez-vous avec vous est annule.' : ''} Vous n'avez plus a le recevoir.`,
      lienAction: '/medecin/orientations',
      metadonnees: { idEpisode },
    });
  }
  await notifierSansBloquer({
    idUtilisateur: nouveau.id,
    type: 'ORIENTATION',
    titre: passe ? 'Un confrere vous passe la main' : 'Un patient vous est oriente',
    contenu: `${patient} — episode ${episode.numero}. ${passe ? `${nomAncien} vous passe la main` : `Il etait oriente vers ${nomAncien}`}. Motif : ${motif}. ${commencee ? 'La consultation est deja ouverte : reprenez-la.' : 'Fixez-lui un rendez-vous.'}`,
    lienAction: '/medecin/orientations',
    metadonnees: { idEpisode },
  });
  const idComptePatient = await comptePatient(episode.idPatient);
  if (idComptePatient) {
    await notifierSansBloquer({
      idUtilisateur: idComptePatient,
      type: 'ORIENTATION',
      titre: 'Changement de medecin',
      contenu: `${rdvAnnules ? `Votre rendez-vous avec ${nomAncien} est annule.` : `Votre orientation vers ${nomAncien} est annulee.`} Vous etes maintenant suivi(e) par ${nomNouveau} (${service ? `${service}, ` : ''}${episode.structure.nom}). Ne vous presentez pas chez ${nomAncien}.${commencee ? '' : " Vous serez prevenu(e) des qu'un rendez-vous sera fixe."}`,
      lienAction: '/patient/parcours',
      metadonnees: { idEpisode },
    });
  }

  return vuePour(user, await episodeDeLaStructure(user, idEpisode));
}

/**
 * Annuler l'orientation sans nouveau medecin : le patient n'est plus attendu
 * par personne, l'accueil pourra l'orienter de nouveau. Impossible une fois la
 * consultation commencee : le medecin la termine, ou passe la main.
 */
export async function annulerOrientation(user: JwtPayload, idEpisode: string, dto: AnnulerOrientationDto): Promise<EpisodeSoinsView> {
  const episode = await episodeDeLaStructure(user, idEpisode);
  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') throw new ConflictError('Cet episode est termine');
  const ancien = episode.responsable;
  if (!ancien) throw new ValidationError('Ce patient n est oriente vers personne.');
  const motif = dto.motif.trim();
  if (motif.length < MOTIF_ORIENTATION_MIN) throw new ValidationError('Indiquez le motif de l annulation : le medecin le lira.');
  if (etatOrientation(episode).commencee) {
    throw new ConflictError(`La consultation a commence : ${nomDuPraticien(ancien)} la termine, ou passe la main a un confrere.`);
  }
  if (!droitsOrientation(user, episode).annuler) throw refusOrientation(user, episode, nomDuPraticien(ancien));

  const rdvAnnules = await prisma.$transaction(async (tx) => {
    await poserResponsable(tx, episode, null);
    const n = await annulerRendezVousDe(tx, idEpisode, ancien.id);
    await tx.orientationEpisode.create({
      data: { type: 'ANNULEE', motif, service: episode.service, idEpisode, idMedecin: null, idPrecedent: ancien.id, idAuteur: user.userId },
    });
    return n;
  });

  await prisma.journalAudit.create({
    data: {
      action: 'ORIENTATION_ANNULEE', ressource: 'EpisodeSoins', idRessource: idEpisode,
      idUtilisateur: user.userId, metadonnees: { ancien: ancien.id, motif, rendezVousAnnules: rdvAnnules },
    },
  }).catch((e: unknown) => logger.error(e));

  const nomAncien = nomDuPraticien(ancien);
  if (user.userId !== ancien.id) {
    await notifierSansBloquer({
      idUtilisateur: ancien.id,
      type: 'ORIENTATION',
      titre: 'Orientation annulee',
      contenu: `L'orientation de ${nomPatient(episode)} (episode ${episode.numero}) vers vous est annulee. Motif : ${motif}.${rdvAnnules ? ' Son rendez-vous avec vous est annule.' : ''} Vous n'avez plus a le recevoir.`,
      lienAction: '/medecin/orientations',
      metadonnees: { idEpisode },
    });
  }
  const idComptePatient = await comptePatient(episode.idPatient);
  if (idComptePatient) {
    await notifierSansBloquer({
      idUtilisateur: idComptePatient,
      type: 'ORIENTATION',
      titre: 'Orientation annulee',
      contenu: `${rdvAnnules ? `Votre rendez-vous avec ${nomAncien} est annule.` : `Votre orientation vers ${nomAncien} est annulee.`} Ne vous presentez pas chez ${nomAncien}. L'accueil de ${episode.structure.nom} vous indiquera la suite.`,
      lienAction: '/patient/parcours',
      metadonnees: { idEpisode },
    });
  }

  return vuePour(user, await episodeDeLaStructure(user, idEpisode));
}

// ── Referentiels ─────────────────────────────────────────────────────
export async function listerExamens(q?: string, categorie?: string): Promise<ExamenView[]> {
  return prisma.examen.findMany({
    where: {
      actif: true,
      ...(categorie ? { categorie } : {}),
      ...(q ? { OR: [{ libelle: { contains: q, mode: 'insensitive' } }, { codeLoinc: { contains: q } }] } : {}),
    },
    select: EXAMEN_SELECT,
    orderBy: [{ categorie: 'asc' }, { libelle: 'asc' }],
  });
}

/**
 * La liste plate, conservee pour les appelants qui n'ont pas besoin de la
 * couverture. L'ecran de prescription, lui, passe par
 * `plateau-technique.service#laboratoiresPour`, qui groupe et chiffre.
 */
export async function listerLaboratoires(): Promise<StructureRefView[]> {
  return prisma.structureSante.findMany({
    where: { estActive: true, type: { in: [...TYPES_LABO] } },
    select: STRUCTURE_SELECT,
    orderBy: [{ type: 'asc' }, { nom: 'asc' }],
  });
}

export async function listerMedecinsDeLaStructure(user: JwtPayload) {
  const idStructure = await structureDe(user);
  return prisma.utilisateur.findMany({
    where: { role: { in: [...ROLES_PRATICIENS] }, estActif: true, OR: [{ idStructure }, { medecinProfile: { idStructure } }] },
    select: {
      ...PERSONNE_SELECT,
      medecinProfile: { select: { specialite: true, service: { select: { id: true, nom: true, actif: true } } } },
    },
    orderBy: [{ nom: 'asc' }, { prenom: 'asc' }],
  }).then((rows) => rows.map((m) => {
    // Un service ferme n'oriente plus personne : le medecin y apparait sans.
    const service = m.medecinProfile?.service?.actif ? { id: m.medecinProfile.service.id, nom: m.medecinProfile.service.nom } : null;
    return { id: m.id, prenom: m.prenom, nom: m.nom, role: m.role, specialite: normaliserSpecialite(m.medecinProfile?.specialite), service };
  }));
}

/** Les services ouverts de la structure : l'accueil y oriente ses patients. */
export async function listerServicesDeLaStructure(user: JwtPayload) {
  return servicesOuverts(await structureDe(user));
}

// ── EF-03-03 / EF-03-04 : demande d'analyse structuree ───────────────
/** Consignes generees depuis les examens choisis (a jeun, specimen...), completees par le prescripteur. */
export function composerConsignes(examens: { aJeun: boolean; consignes: string | null; specimen: string }[], libre?: string): string {
  const lignes = new Set<string>();
  if (examens.some((e) => e.aJeun)) lignes.add('Se presenter a jeun : ne rien manger ni boire (sauf de l\'eau) pendant les 8 heures precedentes.');
  const specimens = new Set(examens.map((e) => e.specimen));
  if (specimens.has('URINE')) lignes.add('Apporter un echantillon d\'urine du matin dans un flacon propre, ou le prelever sur place.');
  if (specimens.has('SELLES')) lignes.add('Apporter un echantillon de selles recent dans un flacon fourni par le laboratoire.');
  for (const e of examens) if (e.consignes) lignes.add(e.consignes);
  lignes.add('Apporter une piece d\'identite et presenter votre QR Code au laboratoire.');
  if (libre?.trim()) lignes.add(libre.trim());
  return [...lignes].join('\n');
}

export async function creerDemandeAnalyse(user: JwtPayload, idEpisode: string, dto: CreateDemandeAnalyseDto): Promise<DemandeAnalyseView> {
  const { idLaboratoire, examens, ...communs } = dto;
  const [demande] = await creerDemandes(user, idEpisode, communs, [{ idLaboratoire, examens }]);
  return demande;
}

/**
 * Une prescription repartie entre plusieurs laboratoires de la plateforme
 * (2026-11-23). Le cas : a Donka, le laboratoire de l'hopital ne fait pas un
 * des examens ; il fait les autres, et un laboratoire de la plateforme qui le
 * realise fait celui-la. Avant, une demande partait vers un seul laboratoire,
 * y compris avec les examens qu'il ne faisait pas.
 *
 * Tout ou rien : les demandes sont creees dans une seule transaction, dans le
 * meme episode - la fiche du patient les montre ensemble.
 */
export async function creerDemandesReparties(user: JwtPayload, idEpisode: string, dto: CreateDemandesRepartiesDto): Promise<DemandeAnalyseView[]> {
  const { envois, ...communs } = dto;
  if (envois.length < 2) throw new ValidationError('Une repartition compte au moins deux laboratoires');
  if (new Set(envois.map((e) => e.idLaboratoire)).size !== envois.length) {
    throw new ValidationError('Chaque laboratoire ne figure qu\'une fois');
  }
  const tous = envois.flatMap((e) => e.examens.map((x) => x.idExamen));
  if (new Set(tous).size !== tous.length) throw new ValidationError('Chaque examen ne part que vers un laboratoire');
  return creerDemandes(user, idEpisode, communs, envois);
}

type CommunsDemande = Omit<CreateDemandeAnalyseDto, 'idLaboratoire' | 'examens'>;
type EnvoiDemande = Pick<CreateDemandeAnalyseDto, 'idLaboratoire' | 'examens'>;

async function creerDemandes(
  user: JwtPayload,
  idEpisode: string,
  communs: CommunsDemande,
  envois: EnvoiDemande[],
): Promise<DemandeAnalyseView[]> {
  const episode = await episodeDeLaStructure(user, idEpisode);
  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') throw new ConflictError('Cet episode est termine');

  // Seulement des laboratoires de la plateforme, actifs : jamais ailleurs.
  const prepares = await Promise.all(envois.map(async (envoi) => {
    const labo = await prisma.structureSante.findFirst({ where: { id: envoi.idLaboratoire, estActive: true, type: { in: [...TYPES_LABO] } }, select: { id: true, nom: true, adresse: true, prefecture: true, telephone: true } });
    if (!labo) throw new ValidationError('Laboratoire introuvable ou inactif');

    const ids = [...new Set(envoi.examens.map((e) => e.idExamen))];
    const examens = await prisma.examen.findMany({ where: { id: { in: ids }, actif: true }, select: { id: true, aJeun: true, consignes: true, specimen: true } });
    if (examens.length !== ids.length) throw new ValidationError('Un ou plusieurs examens sont inconnus');
    return { labo, ids, examens, envoi };
  }));

  const demandes = await prisma.$transaction(async (tx) => {
    const creees = [];
    for (const { labo, ids, examens, envoi } of prepares) {
      const numero = await prochainNumero('DA', tx);
      const demande = await tx.demandeAnalyse.create({
        data: {
          numero,
          urgence: (communs.urgence ?? 'ROUTINE') as Urgence,
          statut: 'TRANSMISE',
          transmiseLe: new Date(),
          indicationClinique: communs.indicationClinique ?? null,
          consignesPatient: composerConsignes(examens, communs.consignesPatient),
          idEpisode,
          idPatient: episode.idPatient,
          idPrescripteur: user.userId,
          idLaboratoire: labo.id,
        },
        select: { id: true },
      });
      // S3 (2026-12-07) : les lignes s'ecrivent a leur niveau. Leur commentaire
      // est chiffre, et le chiffrement ne voit pas une ecriture imbriquee.
      await tx.ligneDemandeAnalyse.createMany({
        data: ids.map((idExamen) => ({ idDemande: demande.id, idExamen, commentaire: envoi.examens.find((e) => e.idExamen === idExamen)?.commentaire ?? null })),
      });
      creees.push(await tx.demandeAnalyse.findUniqueOrThrow({ where: { id: demande.id }, include: DEMANDE_INCLUDE }));
      // Lot 2 : un examen fait sur place entre dans la facture de la visite.
      await facturerExamensInternes(tx, { id: idEpisode, idStructure: episode.idStructure, idPatient: episode.idPatient }, creees[creees.length - 1]!, user.userId);
    }
    if (episode.statut === 'OUVERT') await tx.episodeSoins.update({ where: { id: idEpisode }, data: { statut: 'EN_COURS' } });
    return creees;
  });

  // Le patient est informe du lieu et des conditions (EF-03-04), sans detail
  // medical dans le courriel. Une notification par laboratoire, car chacun est
  // un lieu ou se rendre ; un seul courriel. Jamais de SMS (regle du projet).
  const patientUser = await prisma.utilisateur.findFirst({ where: { patientProfile: { id: episode.idPatient } }, select: { id: true, prenom: true, nom: true, email: true, langue: true } });
  if (patientUser) {
    for (const [i, { labo }] of prepares.entries()) {
      const demande = demandes[i];
      const lieu = [labo.nom, labo.adresse, labo.prefecture].filter(Boolean).join(', ');
      await notifierSansBloquer({
        idUtilisateur: patientUser.id,
        type: 'DEMANDE_ANALYSE',
        titre: 'Analyses a realiser',
        contenu: `Une demande d'analyses ${demande.numero} vous attend au laboratoire ${lieu}${labo.telephone ? ` (tel. ${labo.telephone})` : ''}. Consignes dans votre espace.`
          + (patientUser.email ? '' : ' Ajoutez une adresse e-mail dans votre profil pour recevoir aussi ces messages par e-mail.'),
        lienAction: '/patient/parcours',
        metadonnees: { idDemande: demande.id, idEpisode },
      });
    }
    // EF-11-02 : le courriel ne dit pas qu'il s'agit d'analyses. Le detail, les
    // consignes et le laboratoire se lisent dans l'espace du patient.
    if (patientUser.email) {
      try {
        await envoyerCourrielLaboratoire({
          type: 'INFORMATION',
          destinataire: patientUser.email,
          prenomNom: `${patientUser.prenom} ${patientUser.nom}`,
          langue: langueDe(patientUser),
        });
      } catch (e) {
        logger.error('[ANALYSES] courriel non envoye', { erreur: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  // Lot O1 (2026-12-05) : le laboratoire qui recoit le sait aussitot.
  for (const [i, d] of demandes.entries()) {
    await notifierArriveeDemande(prepares[i]!.labo.id, {
      id: d.id, numero: d.numero, urgence: d.urgence, idEpisode,
      patient: `${d.patient.utilisateur.prenom} ${d.patient.utilisateur.nom}`,
      prescripteur: nomPrescripteur(d),
    });
  }

  return demandes.map(versDemandeView);
}

export async function getDemandeAnalyse(user: JwtPayload, idDemande: string): Promise<DemandeAnalyseView> {
  const idStructure = await structureDe(user);
  const d = await prisma.demandeAnalyse.findFirst({ where: { id: idDemande, episode: { idStructure } }, include: DEMANDE_INCLUDE });
  if (!d) throw new NotFoundError('Demande introuvable');
  return versDemandeView(d);
}

export async function annulerDemandeAnalyse(user: JwtPayload, idDemande: string, motif: string): Promise<DemandeAnalyseView> {
  const idStructure = await structureDe(user);
  const d = await prisma.demandeAnalyse.findFirst({ where: { id: idDemande, episode: { idStructure } }, select: { id: true, statut: true } });
  if (!d) throw new NotFoundError('Demande introuvable');
  if (!['TRANSMISE', 'RECUE'].includes(d.statut)) throw new ConflictError('Cette demande ne peut plus etre annulee (prelevement realise)');
  const maj = await prisma.$transaction(async (tx) => {
    const d2 = await tx.demandeAnalyse.update({
      where: { id: idDemande },
      data: { statut: 'ANNULEE', annuleeLe: new Date(), motifAnnulation: motif },
      include: DEMANDE_INCLUDE,
    });
    // Lot 2 : ses examens sortent de la facture de la visite.
    await annulerLignesDeDemande(tx, idDemande, motif, user.userId);
    return d2;
  });
  return versDemandeView(maj);
}

// ── EF-03-06 : bon d'examen imprimable ───────────────────────────────
export function echapper(v: string | null | undefined): string {
  return (v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

export async function documentDemandeAnalyse(user: JwtPayload, idDemande: string): Promise<string> {
  return rendreBonExamen(await getDemandeAnalyse(user, idDemande));
}

/** Exportee pour les tests (S4) : chaque texte saisi y est echappe. */
export async function rendreBonExamen(d: DemandeAnalyseView): Promise<string> {
  // L'en-tete : l'hopital qui prescrit, pas la plateforme.
  const identite = await identiteDocument(await structureDeDemandeAnalyse(d.id));
  const patient = await prisma.patientProfile.findUnique({ where: { id: d.patient.id }, select: { sexe: true, dateNaissance: true, qrCode: true, utilisateur: { select: { telephone: true } } } });
  const date = (v: string | Date) => new Date(v).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const lignes = d.lignes.map((l) => `<tr><td>${echapper(l.examen.codeLoinc)}</td><td>${echapper(l.examen.libelle)}</td><td>${echapper(l.examen.specimen)}</td><td>${echapper(l.commentaire)}</td></tr>`).join('');
  const consignes = (d.consignesPatient ?? '').split('\n').filter(Boolean).map((c) => `<li>${echapper(c)}</li>`).join('');
  const urgence = d.urgence === 'ROUTINE' ? 'Routine' : d.urgence === 'URGENT' ? 'URGENT' : 'URGENCE VITALE';

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Bon d'examen ${echapper(d.numero)}</title>
<style>
  body{font-family:Arial,sans-serif;color:#0d2b1a;margin:32px;font-size:13px}
  header{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #2D7D46;padding-bottom:12px;margin-bottom:20px}
  h1{margin:0;font-size:20px;color:#2D7D46} h2{font-size:14px;margin:18px 0 6px;color:#1A5C35;text-transform:uppercase;letter-spacing:.05em}
  .meta{font-size:12px;color:#3a5848} .badge{display:inline-block;padding:3px 10px;border-radius:99px;background:#EDF7F1;color:#1A5C35;font-weight:700;font-size:11px}
  .badge--urgent{background:#FEF2F2;color:#B91C1C}
  table{width:100%;border-collapse:collapse;margin-top:6px} th,td{border:1px solid #DDE8E2;padding:7px 9px;text-align:left} th{background:#F3F7F5;font-size:11.5px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px} .grid div{padding:3px 0}
  footer{margin-top:28px;padding-top:10px;border-top:1px solid #DDE8E2;font-size:11px;color:#7a9485;display:flex;justify-content:space-between}
  .sign{margin-top:36px;display:flex;justify-content:flex-end} .sign div{width:240px;border-top:1px solid #0d2b1a;padding-top:6px;text-align:center}
  @media print{body{margin:14mm}}
</style></head><body>
<header>
  <div>${identite.logoUrl ? `<img src="${echapper(identite.logoUrl)}" alt="" style="height:40px;margin-bottom:6px"><br>` : ''}<h1>${echapper(identite.nom)}</h1>${identite.ligneEntete ? `<div class="meta">${echapper(identite.ligneEntete)}</div>` : ''}<div class="meta">${echapper(d.laboratoire.nom)} — Bon d'examen</div></div>
  <div style="text-align:right"><div class="meta">N° <strong>${echapper(d.numero)}</strong></div><div class="meta">Episode ${echapper(d.numeroEpisode)}</div><div class="meta">Emis le ${date(d.creeLe)}</div><span class="badge${d.urgence !== 'ROUTINE' ? ' badge--urgent' : ''}">${urgence}</span></div>
</header>
<h2>Patient</h2>
<div class="grid">
  <div><strong>${echapper(d.patient.prenom)} ${echapper(d.patient.nom)}</strong></div>
  <div>Ne(e) le ${patient ? date(patient.dateNaissance) : '—'} · ${echapper(patient?.sexe)}</div>
  <div>Telephone : ${echapper(patient?.utilisateur.telephone)}</div>
  <div>Identifiant : ${echapper(patient?.qrCode)}</div>
</div>
<h2>Prescripteur</h2>
<div class="grid"><div>${echapper(nomPrescripteur(d))}</div><div>${echapper(d.indicationClinique ? 'Indication : ' + d.indicationClinique : '')}</div></div>
<h2>Examens demandes</h2>
<table><thead><tr><th>Code LOINC</th><th>Examen</th><th>Prelevement</th><th>Commentaire</th></tr></thead><tbody>${lignes}</tbody></table>
<h2>Laboratoire</h2>
<div class="grid"><div>${echapper(d.laboratoire.nom)}</div><div>${echapper(d.laboratoire.prefecture)}</div></div>
<h2>Consignes pour le patient</h2>
<ul>${consignes}</ul>
<div class="sign"><div>Cachet et signature</div></div>
<footer><span>${echapper(identite.copyright)}</span><span>${[identite.telephone, identite.emailContact].filter(Boolean).map(echapper).join(' · ')}</span></footer>
</body></html>`;
}

// ── EF-03-07 : tableau de bord de l'etablissement ────────────────────
export async function tableauDeBord(user: JwtPayload): Promise<TableauDeBordHopitalView> {
  const idStructure = await structureDe(user);
  const debutJour = new Date(); debutJour.setHours(0, 0, 0, 0);

  const [episodesOuverts, episodesDuJour, demandesEnAttente, demandesUrgentes, orientationsAVenir, parStatut, derniers] = await Promise.all([
    prisma.episodeSoins.count({ where: { idStructure, statut: { in: ['OUVERT', 'EN_COURS'] } } }),
    prisma.episodeSoins.count({ where: { idStructure, ouvertLe: { gte: debutJour } } }),
    prisma.demandeAnalyse.count({ where: { episode: { idStructure }, statut: { in: ['TRANSMISE', 'RECUE'] } } }),
    prisma.demandeAnalyse.count({ where: { episode: { idStructure }, urgence: { in: ['URGENT', 'URGENCE_VITALE'] }, statut: { notIn: ['VALIDEE', 'ANNULEE'] } } }),
    prisma.rendezVous.count({ where: { episode: { idStructure }, statut: 'PLANIFIE', prevuLe: { gte: new Date() } } }),
    prisma.episodeSoins.groupBy({ by: ['statut'], where: { idStructure }, _count: { _all: true } }),
    prisma.episodeSoins.findMany({ where: { idStructure }, include: EPISODE_INCLUDE, orderBy: { ouvertLe: 'desc' }, take: 8 }),
  ]);

  return {
    episodesOuverts,
    episodesDuJour,
    demandesEnAttente,
    demandesUrgentes,
    orientationsAVenir,
    parStatut: parStatut.map((p) => ({ statut: p.statut, nombre: p._count._all })),
    derniersEpisodes: derniers.map(versEpisodeResume),
  };
}

// ── Vue patient : GET /patients/me/episodes ──────────────────────────
export async function mesEpisodes(userId: string): Promise<EpisodePatientView[]> {
  const rows = await prisma.episodeSoins.findMany({
    where: { patient: { idUtilisateur: userId } },
    include: EPISODE_INCLUDE,
    orderBy: { ouvertLe: 'desc' },
  });
  // Le fil de chaque visite : une seule requete pour toutes.
  const fils = await filsDesVisites(rows.map((e) => e.id));
  return rows.map((e) => ({
    id: e.id, numero: e.numero, motif: e.motif, service: e.service, statut: e.statut,
    ouvertLe: e.ouvertLe, closLe: e.closLe, structure: e.structure, responsable: e.responsable,
    fil: fils.get(e.id) ?? [],
    demandesAnalyse: e.demandesAnalyse.map(versDemandeViewPatient),
    // Le patient ne voit pas les rendez-vous remplaces (ANNULE) : seul le
    // rendez-vous en vigueur et l'historique tenu comptent pour lui.
    rendezVous: e.rendezVous.filter((r) => r.statut !== 'ANNULE'),
  }));
}

/** Bon d'examen consultable par le patient lui-meme. */
export async function documentDemandePourPatient(userId: string, idDemande: string): Promise<string> {
  const d = await prisma.demandeAnalyse.findFirst({ where: { id: idDemande, patient: { idUtilisateur: userId } }, include: DEMANDE_INCLUDE });
  if (!d) throw new NotFoundError('Demande introuvable');
  return rendreBonExamen(versDemandeViewPatient(d));
}

// ── Pointage de presence (addendum du 2026-09-28, point 2) ───────────
//
// Le patient arrive avec ou sans rendez-vous ; l'assistante pointe son
// arrivee, voit avec quel medecin il a rendez-vous, et le redirige au moment
// opportun. C'est le seul geste de l'accueil qui touche au rendez-vous : il
// ne le cree pas et n'en change pas l'heure.

const PRESENCE_INCLUDE = {
  patient: { select: { id: true, utilisateur: { select: { prenom: true, nom: true, telephone: true } } } },
  // `bureau` : ce que l'agent lit au patient juste apres l'avoir pointe.
  medecin: {
    select: {
      id: true, prenom: true, nom: true, role: true,
      medecinProfile: { select: { bureau: true } },
    },
  },
  episode: { select: { id: true } },
} satisfies Prisma.RendezVousInclude;

type PresenceRow = Prisma.RendezVousGetPayload<{ include: typeof PRESENCE_INCLUDE }>;

function versPresence(r: PresenceRow): PresenceDuJourView {
  return {
    idRendezVous: r.id,
    prevuLe: r.prevuLe.toISOString(),
    statut: r.statut,
    arriveeLe: r.arriveeLe?.toISOString() ?? null,
    patient: {
      id: r.patient.id,
      prenom: r.patient.utilisateur.prenom,
      nom: r.patient.utilisateur.nom,
      telephone: r.patient.utilisateur.telephone,
    },
    medecin: r.medecin
      ? {
          id: r.medecin.id,
          prenom: r.medecin.prenom,
          nom: r.medecin.nom,
          role: r.medecin.role,
          // Souvent nul : l'ecran n'affiche alors rien plutot qu'un tiret.
          bureau: r.medecin.medecinProfile?.bureau ?? null,
        }
      : null,
    idEpisode: r.episode?.id ?? null,
    mode: r.mode,
  };
}

/** Les patients attendus aujourd'hui dans cette structure. */
export async function presencesDuJour(user: JwtPayload, jour?: string): Promise<PresenceDuJourView[]> {
  const idStructure = await structureDe(user);

  const base = jour ? new Date(jour) : new Date();
  if (Number.isNaN(base.getTime())) throw new ValidationError('Date invalide');
  const debut = new Date(base); debut.setHours(0, 0, 0, 0);
  const fin = new Date(base); fin.setHours(23, 59, 59, 999);

  const rdvs = await prisma.rendezVous.findMany({
    where: {
      episode: { idStructure },
      statut: { not: 'ANNULE' },
      prevuLe: { gte: debut, lte: fin },
    },
    include: PRESENCE_INCLUDE,
    orderBy: { prevuLe: 'asc' },
    take: 200,
  });
  return rdvs.map(versPresence);
}

/** L'assistante pointe l'arrivee : c'est la que l'attente commence. */
export async function pointerPresence(user: JwtPayload, idRendezVous: string): Promise<PresenceDuJourView> {
  const idStructure = await structureDe(user);

  const rdv = await prisma.rendezVous.findFirst({
    where: { id: idRendezVous, episode: { idStructure } },
    select: { id: true, statut: true, mode: true, idMedecin: true, idEpisode: true, patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } } },
  });
  if (!rdv) throw new NotFoundError('Rendez-vous introuvable');
  if (rdv.statut === 'ANNULE') throw new ConflictError('Ce rendez-vous est annule');
  // Lot T3 : le patient d'une seance en ligne n'arrive pas au comptoir. Il
  // entre dans la salle d'attente, et l'accueil confirme depuis l'onglet
  // Teleconsultations.
  if (rdv.mode === 'EN_LIGNE') {
    throw new ConflictError("Une seance en ligne se confirme depuis l'onglet Teleconsultations");
  }

  const maintenant = new Date();
  // Attribution atomique : deux agents qui pointent en meme temps donnent un
  // gagnant et un perdant, jamais deux notifications au medecin.
  const prise = await prisma.rendezVous.updateMany({
    where: { id: idRendezVous, statut: 'PLANIFIE' },
    data: { statut: 'PRESENT', arriveeLe: maintenant, idPointePar: user.userId },
  });
  if (prise.count === 0) throw new ConflictError('Ce patient est deja pointe');

  // Le medecin doit savoir que son patient attend, sinon le pointage ne sert
  // a rien : l'assistante devrait aller le lui dire de vive voix.
  if (rdv.idMedecin) {
    await notifierSansBloquer({
      idUtilisateur: rdv.idMedecin,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Votre patient est arrivé',
      contenu: `${rdv.patient.utilisateur.prenom} ${rdv.patient.utilisateur.nom} attend à l'accueil.`,
      lienAction: '/medecin/agenda',
      metadonnees: { idRendezVous, idEpisode: rdv.idEpisode },
    });
  }

  // La file du medecin se met a jour sans qu'il recharge sa page, et les
  // autres agents d'accueil voient le patient passer dans « arrives ».
  await diffuserRendezVous(idRendezVous);

  const maj = await prisma.rendezVous.findUniqueOrThrow({ where: { id: idRendezVous }, include: PRESENCE_INCLUDE });
  return versPresence(maj);
}

/**
 * Creer le dossier d'un patient depuis le comptoir (EF-03-01).
 *
 * **L'accueil ne quitte plus son espace pour la page publique d'inscription.**
 * Il y etait renvoye dans un nouvel onglet, avec un formulaire concu pour
 * quelqu'un qui s'inscrit seul chez lui — et il perdait le fil de l'admission
 * en cours.
 *
 * **Le mot de passe est genere, pas invente par l'agent.** Un agent qui
 * choisirait le mot de passe du patient le connaitrait ; il est affiche une
 * seule fois pour etre remis, et le patient doit le changer a sa premiere
 * connexion (`doitChangerMotDePasse`), comme pour un agent de structure.
 *
 * Les antecedents (allergies, maladies chroniques, groupe sanguin) ne sont pas
 * demandes ici : au comptoir, on enregistre une identite. Le reste se recueille
 * en consultation, par quelqu'un dont c'est le metier.
 *
 * 2026-12-25 (A1 suite) : avec une adresse e-mail, les acces partent aussi par
 * courriel. `emailEnvoye` dit s'il est vraiment parti, pas s'il aurait du :
 * sinon l'agent croirait le patient servi et le mot de passe serait perdu. Le
 * laboratoire autonome cree aussi des dossiers, sans devenir la structure de
 * suivi du patient (`rattacher: false`) : on n'y est pas soigne.
 */
export async function creerPatientAuComptoir(
  user: JwtPayload,
  dto: {
    telephone: string; prenom: string; nom: string;
    dateNaissance: string; sexe: string; prefecture: string;
    sousPrefecture?: string; email?: string;
  },
  options: { rattacher?: boolean } = {},
): Promise<{ patient: { id: string; prenom: string; nom: string }; motDePasseTemporaire: string; emailEnvoye: boolean }> {
  const existant = await prisma.utilisateur.findUnique({
    where: { telephone: dto.telephone },
    select: { id: true, prenom: true, nom: true, role: true },
  });
  if (existant) {
    // On nomme la personne : l'agent saura s'il s'agit du bon dossier, au lieu
    // de recommencer sa recherche a l'aveugle.
    throw new ConflictError(
      `Ce numero appartient deja a ${existant.prenom} ${existant.nom}. Cherchez-le dans la liste.`,
    );
  }

  const motDePasseTemporaire = genererMotDePasseTemp();
  const motDePasseHash = await hashPassword(motDePasseTemporaire);
  const idStructure = await structureDe(user);
  const rattacher = options.rattacher ?? true;

  const patient = await prisma.$transaction(async (tx) => {
    const u = await tx.utilisateur.create({
      data: {
        telephone: dto.telephone,
        email: dto.email?.trim() || null,
        motDePasseHash,
        prenom: dto.prenom.trim(),
        nom: dto.nom.trim(),
        role: 'PATIENT',
        doitChangerMotDePasse: true,
      },
      select: { id: true, prenom: true, nom: true },
    });

    const p = await tx.patientProfile.create({
      data: {
        idUtilisateur: u.id,
        dateNaissance: new Date(dto.dateNaissance),
        sexe: dto.sexe,
        prefecture: dto.prefecture.trim(),
        sousPrefecture: dto.sousPrefecture?.trim() || null,
        // Le patient est rattache a la structure qui l'enregistre : c'est la
        // qu'il sera suivi, et c'est ce qui ouvre l'episode de soins.
        idStructurePreferee: rattacher ? idStructure : null,
      },
      select: { id: true },
    });

    await initialiserConsentementsParDefaut(tx, p.id, u.id);
    return { id: p.id, prenom: u.prenom, nom: u.nom };
  });

  logger.info('[ADMISSION] dossier patient cree au comptoir', {
    idPatient: patient.id, parQui: user.userId,
  });

  let emailEnvoye = false;
  const email = dto.email?.trim();
  if (email) {
    try {
      const structure = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { nom: true } });
      await envoyerIdentifiantsPatient({
        destinataire: email,
        prenomNom: `${patient.prenom} ${patient.nom}`,
        telephone: dto.telephone,
        motDePasseTemporaire,
        nomStructure: structure?.nom ?? '',
      });
      emailEnvoye = true;
    } catch (e) {
      // Le dossier est cree quand meme : l'ecran montre le mot de passe a remettre.
      logger.error('[ADMISSION] courriel des acces non envoye', { idPatient: patient.id, erreur: e instanceof Error ? e.message : String(e) });
    }
  }

  return { patient, motDePasseTemporaire, emailEnvoye };
}

/**
 * Un mot de passe temporaire dicte au comptoir.
 *
 * **Minuscules et chiffres seulement.** Il est lu a voix haute, parfois dans
 * le bruit, et retape sur un clavier de telephone : une majuscule ou un
 * caractere special y coute trois gestes et une faute de frappe. La securite
 * ne vient pas d'ici — elle vient du fait qu'il est temporaire et que le
 * patient doit le changer a sa premiere connexion.
 *
 * Sans `l`, `o`, `1` ni `0` : ces quatre-la se confondent a l'oral comme a
 * l'ecrit.
 */
export function genererMotDePasseTemp(): string {
  const lettres = 'abcdefghjkmnpqrstuvwxyz';
  const chiffres = '23456789';
  const bytes = randomBytes(8);
  let pwd = '';
  for (let i = 0; i < 4; i++) pwd += lettres[bytes[i]! % lettres.length];
  for (let i = 4; i < 8; i++) pwd += chiffres[bytes[i]! % chiffres.length];
  return pwd;
}
