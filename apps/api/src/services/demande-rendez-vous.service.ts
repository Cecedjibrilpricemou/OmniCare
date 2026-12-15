// src/services/demande-rendez-vous.service.ts
//
// Prise de rendez-vous a distance (addendum du 2026-09-28, point 6).
//
// Le patient fait sa demande depuis chez lui ; un medecin l'accepte en fixant
// un creneau, ce qui ouvre l'episode de la visite. Trois metiers, trois
// gestes, et aucun ne deborde sur l'autre :
//
//   patient   -> demande, et peut se raviser
//   accueil   -> oriente celles que personne ne vise (son metier, le seul
//                qu'il garde sur ce circuit)
//   medecin   -> accepte en fixant l'heure, ou refuse avec un motif
//
// La demande n'ouvre pas d'episode : un episode est une visite, et une demande
// n'en est pas encore une. Elle le devient a l'acceptation, pas avant — sinon
// la file de l'hopital se remplirait de visites qui n'auront jamais lieu.
import { Prisma } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { formaterQuand, langueDe } from './message-sortant.service';
import { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { prochainNumero } from './numero.service';
import { notifierSansBloquer } from './notification.service';
import { prevenirStructure } from './notifications-structure.service';
import { envoyerCourrielRendezVousCabinet } from './email.service';
import { logger } from '../config/logger';
import { demanderAccesDossier } from './acces-dossier.service';
import type {
  DemandeRendezVousView,
  CreerDemandeRendezVousDto,
  AccepterDemandeRendezVousDto,
  SeanceTeleconsultationView,
} from '@baobaoheath/shared-types';
import { ROLES_PRATICIENS, nomDuPraticien } from '../utils/praticien.util';
import { preparationPourDemande, vuePreparation } from './teleconsultation.service';
import { consultationChoisie, exigerProposee } from './regles-teleconsultation.service';
import { CHAMPS_DECLARES_PATIENT, CHAMPS_SEANCE, SELECTION_FACTURE_SEANCE, vueSeance as vueSeanceCommune } from './seance-teleconsultation';

/**
 * Les structures ou l'on peut etre recu en consultation.
 *
 * Une pharmacie, un laboratoire et une compagnie d'assurance n'en sont pas —
 * et la liste proposee au patient les contenait toutes.
 */
const TYPES_DE_SOIN = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'] as const;

export const DEMANDE_INCLUDE = {
  patient: {
    select: {
      id: true, dateNaissance: true, sexe: true,
      utilisateur: { select: { prenom: true, nom: true, telephone: true } },
    },
  },
  structure: { select: { id: true, nom: true, prefecture: true } },
  // `bureau` : ou le patient devra se rendre. Souvent nul.
  medecin: {
    select: {
      id: true, prenom: true, nom: true, role: true,
      medecinProfile: { select: { bureau: true } },
    },
  },
  episode: {
    select: {
      id: true, numero: true,
      // Lot T2 : la seance en ligne fixee, et ce qui reste a payer.
      rendezVous: {
        where: { mode: 'EN_LIGNE' },
        select: {
          ...CHAMPS_SEANCE,
          medecin: { select: { id: true, prenom: true, nom: true, role: true } },
        },
        orderBy: { creeLe: 'desc' },
        take: 1,
      },
      factureVisite: { select: SELECTION_FACTURE_SEANCE },
    },
  },
  // Lot T1 : les reponses d'une demande en ligne, et la version acceptee.
  preparation: { include: { texteConsentement: { select: { version: true } } } },
  // Lot T7 : la consultation choisie par le patient.
  acteEnLigne: { select: { libelle: true } },
} satisfies Prisma.DemandeRendezVousInclude;

type DemandeRow = Prisma.DemandeRendezVousGetPayload<{ include: typeof DEMANDE_INCLUDE }>;

/** Lot T2 : la seance en ligne d'une demande acceptee, prix fige compris. */
function vueSeance(episode: DemandeRow['episode']): SeanceTeleconsultationView | null {
  const rdv = episode?.rendezVous[0];
  if (!episode || !rdv || !rdv.medecin) return null;
  return vueSeanceCommune({ ...rdv, medecin: rdv.medecin }, episode.factureVisite);
}

export function versVue(d: DemandeRow): DemandeRendezVousView {
  return {
    id: d.id,
    motif: d.motif,
    statut: d.statut,
    creeLe: d.creeLe.toISOString(),
    traiteeLe: d.traiteeLe?.toISOString() ?? null,
    motifRefus: d.motifRefus,
    patient: {
      id: d.patient.id,
      prenom: d.patient.utilisateur.prenom,
      nom: d.patient.utilisateur.nom,
      dateNaissance: d.patient.dateNaissance.toISOString(),
      sexe: d.patient.sexe,
      telephone: d.patient.utilisateur.telephone,
    },
    structure: d.structure,
    medecin: d.medecin
      ? {
          id: d.medecin.id,
          prenom: d.medecin.prenom,
          nom: d.medecin.nom,
          role: d.medecin.role,
          bureau: d.medecin.medecinProfile?.bureau ?? null,
        }
      : null,
    idEpisode: d.episode?.id ?? null,
    numeroEpisode: d.episode?.numero ?? null,
    mode: d.mode,
    preparation: d.preparation ? vuePreparation(d.preparation) : null,
    consultationEnLigne: d.acteEnLigne && d.prixEnLigneGnf !== null
      ? { libelle: d.acteEnLigne.libelle, prixGnf: d.prixEnLigneGnf }
      : null,
    seance: vueSeance(d.episode),
  };
}

/**
 * Une demande en ligne ne s'oriente ni ne s'accepte ici : elle se traite
 * depuis l'onglet « Teleconsultations » de l'accueil (lot T2). L'accepter ici
 * creerait un rendez-vous au cabinet, que le patient n'a pas demande.
 */
function refuserSiEnLigne(mode: string | undefined): void {
  if (mode === 'EN_LIGNE') {
    throw new ConflictError("Les demandes de consultation en ligne se traitent depuis l'onglet Teleconsultations");
  }
}

/** Le profil patient de l'utilisateur connecte. */
async function patientDe(userId: string): Promise<{ id: string; idStructurePreferee: string | null }> {
  const p = await prisma.patientProfile.findUnique({
    where: { idUtilisateur: userId },
    select: { id: true, idStructurePreferee: true },
  });
  if (!p) throw new ForbiddenError('Aucun dossier patient rattache a votre compte');
  return p;
}

export async function structureDuProfessionnel(userId: string): Promise<string> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: userId },
    select: { idStructure: true, medecinProfile: { select: { idStructure: true } } },
  });
  const id = u?.idStructure ?? u?.medecinProfile?.idStructure;
  if (!id) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return id;
}

// ── Cote patient ─────────────────────────────────────────────────────

export async function creerDemande(userId: string, dto: CreerDemandeRendezVousDto): Promise<DemandeRendezVousView> {
  const patient = await patientDe(userId);
  const enLigne = dto.mode === 'EN_LIGNE';

  // Lot T1 : en ligne, tout est verifie avant d'ecrire quoi que ce soit.
  // Le schema exige deja les trois champs ; le service ne s'y fie pas seul.
  let preparation: Awaited<ReturnType<typeof preparationPourDemande>> | null = null;
  if (enLigne) {
    if (dto.aucunSigneUrgence !== true || !dto.preparation || !dto.idTexteConsentement) {
      throw new ValidationError('Demande en ligne incomplete');
    }
    preparation = await preparationPourDemande(userId, dto.preparation, dto.idTexteConsentement);
  }
  // En ligne, c'est l'accueil qui choisira le medecin (lot T2) : le medecin
  // souhaite n'est pas retenu.
  const idMedecinSouhaite = enLigne ? undefined : dto.idMedecin;

  const idStructure = dto.idStructure ?? patient.idStructurePreferee;
  if (!idStructure) throw new ValidationError('Choisissez un etablissement');

  const structure = await prisma.structureSante.findFirst({
    // **Le type est verifie ici, pas seulement dans la liste deroulante.**
    // Filtrer l'affichage ne protege rien : l'identifiant d'une pharmacie
    // reste un identifiant valide, et la demande serait acceptee.
    where: { id: idStructure, estActive: true, type: { in: [...TYPES_DE_SOIN] } },
    select: { id: true, nom: true },
  });
  if (!structure) {
    throw new ValidationError(
      "Etablissement introuvable, inactif, ou ne recevant pas de consultation.",
    );
  }
  // Lot T2 : en ligne, seulement dans un etablissement qui la propose.
  // Lot T7 : et pour une consultation qu'il propose ; son prix est retenu.
  let choix: { id: string; prixGnf: number } | null = null;
  if (enLigne) {
    await exigerProposee(idStructure);
    if (!dto.idActeEnLigne) throw new ValidationError('Choisissez votre consultation');
    choix = await consultationChoisie(idStructure, dto.idActeEnLigne);
  }

  // Le medecin souhaite, s'il y en a un, doit appartenir a cet etablissement :
  // sinon la demande partirait vers quelqu'un qui n'y consulte pas.
  if (idMedecinSouhaite) {
    const m = await prisma.utilisateur.findFirst({
      where: {
        id: idMedecinSouhaite, role: { in: [...ROLES_PRATICIENS] }, estActif: true,
        OR: [{ idStructure }, { medecinProfile: { idStructure } }],
      },
      select: { id: true },
    });
    if (!m) throw new ValidationError('Ce medecin n exerce pas dans cet etablissement');
  }

  // Une seule demande en attente a la fois : sans cela, un patient inquiet en
  // depose plusieurs et occupe la file pour rien.
  const dejaEnAttente = await prisma.demandeRendezVous.findFirst({
    where: { idPatient: patient.id, statut: 'EN_ATTENTE' },
    select: { id: true },
  });
  if (dejaEnAttente) throw new ConflictError('Vous avez deja une demande en attente de reponse');

  const creee = await prisma.demandeRendezVous.create({
    data: {
      idPatient: patient.id,
      idStructure,
      idMedecin: idMedecinSouhaite ?? null,
      motif: dto.motif.trim(),
      mode: enLigne ? 'EN_LIGNE' : 'CABINET',
      ...(preparation && { preparation: { create: preparation } }),
      ...(choix && { idActeEnLigne: choix.id, prixEnLigneGnf: choix.prixGnf }),
    },
    include: DEMANDE_INCLUDE,
  });

  // Prevenir qui de droit, sinon la demande dort.
  if (idMedecinSouhaite) {
    await notifierSansBloquer({
      idUtilisateur: idMedecinSouhaite,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Demande de rendez-vous',
      contenu: `${creee.patient.utilisateur.prenom} ${creee.patient.utilisateur.nom} demande un rendez-vous.`,
      lienAction: '/medecin/demandes',
      metadonnees: { idDemande: creee.id },
    });
  } else {
    // Personne n'est vise : c'est l'accueil qui oriente.
    const agents = await prisma.utilisateur.findMany({
      where: { idStructure, role: 'AGENT_ACCUEIL', estActif: true },
      select: { id: true },
      take: 5,
    });
    for (const a of agents) {
      await notifierSansBloquer({
        idUtilisateur: a.id,
        type: 'RAPPEL_RENDEZ_VOUS',
        titre: enLigne ? 'Demande de consultation en ligne' : 'Demande de rendez-vous a orienter',
        contenu: enLigne
          ? `${creee.patient.utilisateur.prenom} ${creee.patient.utilisateur.nom} demande une consultation en ligne.`
          : `${creee.patient.utilisateur.prenom} ${creee.patient.utilisateur.nom} demande un rendez-vous, sans medecin designe.`,
        lienAction: enLigne ? '/hopital/teleconsultations' : '/hopital/demandes',
        metadonnees: { idDemande: creee.id },
      });
    }
  }

  // Lot B des parametres (2026-12-15) : la structure, par courriel, si son
  // responsable l'a demande. Ni le nom du patient, ni son motif.
  await prevenirStructure(idStructure, 'demandesRendezVous', {
    sujet: 'Nouvelle demande de rendez-vous',
    titre: 'Une demande de rendez-vous est arrivée',
    lignes: [enLigne
      ? 'Une demande de consultation en ligne attend une réponse.'
      : idMedecinSouhaite
        ? 'Une demande de rendez-vous au cabinet a été adressée à un de vos médecins.'
        : "Une demande de rendez-vous au cabinet attend d'être orientée par votre accueil."],
    chemin: enLigne ? '/hopital/teleconsultations' : '/hopital/demandes',
    libelleLien: 'Voir les demandes',
  });

  return versVue(creee);
}

export async function mesDemandes(userId: string): Promise<DemandeRendezVousView[]> {
  const patient = await patientDe(userId);
  const rows = await prisma.demandeRendezVous.findMany({
    where: { idPatient: patient.id },
    include: DEMANDE_INCLUDE,
    orderBy: { creeLe: 'desc' },
    take: 50,
  });
  return avecDeclarations(rows.map(versVue));
}

/**
 * Lot T4 : la temperature et le poids que le patient a declares pour sa
 * seance. Des donnees medicales : ajoutees ici, pour lui seul, et jamais
 * dans versVue, que l'accueil et le medecin recoivent aussi.
 */
async function avecDeclarations(vues: DemandeRendezVousView[]): Promise<DemandeRendezVousView[]> {
  const ids = vues.flatMap((v) => (v.seance ? [v.seance.idRendezVous] : []));
  if (ids.length === 0) return vues;
  const lignes = await prisma.rendezVous.findMany({
    where: { id: { in: ids } },
    select: { id: true, ...CHAMPS_DECLARES_PATIENT },
  });
  const parId = new Map(lignes.map((l) => [l.id, l]));
  return vues.map((v) => {
    const d = v.seance ? parId.get(v.seance.idRendezVous) : undefined;
    return d && v.seance
      ? { ...v, seance: { ...v.seance, temperatureDeclaree: d.temperatureDeclaree, poidsDeclareKg: d.poidsDeclareKg } }
      : v;
  });
}

/** Le patient se ravise. Seule une demande encore en attente peut etre retiree. */
export async function annulerDemande(userId: string, idDemande: string): Promise<DemandeRendezVousView> {
  const patient = await patientDe(userId);
  const d = await prisma.demandeRendezVous.findFirst({
    where: { id: idDemande, idPatient: patient.id },
    select: { id: true, statut: true },
  });
  if (!d) throw new NotFoundError('Demande introuvable');
  if (d.statut !== 'EN_ATTENTE') throw new ConflictError('Cette demande a deja ete traitee');

  const maj = await prisma.demandeRendezVous.update({
    where: { id: idDemande },
    data: { statut: 'ANNULEE', traiteeLe: new Date() },
    include: DEMANDE_INCLUDE,
  });
  return versVue(maj);
}

// ── Cote accueil : orienter celles que personne ne vise ──────────────

export async function demandesAOrienter(user: JwtPayload): Promise<DemandeRendezVousView[]> {
  const idStructure = await structureDuProfessionnel(user.userId);
  const rows = await prisma.demandeRendezVous.findMany({
    // Celles qui visent deja un medecin ne le concernent pas : elles sont
    // dans la file de ce medecin.
    // Lot T2 : les demandes en ligne sont dans l'onglet Teleconsultations.
    where: { idStructure, statut: 'EN_ATTENTE', idMedecin: null, mode: 'CABINET' },
    include: DEMANDE_INCLUDE,
    // La plus ancienne d'abord : c'est le patient qui attend depuis le plus longtemps.
    orderBy: { creeLe: 'asc' },
    take: 100,
  });
  return rows.map(versVue);
}

export async function orienterDemande(user: JwtPayload, idDemande: string, idMedecin: string): Promise<DemandeRendezVousView> {
  const idStructure = await structureDuProfessionnel(user.userId);

  const d = await prisma.demandeRendezVous.findFirst({
    where: { id: idDemande, idStructure },
    include: {
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
      medecin: { select: { prenom: true, nom: true, role: true } },
    },
  });
  if (!d) throw new NotFoundError('Demande introuvable');
  if (d.statut !== 'EN_ATTENTE') throw new ConflictError('Cette demande a deja ete traitee');
  refuserSiEnLigne(d.mode);
  // Lot O2 (2026-12-05) : une demande deja orientee est dans la file de son
  // medecin ; on ne la confie pas a un second.
  if (d.medecin) throw new ConflictError(`Cette demande est deja orientee vers ${nomDuPraticien(d.medecin)}`);

  const medecin = await prisma.utilisateur.findFirst({
    where: {
      id: idMedecin, role: { in: [...ROLES_PRATICIENS] }, estActif: true,
      OR: [{ idStructure }, { medecinProfile: { idStructure } }],
    },
    select: { id: true },
  });
  if (!medecin) throw new ValidationError('Ce medecin n exerce pas dans votre etablissement');

  // Le verrou : deux agents qui orientent la meme demande en meme temps
  // donnent un gagnant et un perdant, jamais deux medecins.
  const pose = await prisma.demandeRendezVous.updateMany({
    where: { id: idDemande, statut: 'EN_ATTENTE', idMedecin: null },
    data: { idMedecin },
  });
  if (pose.count === 0) throw new ConflictError('Cette demande vient d etre orientee par quelqu un d autre');
  const maj = await prisma.demandeRendezVous.findUniqueOrThrow({ where: { id: idDemande }, include: DEMANDE_INCLUDE });

  await notifierSansBloquer({
    idUtilisateur: idMedecin,
    type: 'RAPPEL_RENDEZ_VOUS',
    titre: 'Demande de rendez-vous',
    contenu: `${d.patient.utilisateur.prenom} ${d.patient.utilisateur.nom} demande un rendez-vous. Fixez-lui un creneau.`,
    lienAction: '/medecin/demandes',
    metadonnees: { idDemande },
  });

  return versVue(maj);
}

/** La transaction du client Prisma etendu du projet. */
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * L'episode et le rendez-vous d'une demande acceptee, dans la transaction de
 * l'appelant, et la demande rattachee a sa visite.
 *
 * `idAuteur` ouvre la visite (le medecin au cabinet, l'accueil en ligne) ;
 * `idMedecin` en est responsable. `rendezVous` complete le rendez-vous (lot
 * T2 : le mode en ligne, la duree, les rappels deja couverts).
 */
export async function ouvrirVisite(
  tx: Tx,
  v: {
    idDemande: string; motif: string; idStructure: string; idPatient: string;
    idMedecin: string; idAuteur: string; prevuLe: Date;
    rendezVous?: Pick<Prisma.RendezVousUncheckedCreateInput, 'mode' | 'dureeMinutes' | 'rappel24h' | 'rappel1h' | 'delaiAnnulationHeures' | 'remboursementTardifPourcent'>;
  },
): Promise<{ idEpisode: string; idRendezVous: string }> {
  const numero = await prochainNumero('EP', tx);
  const episode = await tx.episodeSoins.create({
    data: {
      numero,
      motif: v.motif,
      statut: 'EN_COURS',
      idStructure: v.idStructure,
      idPatient: v.idPatient,
      idOuvertPar: v.idAuteur,
      idResponsable: v.idMedecin,
      // Lot O2 : la fiche garde le chemin des la premiere ligne.
      orientations: { create: { type: 'ORIENTEE', idMedecin: v.idMedecin, idAuteur: v.idAuteur } },
    },
  });

  const rdv = await tx.rendezVous.create({
    data: {
      idPatient: v.idPatient,
      idMedecin: v.idMedecin,
      idEpisode: episode.id,
      prevuLe: v.prevuLe,
      motif: v.motif,
      statut: 'PLANIFIE',
      ...v.rendezVous,
    },
    select: { id: true },
  });

  await tx.demandeRendezVous.update({
    where: { id: v.idDemande },
    data: { idEpisode: episode.id },
  });
  return { idEpisode: episode.id, idRendezVous: rdv.id };
}

// ── Cote medecin : accepter en fixant l'heure, ou refuser ────────────

export async function mesDemandesRecues(userId: string): Promise<DemandeRendezVousView[]> {
  const rows = await prisma.demandeRendezVous.findMany({
    where: { idMedecin: userId, statut: 'EN_ATTENTE' },
    include: DEMANDE_INCLUDE,
    orderBy: { creeLe: 'asc' },
    take: 100,
  });
  return rows.map(versVue);
}

/**
 * Accepter, c'est fixer l'heure — et c'est ce geste qui ouvre la visite.
 *
 * L'episode et le rendez-vous naissent ensemble, dans la meme transaction :
 * un episode sans rendez-vous laisserait un dossier ouvert que personne
 * n'attend, et un rendez-vous sans episode n'aurait rien ou se rattacher.
 */
export async function accepterDemande(
  userId: string,
  idDemande: string,
  dto: AccepterDemandeRendezVousDto
): Promise<DemandeRendezVousView> {
  const prevuLe = new Date(dto.prevuLe);
  if (Number.isNaN(prevuLe.getTime())) throw new ValidationError('Date de rendez-vous invalide');

  const d = await prisma.demandeRendezVous.findFirst({
    where: { id: idDemande, idMedecin: userId },
    include: {
      patient: { select: { id: true, utilisateur: { select: { prenom: true, nom: true } } } },
      structure: { select: { id: true, nom: true } },
    },
  });
  if (!d) throw new NotFoundError('Aucune demande de ce patient ne vous est adressee');
  if (d.statut !== 'EN_ATTENTE') throw new ConflictError('Cette demande a deja ete traitee');
  refuserSiEnLigne(d.mode);

  const maintenant = new Date();

  const cree = await prisma.$transaction(async (tx) => {
    // Attribution atomique : deux acceptations simultanees donnent un gagnant
    // et un perdant, jamais deux episodes pour une seule demande.
    const prise = await tx.demandeRendezVous.updateMany({
      where: { id: idDemande, statut: 'EN_ATTENTE' },
      data: { statut: 'ACCEPTEE', traiteeLe: maintenant, idTraitePar: userId },
    });
    if (prise.count === 0) throw new ConflictError('Cette demande vient d etre traitee');

    // La demande vient du patient : c'est le medecin qui l'ouvre en
    // l'acceptant, et il en est d'emblee responsable.
    return ouvrirVisite(tx, {
      idDemande, motif: d.motif, idStructure: d.structure.id, idPatient: d.patient.id,
      idMedecin: userId, idAuteur: userId, prevuLe,
    });
  });

  // L'historique, au-dela de cette visite, demande l'accord du patient.
  await demanderAccesDossier({ idPatient: d.patient.id, idMedecin: userId, ...cree, prevuLe });

  // Le patient apprend son heure : c'est la reponse qu'il attendait. Dans
  // son espace, et par e-mail s'il en a un. Jamais de SMS (regle du projet).
  const patientUser = await prisma.utilisateur.findFirst({
    where: { patientProfile: { id: d.patient.id } },
    select: { id: true, prenom: true, nom: true, email: true, langue: true },
  });
  if (patientUser) {
    const quand = prevuLe.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    let contenu = `Rendez-vous a ${d.structure.nom} le ${quand}. Presentez-vous a l'accueil.`;
    if (!patientUser.email) contenu += ' Ajoutez une adresse e-mail dans votre profil pour recevoir aussi ces messages par e-mail.';
    await notifierSansBloquer({
      idUtilisateur: patientUser.id,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Votre rendez-vous est fixe',
      contenu,
      lienAction: '/patient/parcours',
      metadonnees: { idDemande },
    });
    if (patientUser.email) {
      const medecin = await prisma.utilisateur.findUnique({
        where: { id: userId },
        select: { prenom: true, nom: true, role: true },
      });
      // Ni etablissement ni motif : le lieu est dans l'espace du patient.
      const langue = langueDe(patientUser);
      try {
        await envoyerCourrielRendezVousCabinet({
          destinataire: patientUser.email,
          prenomNom: `${patientUser.prenom} ${patientUser.nom}`,
          medecin: medecin ? nomDuPraticien(medecin) : '',
          quand: formaterQuand(prevuLe, langue),
          langue,
        });
      } catch (e) {
        // Le rendez-vous est pris : un courriel en echec ne l'annule pas.
        logger.error('[DEMANDE_RDV] courriel non envoye', { erreur: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  const maj = await prisma.demandeRendezVous.findUniqueOrThrow({ where: { id: idDemande }, include: DEMANDE_INCLUDE });
  return versVue(maj);
}

/** Refuser demande un motif : un refus sans explication est un mur. */
export async function refuserDemande(userId: string, idDemande: string, motif: string): Promise<DemandeRendezVousView> {
  const raison = motif.trim();
  if (raison.length < 5) throw new ValidationError('Indiquez un motif de refus');

  const d = await prisma.demandeRendezVous.findFirst({
    where: { id: idDemande, idMedecin: userId },
    select: { id: true, statut: true, idPatient: true, structure: { select: { nom: true } } },
  });
  if (!d) throw new NotFoundError('Aucune demande de ce patient ne vous est adressee');
  if (d.statut !== 'EN_ATTENTE') throw new ConflictError('Cette demande a deja ete traitee');

  const maj = await prisma.demandeRendezVous.update({
    where: { id: idDemande },
    data: { statut: 'REFUSEE', traiteeLe: new Date(), idTraitePar: userId, motifRefus: raison },
    include: DEMANDE_INCLUDE,
  });

  const patientUser = await prisma.utilisateur.findFirst({
    where: { patientProfile: { id: d.idPatient } },
    select: { id: true },
  });
  if (patientUser) {
    await notifierSansBloquer({
      idUtilisateur: patientUser.id,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Votre demande de rendez-vous',
      // Le motif est dans l'espace du patient, pas dans la notification : il
      // peut contenir un detail que rien ne doit sortir de la plateforme.
      contenu: `Votre demande a ${d.structure.nom} n'a pas pu aboutir. Le motif est dans votre espace.`,
      lienAction: '/patient/rendez-vous',
      metadonnees: { idDemande },
    });
  }

  return versVue(maj);
}
