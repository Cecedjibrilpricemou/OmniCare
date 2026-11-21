// src/services/message-sortant.service.ts
//
// Ce qui sort de la plateforme par SMS (EF-11-02).
//
// Un SMS voyage en clair, s'affiche sur un ecran verrouille et reste dans un
// telephone souvent partage. Le cahier des charges est donc categorique :
// **aucun contenu medical dans un message sortant**. Le detail se lit dans
// l'espace du patient, apres authentification.
//
// Le 2026-10-02, le code violait cette regle a cinq endroits : « des analyses
// vous attendent », « prelevement prevu », « vos resultats d'analyses sont
// disponibles », « votre vaccination X est due », « RESULTAT CRITIQUE ». Ce
// n'etait pas une fonctionnalite manquante mais un defaut en service.
//
// Deux parties ici :
//
//   1. des **constructeurs** de messages neutres, un par situation ;
//   2. un **garde-fou au point de sortie** — `envoyerSmsSimule` l'applique,
//      donc un appel oublie ne peut pas fuir. Mettre le controle a chaque
//      appel aurait laisse passer le prochain site ajoute.
import { logger } from '../config/logger';

/** P9 : la langue des messages sortants. */
export type Langue = 'fr' | 'en';

/** La langue d'un compte ; le francais pour tout ce qui n'est pas « en ». */
export function langueDe(u?: { langue?: string | null } | null): Langue {
  return u?.langue === 'en' ? 'en' : 'fr';
}

/**
 * Une date de rendez-vous ou d'echeance, dans la langue du destinataire et a
 * l'heure de la Guinee : « 12 novembre a 10:30 » ou « 12 November at 10:30 ».
 */
export function formaterQuand(date: Date, langue: Langue = 'fr', avecHeure = true): string {
  return date.toLocaleString(langue === 'en' ? 'en-GB' : 'fr-FR', {
    day: 'numeric',
    month: 'long',
    ...(avecHeure ? { hour: '2-digit', minute: '2-digit' } : {}),
    timeZone: 'Africa/Conakry',
  });
}

/**
 * Le vocabulaire de soin qui ne doit jamais partir.
 *
 * Ce sont des **actes et des donnees de sante**, pas des types de lieu : le
 * nom d'un etablissement peut figurer dans un rappel de rendez-vous, le
 * patient devant savoir ou se presenter. Voir la note sur le risque residuel
 * en fin de fichier.
 */
const MOTS_INTERDITS = [
  'analyse', 'analyses',
  'prelevement', 'prelevements',
  'resultat', 'resultats',
  'ordonnance', 'ordonnances',
  'prescription',
  'diagnostic',
  'vaccin', 'vaccins', 'vaccination',
  'traitement',
  'medicament', 'medicaments',
  'posologie',
  'symptome', 'symptomes',
  'maladie', 'maladies',
  'allergie', 'allergies',
  'pathologie',
  'grossesse',
  'depistage',
  'serologie',
  'glycemie',
  // P9 : les memes, en anglais. « prescription » et « vaccination » sont
  // deja la : le mot est le meme.
  'analysis', 'analyses',
  'result', 'results',
  'sample', 'samples',
  'diagnosis',
  'vaccine', 'vaccines',
  'treatment',
  'medication', 'medications', 'medicine', 'medicines',
  'dosage',
  'symptom', 'symptoms',
  'disease', 'diseases',
  'allergy', 'allergies',
  'pathology',
  'pregnancy',
  'screening',
  'serology',
  'glucose',
] as const;

/** Sans accents ni casse : « Résultat » et « resultat » sont le meme mot. */
function normaliser(v: string): string {
  return v
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * Le mot interdit trouve dans ce message, s'il y en a un.
 *
 * La comparaison se fait sur des mots entiers : « analyse » ne doit pas
 * declencher sur « analyser » par hasard, mais surtout « resultat » ne doit
 * pas passer parce qu'il est colle a une ponctuation.
 */
export function motInterditDans(message: string): string | null {
  const mots = new Set(normaliser(message).split(/[^a-z0-9]+/).filter(Boolean));
  for (const interdit of MOTS_INTERDITS) {
    if (mots.has(interdit)) return interdit;
  }
  return null;
}

/**
 * Ce qu'on envoie quand un message n'a pas passe le controle. Toujours
 * actionnable : le patient sait qu'il doit se connecter, sans savoir pourquoi
 * depuis son ecran verrouille.
 */
export function messageDeRepli(nomCourt: string, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `${nomCourt}: information is waiting in your account. Please sign in.`
    : `${nomCourt}: une information vous attend dans votre espace. Connectez-vous.`;
}

/**
 * Le garde-fou, applique au point de sortie.
 *
 * Hors production il **leve** : un message fautif doit casser un test ou une
 * execution locale, la ou la correction coute peu. En production il remplace
 * et journalise en erreur : ne rien envoyer priverait le patient d'une
 * information qu'il attend, et envoyer le message fautif violerait EF-11-02.
 */
export function neutraliser(message: string, nomCourt = 'KENEYA'): string {
  const interdit = motInterditDans(message);
  if (!interdit) return message;

  if (process.env['NODE_ENV'] !== 'production') {
    throw new Error(
      `Message sortant non neutre (EF-11-02) : le mot « ${interdit} » ne doit pas quitter la plateforme. ` +
        `Utilisez un constructeur de message-sortant.service. Message refuse : « ${message} »`
    );
  }

  logger.error('[SMS] message non neutre remplace (EF-11-02)', { interdit });
  return messageDeRepli(nomCourt);
}

// ── Les constructeurs ────────────────────────────────────────────────
//
// Chacun dit ce qu'il ne doit pas contenir. Ils sont testes un par un.
//
// P9 : chacun prend la langue du destinataire, en dernier parametre, le
// francais par defaut. Un compte sans choix, ou un numero inconnu, recoit
// du francais.

/**
 * Quelque chose attend le patient dans son espace : des analyses prescrites,
 * un prelevement a venir, des resultats liberes. Le SMS ne dit jamais quoi.
 */
export function messagePatientInformation(nomCourt: string, langue: Langue = 'fr'): string {
  return messageDeRepli(nomCourt, langue);
}

/**
 * P9 : une notification importante est restee non lue dans l'application.
 * Le SMS dit qu'il faut aller voir, jamais quoi.
 */
export function messageNotificationEnAttente(nomCourt: string, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `${nomCourt}: an important message is waiting in your account. Please sign in to read it.`
    : `${nomCourt}: un message important vous attend dans votre espace. Connectez-vous pour le lire.`;
}

/**
 * Rappel de rendez-vous.
 *
 * La date, l'heure et le lieu restent : le patient doit pouvoir se presenter.
 * Ce qui disparait est le **motif** — un rendez-vous n'est pas un diagnostic.
 */
export function messageRendezVous(nomCourt: string, quand: string, lieu?: string, langue: Langue = 'fr'): string {
  // Le nom de l'etablissement vient de la base : « Centre de traitement X »
  // ou « Laboratoire Cece » revelent la nature du soin, et aucun filtre de
  // vocabulaire ne peut le deviner a l'avance. On le laisse passer le meme
  // controle que le reste : s'il est revelateur, le lieu disparait et le
  // patient le retrouve dans son espace. Un rendez-vous sans lieu reste
  // utile ; un diagnostic annonce par SMS, non.
  const lieuSur = lieu && motInterditDans(lieu) === null ? lieu : null;
  if (langue === 'en') {
    if (lieuSur) return `${nomCourt}: appointment on ${quand} at ${lieuSur}.`;
    return lieu
      ? `${nomCourt}: appointment on ${quand}. Place and details in your account.`
      : `${nomCourt}: appointment on ${quand}.`;
  }
  if (lieuSur) return `${nomCourt}: rendez-vous le ${quand} a ${lieuSur}.`;
  return lieu
    ? `${nomCourt}: rendez-vous le ${quand}. Lieu et details dans votre espace.`
    : `${nomCourt}: rendez-vous le ${quand}.`;
}

/**
 * Une demarche du patient a abouti ou non — un transfert accepte, par
 * exemple. On dit l'issue et le lieu, jamais la raison du soin.
 */
export function messageDemarche(nomCourt: string, aboutie: boolean, lieu: string, langue: Langue = 'fr'): string {
  if (langue === 'en') {
    return aboutie
      ? `${nomCourt}: your request to ${lieu} has been accepted. Please come with your QR code.`
      : `${nomCourt}: your request to ${lieu} was not successful. Details in your account.`;
  }
  return aboutie
    ? `${nomCourt}: votre demarche vers ${lieu} est acceptee. Presentez-vous avec votre QR code.`
    : `${nomCourt}: votre demarche vers ${lieu} n'a pas abouti. Details dans votre espace.`;
}

/**
 * Un professionnel doit agir sans delai sur un dossier.
 *
 * Le numero de demande est **opaque** : il n'apprend rien a qui lit par-dessus
 * l'epaule, et suffit au destinataire pour retrouver le dossier.
 */
export function messageProfessionnelUrgent(nomCourt: string, numero: string, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `${nomCourt}: request ${numero} requires your immediate attention. Please sign in.`
    : `${nomCourt}: la demande ${numero} requiert votre attention immediate. Connectez-vous.`;
}

/** Un professionnel doit intervenir, sans urgence vitale. */
export function messageProfessionnelIntervention(nomCourt: string, numero: string, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `${nomCourt}: request ${numero} requires action. Please sign in.`
    : `${nomCourt}: la demande ${numero} requiert une intervention. Connectez-vous.`;
}

/**
 * Alerte de stock a un agent.
 *
 * Le produit n'est pas nomme. Ce n'est pas une donnee de patient, mais la
 * regle est la meme pour tous les messages sortants, et l'agent se connecte
 * de toute facon pour reapprovisionner.
 */
export function messageStockCritique(nomCourt: string, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `${nomCourt} ALERT: a product in your stock is below its threshold. Please sign in.`
    : `${nomCourt} ALERTE: un produit de votre stock est sous son seuil. Connectez-vous.`;
}

/**
 * Un rappel a echeance — une vaccination due, par exemple.
 *
 * L'echeance et l'invitation a contacter son agent suffisent a declencher
 * l'action. Nommer l'acte reviendrait a annoncer un statut vaccinal par SMS.
 */
export function messageEcheance(nomCourt: string, quand: string, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `${nomCourt}: a reminder concerns you, due on ${quand}. Contact your agent or check your account.`
    : `${nomCourt}: un rappel vous concerne, echeance le ${quand}. Contactez votre agent ou consultez votre espace.`;
}

/**
 * P9 : le code envoye au nouveau numero, pour en confirmer le changement.
 * Securite : il part toujours (voir telephone.service).
 */
export function messageCodeChangementNumero(code: string, minutes: number, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `Your phone number change code: ${code}. Valid for ${minutes} minutes. Do not share it with anyone.`
    : `Votre code de changement de numero : ${code}. Valable ${minutes} minutes. Ne le communiquez a personne.`;
}

/** P9 : l'ancien numero est prevenu qu'il vient d'etre remplace. */
export function messageNumeroRemplace(nouveauMasque: string, langue: Langue = 'fr'): string {
  return langue === 'en'
    ? `The phone number of your account has just been replaced by ${nouveauMasque}. If this was not you, contact your health facility.`
    : `Le numero de votre compte vient d'etre remplace par ${nouveauMasque}. Si ce n'est pas vous, contactez votre structure de sante.`;
}

// ── Risque residuel, assume et consigne ──────────────────────────────
//
// Un rappel de rendez-vous nomme l'etablissement. Si cet etablissement
// s'appelle « Laboratoire Cece » ou « Centre de traitement X », son nom
// revele la nature du soin — et aucun filtre de vocabulaire ne peut le
// rattraper, puisque le nom vient de la base.
//
// La correction propre est un **libelle public neutre** par structure, choisi
// a l'enregistrement et utilise dans les messages sortants. Elle releve de
// l'administration des referentiels (P11) et n'est pas faite.
