import { z } from 'zod';
import {
  APPAREILS_TELECONSULTATION, CONNEXIONS_TELECONSULTATION, DELAI_ANNULATION_MAX_HEURES, DUREE_SEANCE_MAX, DUREE_SEANCE_MIN, MESSAGE_INTERNE_LONGUEUR_MAX, MESSAGE_STRUCTURE_LONGUEUR_MAX,
  PALETTES_STRUCTURE, PARTIES_DOSSIER, REPONSES_PEUT_MONTRER, RESULTATS_TEST_APPAREIL, SPECIALITES_MEDICALES,
} from '@baobaoheath/shared-types';
import {
  CategorieProduit, ConsentScope, MotifBrisDeGlace, NiveauIdentite, Role, StatutDemandeRgpd, TypeDemandeRgpd, TypePieceIdentite,
} from '../config/generated/client/client';
import { ADRESSE_HTTP, cheminTeleverse } from '../utils/chemin-media';
import { codeScanne } from '../utils/code-scanne';

const optionalEmail = z.string().email().optional().or(z.literal('').transform(() => undefined));
const phone = z.string().trim().min(6).max(30);
const id = z.string().trim().min(1);
/** Jeton opaque d'une carte d'assurance, tel que lu dans son QR. */
const jetonCarte = z.string().trim().min(20).max(128).regex(/^[A-Za-z0-9_-]+$/, 'Carte d’assurance illisible');
const positiveInt = z.coerce.number().int().positive();
const nonNegativeInt = z.coerce.number().int().min(0);

/**
 * Photo de profil : le chemin d'un avatar televerse, ou une adresse http(s).
 * Le chemin est ce que renvoie le televersement (voir utils/chemin-media).
 */
const photoProfil = z.string().trim().max(500).refine(
  (v) => cheminTeleverse('avatars').test(v) || ADRESSE_HTTP.test(v),
  'Photo invalide : téléversez une image',
);
/** Logo : vide, le chemin d'un logo televerse, ou une adresse http(s). */
const logoOuVide = z.string().trim().max(300).refine(
  (v) => v === '' || cheminTeleverse('logos').test(v) || ADRESSE_HTTP.test(v),
  'Logo invalide : téléversez une image',
);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const registerSchema = z.object({
  telephone: phone,
  email: optionalEmail,
  // S1b : 8 au moins ; le service refuse aussi les mots de passe courants.
  motDePasse: z.string().min(8).max(128),
  prenom: z.string().trim().min(1).max(80),
  nom: z.string().trim().min(1).max(80),
  // 2026-12-06 : demandes a l'inscription, plus jamais inventees par le serveur.
  // La date est verifiee en detail (pas de 30 fevrier, ni future, ni avant
  // 1900) par lireDateNaissance, la meme regle que pour l'accueil.
  dateNaissance: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de naissance attendue au format AAAA-MM-JJ.'),
  sexe: z.enum(['M', 'F']),
  prefecture: z.string().trim().min(1).max(80),
  roleOfficine: z.enum(['ADJOINT', 'PREPARATEUR', 'CAISSIER']).default('ADJOINT'),
}).strict();

/**
 * 2026-12-30 : la fin d'une inscription par Google. Le reste du formulaire
 * d'inscription, sans e-mail (celui de Google) ni mot de passe (aucun).
 */
export const inscriptionGoogleSchema = registerSchema.pick({
  telephone: true, prenom: true, nom: true, dateNaissance: true, sexe: true, prefecture: true,
}).strict();

export const loginSchema = z.object({
  identifiant: z.string().trim().min(3).max(120),
  motDePasse: z.string().min(1).max(128),
}).strict();

export const verifyLoginOtpSchema = z.object({
  email: z.string().trim().email(),
  // S1d : 6 chiffres (courriel ou application), ou un code de secours « K7QM-3XPA ».
  code: z.string().trim().regex(/^(\d{6}|[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4})$/, 'Le code doit contenir 6 chiffres, ou être un code de secours'),
}).strict();

/** S1d : le code a 6 chiffres affiche par l'application d'authentification. */
export const codeApplicationSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Le code doit contenir 6 chiffres'),
}).strict();

/**
 * 2026-12-28 : l'interrupteur du super admin (Parametres > Securite). Le code
 * de l'application seulement, pas un code de secours : le journal garde le
 * corps de la requete, et un code a 6 chiffres deja servi n'ouvre plus rien.
 */
export const modifierSecuriteConnexionSchema = z.object({
  codeApplicationStructures: z.boolean(),
  motDePasse: z.string().min(1, 'Tapez votre mot de passe').max(128),
  code: z.string().trim().regex(/^\d{6}$/, 'Le code doit contenir 6 chiffres'),
}).strict();

/** 2026-12-28 : l'administrateur de structure, pour son personnel ; memes regles. */
export const modifierSecuriteConnexionStructureSchema = z.object({
  actif: z.boolean(),
  motDePasse: z.string().min(1, 'Tapez votre mot de passe').max(128),
  code: z.string().trim().regex(/^\d{6}$/, 'Le code doit contenir 6 chiffres'),
}).strict();

/** S1d : telephone perdu ; le motif reste au journal, comme pour une suspension. */
export const reinitialiserCodeApplicationSchema = z.object({
  motif: z.string().trim().min(10, 'Expliquez en quelques mots (10 caractères au moins)').max(500),
}).strict();

export const refreshSchema = z.object({
  refreshToken: z.string().min(10).optional(),
}).strict();

export const changePasswordSchema = z.object({
  ancienMotDePasse: z.string().min(1).max(128).optional(),
  nouveauMotDePasse: z.string().min(8).max(128),
}).strict();

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email(),
}).strict();

// Mot de passe oublie : le code a 6 chiffres recu par courriel.
export const verifierCodeResetSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/),
}).strict();

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(64).max(64),
  nouveauMotDePasse: z.string().min(8).max(128),
}).strict();

export const updateProfileSchema = z.object({
  prenom: z.string().trim().min(1).max(80).optional(),
  nom: z.string().trim().min(1).max(80).optional(),
  email: optionalEmail,
  telephone: phone.optional(),
  photoUrl: photoProfil.optional(),
}).strict();

// Changement de numero : mot de passe actuel, puis code envoye a l'adresse e-mail du compte (A4).
export const demanderChangementTelephoneSchema = z.object({
  nouveauTelephone: phone,
  motDePasse: z.string().min(1).max(128),
}).strict();

export const confirmerChangementTelephoneSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Code a six chiffres'),
}).strict();

export const createPatientSchema = z.object({
  telephone: phone,
  motDePasse: z.string().min(8).max(128),
  prenom: z.string().trim().min(1).max(80),
  nom: z.string().trim().min(1).max(80),
  dateNaissance: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Date invalide'),
  sexe: z.string().trim().min(1).max(20),
  prefecture: z.string().trim().min(1).max(80),
  sousPrefecture: z.string().trim().max(80).optional(),
  village: z.string().trim().max(120).optional(),
  groupeSanguin: z.string().trim().max(5).optional(),
  allergies: z.array(z.string().trim().min(1).max(80)).optional(),
  maladiesChroniques: z.array(z.string().trim().min(1).max(80)).optional(),
  urgenceNom: z.string().trim().max(120).optional(),
  urgenceTelephone: phone.optional(),
}).strict();

/** 2026-12-06 : le patient complete une fois sa date de naissance et son sexe. */
export const completerIdentiteSchema = z.object({
  dateNaissance: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de naissance attendue au format AAAA-MM-JJ.'),
  sexe: z.enum(['M', 'F']),
}).strict();

export const updatePatientSchema = createPatientSchema
  .omit({ telephone: true, motDePasse: true, dateNaissance: true, sexe: true, prefecture: true })
  .extend({
    langue: z.string().trim().min(2).max(10).optional(),
    photoUrl: photoProfil.optional(),
    // Une chaine vide efface le contact d'urgence : un numero qui n'est plus
    // le bon ne doit pas rester faute de pouvoir le retirer.
    urgenceTelephone: z.union([phone, z.literal('')]).optional(),
  })
  .partial()
  .strict();

// M3 : l'adresse du patient. La position et son effacement s'excluent : on
// ne peut pas a la fois donner et retirer sa position.
export const definirAdresseSchema = z.object({
  // R8 : en demenageant, le patient change aussi de prefecture.
  prefecture: z.string().trim().min(1).max(80).optional(),
  commune: z.string().trim().min(1).max(80),
  quartier: z.string().trim().min(1).max(80),
  pointRepere: z.string().trim().max(200).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  effacerPosition: z.boolean().optional(),
}).strict().refine(
  (d) => !(d.effacerPosition && (d.latitude !== undefined || d.longitude !== undefined)),
  { message: 'Donner et effacer sa position en meme temps n a pas de sens', path: ['effacerPosition'] },
);

// M1 : referentiel geographique generique (administration).
export const creerLieuGeoSchema = z.object({
  niveau: z.string().trim().min(1).max(30),
  nom: z.string().trim().min(1).max(80),
  idParent: id.optional(),
}).strict();

/** R7 : le nom propage aux adresses ; memes bornes qu'a la creation. */
export const renommerLieuGeoSchema = z.object({
  nom: z.string().trim().min(1).max(80),
}).strict();

export const modifierLieuGeoSchema = z.object({
  /** Identifiants des lieux limitrophes, du meme niveau. */
  voisins: z.array(id).max(30).optional(),
  aValider: z.boolean().optional(),
}).strict().refine((d) => d.voisins !== undefined || d.aValider !== undefined, {
  message: 'Rien a modifier',
});

export const updateStructurePrefereeSchema = z.object({
  idStructure: id.nullable().optional(),
}).strict();

/**
 * Liberation des resultats au patient (addendum du 2026-09-28). Le commentaire
 * est facultatif : un bilan sans particularite n'appelle pas d'explication, et
 * en exiger une produirait des « RAS » systematiques qui n'apprennent rien.
 */
/**
 * Le medecin fixe le creneau (addendum du 2026-09-28, point 3). L'accueil ne
 * propose plus d'heure : `orientationSchema` a perdu son `prevuLe`.
 */
/**
 * Prise de rendez-vous a distance (addendum du 2026-09-28, point 6). Le motif
 * est libre : c'est le patient qui l'ecrit, avec ses mots.
 */
/**
 * Facture d'approvisionnement (addendum du 2026-09-28, point 1.3). Chaque
 * ligne devient un lot : c'est la que la date de peremption se pose, et non
 * plus sur le stock.
 */
export const creerApprovisionnementSchema = z.object({
  fournisseur: z.string().trim().min(2).max(200),
  idFournisseur: id.optional(),
  dateFacture: z.string().min(1),
  numeroFacture: z.string().trim().max(100).optional(),
  justificatifUrl: z.string().trim().max(500).optional(),
  lignes: z.array(z.object({
    idMedicament: id,
    quantite: positiveInt.max(100000),
    numeroLot: z.string().trim().max(100).optional(),
    datePeremption: z.string().optional(),
    prixAchatGnf: nonNegativeInt.optional(),
    unite: z.string().trim().max(40).optional(),
  })).min(1).max(200),
}).strict();

// ── Vente au comptoir (addendum, point 1.1) ──────────────────────────
//
// Les prix sont fixes : le schema strict rejette tout champ de remise.
export const creerVenteSchema = z.object({
  lignes: z.array(z.object({
    idMedicament: id,
    quantite: positiveInt.max(10000),
  })).min(1).max(100),
  modePaiement: z.enum(['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO']),
  numeroOperateur: z.string().trim().max(40).optional(),
  // Paye par le QR marchand de la pharmacie (2026-11-30) : la reference du
  // SMS est la seule preuve, elle est donc exigee.
  qrMarchand: z.boolean().optional(),
  referenceTransaction: z.string().trim().min(4).max(80).optional(),
  idPatient: id.optional(),
  idOrdonnance: id.optional(),
  // Tiers payant (EF-09). Le schema etant `.strict()`, oublier ce champ ici
  // fait rejeter la requete en 400 alors que le contrat et le service le
  // portent. C'est arrive le 2026-10-02, et seul le controle contre la vraie
  // API l'a vu : les tests unitaires appellent le service, pas Zod.
  avecAssurance: z.boolean().optional(),
  jetonCarteAssurance: jetonCarte.optional(),
  photoComparee: z.boolean().optional(),
}).strict().superRefine((data, ctx) => {
  if (data.qrMarchand && data.modePaiement === 'ESPECES') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['qrMarchand'], message: 'Le QR marchand se paie par Orange Money ou MTN MoMo.' });
  }
  if (data.qrMarchand && !data.referenceTransaction) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['referenceTransaction'], message: 'Saisissez la référence de la transaction reçue par SMS.' });
  }
  if (data.avecAssurance && !data.jetonCarteAssurance) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['jetonCarteAssurance'],
      message: 'Scannez la carte d’assurance pour appliquer le tiers payant.',
    });
  }
});

/** Import du stock par Excel : ce qui designe chaque produit du fichier. */
export const rapprocherProduitsSchema = z.object({
  lignes: z.array(z.object({
    codeBarres: z.string().trim().max(64).optional(),
    amm: z.string().trim().max(64).optional(),
    libelle: z.string().trim().max(300).optional(),
  }).strict()).min(1).max(1000),
}).strict();

export const ouvrirSessionCaisseSchema = z.object({
  montantOuvertureGnf: nonNegativeInt.max(2_000_000_000),
}).strict();

export const cloturerSessionCaisseSchema = z.object({
  montantCompteGnf: nonNegativeInt.max(2_000_000_000),
  motifEcart: z.string().trim().min(5).max(500).optional(),
}).strict();

// R1 / R2 (2026-12-26) : la commission, le compte de reversement, le releve.
const TYPES_STRUCTURE_COMMISSION = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'PHARMACIE', 'LABORATOIRE'] as const;
export const fixerCommissionSchema = z.object({
  typeStructure: z.enum(TYPES_STRUCTURE_COMMISSION).optional(),
  idStructure: z.string().trim().min(1).max(64).optional(),
  tauxBp: z.number().int().min(0).max(5000).nullable(),
  motif: z.string().trim().max(300).optional(),
}).strict();
export const changerCompteReversementSchema = z.object({
  operateur: z.enum(['ORANGE_MONEY', 'MTN_MOMO']),
  numero: z.string().trim().min(9).max(20),
  motDePasse: z.string().min(1).max(200),
}).strict();
export const moisQuerySchema = z.object({
  mois: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
}).strict();
/** Les bilans (2026-12-31) : un mois, un trimestre ou une annee. */
export const periodeBilanQuerySchema = z.object({
  periode: z.string().regex(/^\d{4}(-(0[1-9]|1[0-2])|-T[1-4])?$/),
}).strict();
export const ajouterRegularisationSchema = z.object({
  idStructure: z.string().trim().min(1).max(64),
  montantGnf: z.number().int().min(-2_000_000_000).max(2_000_000_000).refine((v) => v !== 0),
  motif: z.string().trim().min(5).max(300),
}).strict();

// PH4 (2026-12-26) : les achats de la pharmacie.
export const enregistrerFournisseurSchema = z.object({
  nom: z.string().trim().min(2).max(120),
  telephone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
  adresse: z.string().trim().max(300).nullable().optional(),
  delaiPaiementJours: z.number().int().min(0).max(365).optional(),
  actif: z.boolean().optional(),
}).strict();
export const creerCommandeFournisseurSchema = z.object({
  idFournisseur: z.string().trim().min(1).max(64),
  note: z.string().trim().max(500).optional(),
  lignes: z.array(z.object({
    idMedicament: z.string().trim().min(1).max(64),
    quantite: z.number().int().min(1).max(100_000),
    prixUnitaireGnf: z.number().int().min(0).max(2_000_000_000).optional(),
  }).strict()).min(1).max(300),
}).strict();
export const recevoirCommandeSchema = z.object({
  numeroFacture: z.string().trim().max(100).optional(),
  dateFacture: z.string().min(1).max(40),
  lignes: z.array(z.object({
    idLigne: z.string().trim().min(1).max(64),
    quantite: z.number().int().min(1).max(100_000),
    numeroLot: z.string().trim().max(100).optional(),
    datePeremption: z.string().max(40).optional(),
    prixAchatGnf: z.number().int().min(0).max(2_000_000_000).optional(),
  }).strict()).min(1).max(300),
}).strict();
export const creerRetourFournisseurSchema = z.object({
  idLot: z.string().trim().min(1).max(64),
  idFournisseur: z.string().trim().min(1).max(64),
  quantite: z.number().int().min(1).max(100_000),
  motif: z.string().trim().min(5).max(300),
}).strict();

// R5 (2026-12-26) : l'argent de la pharmacie.
const CATEGORIES_DEPENSE = ['LOYER', 'SALAIRES', 'ELECTRICITE', 'EAU', 'INTERNET_TELEPHONE', 'TRANSPORT', 'ENTRETIEN', 'IMPOTS_TAXES', 'FOURNITURES', 'AUTRE'] as const;
const jourIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const payerFournisseurSchema = z.object({
  idFournisseur: z.string().trim().min(1).max(64),
  idApprovisionnement: z.string().trim().min(1).max(64).optional(),
  montantGnf: z.number().int().min(1).max(2_000_000_000),
  mode: z.enum(['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO', 'VIREMENT', 'CHEQUE']),
  reference: z.string().trim().max(80).optional(),
  payeLe: jourIso.optional(),
}).strict();
export const creerDepenseSchema = z.object({
  categorie: z.enum(CATEGORIES_DEPENSE),
  libelle: z.string().trim().min(2).max(120),
  montantGnf: z.number().int().min(1).max(2_000_000_000),
  dateDepense: jourIso,
}).strict();
export const depenseProgrammeeSchema = z.object({
  categorie: z.enum(CATEGORIES_DEPENSE),
  libelle: z.string().trim().min(2).max(120),
  montantGnf: z.number().int().min(1).max(2_000_000_000),
  jourDuMois: z.number().int().min(1).max(28),
  actif: z.boolean().optional(),
}).strict();
export const motifArgentSchema = z.object({
  motif: z.string().trim().min(5).max(300),
}).strict();

// PH3 (2026-12-26) : les especes entrees ou sorties hors des ventes.
export const creerMouvementCaisseSchema = z.object({
  sens: z.enum(['ENTREE', 'SORTIE']),
  nature: z.enum(['APPORT_MONNAIE', 'VERSEMENT_BANQUE', 'PETITE_DEPENSE', 'AUTRE']),
  montantGnf: z.number().int().min(1).max(2_000_000_000),
  motif: z.string().trim().min(5).max(300),
}).strict();
export const deciderMouvementCaisseSchema = z.object({
  accepter: z.boolean(),
  motifRefus: z.string().trim().min(5).max(300).optional(),
}).strict();
export const controleCaisseQuerySchema = z.object({
  date: z.string().date().optional(),
}).strict();

export const rapportCaisseQuerySchema = z.object({
  // 2026-12-15 : la semaine et le semestre aussi.
  periode: z.enum(['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE']).default('JOUR'),
  date: z.string().date().optional(),
}).strict();

/** L'activite d'une pharmacie de la clinique (2026-12-05) : la periode seule. */
export const activitePharmacieQuerySchema = z.object({
  periode: z.enum(['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE']).default('JOUR'),
}).strict();

export const annulerVenteSchema = z.object({
  motif: z.string().trim().min(5).max(500),
  autorisationTitulaire: z.object({
    telephone: z.string().trim().min(6).max(30),
    motDePasse: z.string().min(1).max(256),
  }).strict().optional(),
}).strict();

/** Rembourser une vente (EF-08-07) : total ou partiel, motivé, titulaire ou son accord. */
export const rembourserVenteSchema = z.object({
  montantGnf: positiveInt.max(1_000_000_000),
  modePaiement: z.enum(['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO']),
  referenceTransaction: z.string().trim().max(80).optional(),
  motif: z.string().trim().min(5).max(500),
  autorisationTitulaire: z.object({
    telephone: z.string().trim().min(6).max(30),
    motDePasse: z.string().min(1).max(256),
  }).strict().optional(),
}).strict();

const categorieProduitOfficineSchema = z.nativeEnum(CategorieProduit).refine(
  (categorie) => categorie !== CategorieProduit.MEDICAMENT,
  'Une officine ne peut creer localement que des produits non medicamenteux',
);

/**
 * Le code-barres d'une boite, lu a la douchette (2026-11-28). La douchette
 * tape comme un clavier, et certaines ajoutent un espace ou un retour : on
 * les retire. EAN-13, EAN-8, UPC, Code 128 : chiffres, lettres et quelques
 * signes, jamais plus de 40 caracteres.
 */
export const codeBarresSchema = z.string()
  // Espaces retires, et chiffres retablis quand la douchette tapait sur un
  // clavier francais (« &é"'( » pour « 12345 »).
  .transform((v) => codeScanne(v))
  .pipe(z.string().regex(/^[0-9A-Za-z.\-\/+]{4,40}$/, 'Code-barres invalide : 4 a 40 chiffres ou lettres'));

export const creerProduitOfficineSchema = z.object({
  libelle: z.string().trim().min(2).max(160),
  categorie: categorieProduitOfficineSchema,
  prixUnitaireGnf: positiveInt.max(2_000_000_000),
  seuilAlerte: z.coerce.number().int().min(0).max(100000).default(10),
  unite: z.string().trim().min(1).max(40).default('unite'),
  codeBarres: codeBarresSchema.optional(),
}).strict();

export const modifierProduitOfficineSchema = z.object({
  libelle: z.string().trim().min(2).max(160).optional(),
  categorie: categorieProduitOfficineSchema.optional(),
  prixUnitaireGnf: positiveInt.max(2_000_000_000).optional(),
  seuilAlerte: z.coerce.number().int().min(0).max(100000).optional(),
  unite: z.string().trim().min(1).max(40).optional(),
}).strict().refine((dto) => Object.keys(dto).length > 0, 'Au moins un champ doit etre modifie');

/** Lot T1 (2026-12-11) : les reponses du patient avant une consultation en ligne. */
export const preparationTeleconsultationSchema = z.object({
  appareil: z.enum(APPAREILS_TELECONSULTATION),
  connexion: z.enum(CONNEXIONS_TELECONSULTATION),
  endroitCalme: z.boolean(),
  peutMontrer: z.enum(REPONSES_PEUT_MONTRER),
  testAppareil: z.enum(RESULTATS_TEST_APPAREIL),
}).strict();

export const creerDemandeRendezVousSchema = z.object({
  motif: z.string().trim().min(5).max(1000),
  idStructure: id.optional(),
  idMedecin: id.optional(),
  mode: z.enum(['CABINET', 'EN_LIGNE']).optional(),
  preparation: preparationTeleconsultationSchema.optional(),
  idTexteConsentement: id.optional(),
  aucunSigneUrgence: z.literal(true).optional(),
  idActeEnLigne: id.optional(),
}).strict().superRefine((dto, ctx) => {
  if (dto.mode === 'EN_LIGNE') {
    // En ligne : les reponses, les conditions acceptees, et aucun signe
    // d'urgence. Sans l'un des trois, la demande ne part pas.
    if (!dto.preparation) ctx.addIssue({ code: 'custom', path: ['preparation'], message: 'Repondez aux questions de la consultation en ligne' });
    if (!dto.idTexteConsentement) ctx.addIssue({ code: 'custom', path: ['idTexteConsentement'], message: 'Acceptez les conditions de la consultation en ligne' });
    if (dto.aucunSigneUrgence !== true) ctx.addIssue({ code: 'custom', path: ['aucunSigneUrgence'], message: "En cas de signe d'urgence, rendez-vous aux urgences" });
    // Lot T7 : le patient choisit sa consultation, et donc son prix.
    if (!dto.idActeEnLigne) ctx.addIssue({ code: 'custom', path: ['idActeEnLigne'], message: 'Choisissez votre consultation' });
  } else if (dto.preparation || dto.idTexteConsentement || dto.aucunSigneUrgence !== undefined || dto.idActeEnLigne) {
    ctx.addIssue({ code: 'custom', path: ['mode'], message: 'Ces champs ne valent que pour une consultation en ligne' });
  }
});

export const accepterDemandeRendezVousSchema = z.object({
  prevuLe: z.string().min(1),
}).strict();

/** Un refus sans explication est un mur : le motif est obligatoire. */
export const refuserDemandeRendezVousSchema = z.object({
  motif: z.string().trim().min(5).max(500),
}).strict();

export const orienterDemandeRendezVousSchema = z.object({
  idMedecin: id,
}).strict();

/** Lot T2 : l'accueil accepte une demande en ligne en fixant medecin et heure. */
export const accepterTeleconsultationSchema = z.object({
  idMedecin: id,
  prevuLe: z.string().min(1),
  // Baisser le prix demande un motif : il va au journal d'audit.
  prixGnf: z.number().int().min(1).max(1_000_000_000).optional(),
  motifPrix: z.string().trim().max(300).optional(),
}).strict().refine((d) => d.prixGnf === undefined || (d.motifPrix?.length ?? 0) >= 3, {
  message: 'Dites pourquoi le prix baisse', path: ['motifPrix'],
});

/** Lot T4 : le medecin interrompt une seance en ligne. Jamais de texte libre. */
export const interrompreSeanceSchema = z.object({
  raison: z.enum(['VIDEO_REQUISE', 'COUPURE']),
}).strict();

/** Lot T4 : l'accueil reprogramme une seance interrompue, sans nouvelle facture. */
export const reprogrammerSeanceSchema = z.object({
  prevuLe: z.string().min(1),
}).strict();

/** Lot T6 : la clinique annule une seance, avec un motif de la liste. */
export const annulerSeanceCliniqueSchema = z.object({
  motif: z.enum(['MEDECIN_INDISPONIBLE', 'PROBLEME_TECHNIQUE', 'FERMETURE', 'AUTRE']),
}).strict();

/** Lot T6 : apres une annulation par la clinique, le choix du patient. */
export const choixApresAnnulationSchema = z.object({
  choix: z.enum(['REMBOURSEMENT', 'REPROGRAMMATION']),
}).strict();

/**
 * Seconde chance (2026-12-31) : 1 a 3 creneaux, un jour et un moment de la
 * liste. Pas de texte libre : le patient n'y ecrit rien de medical.
 */
export const secondeChanceSchema = z.object({
  creneaux: z.array(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    moment: z.enum(['MATIN', 'APRES_MIDI', 'SOIR']),
  }).strict()).min(1).max(3),
}).strict();

/** Lot T6 : l'administration de la plateforme marque un remboursement fait. */
export const marquerRembourseSchema = z.object({
  referenceRemboursement: z.string().trim().min(3).max(100),
}).strict();

/** Lot T6 : GET /remboursements-seance?statut=. */
export const listeRemboursementsSchema = z.object({
  statut: z.enum(['A_FAIRE', 'REMBOURSE']).optional(),
}).strict();

/** Lot T4 : ce que le patient declare lui-meme dans la salle (facultatif). */
export const declarerConstantesSchema = z.object({
  temperature: z.number().min(30).max(45).nullable().optional(),
  poidsKg: z.number().min(0.5).max(400).nullable().optional(),
}).strict();

export const fixerRendezVousSchema = z.object({
  prevuLe: z.string().min(1),
  motif: z.string().trim().max(500).optional(),
});

export const statutRendezVousSchema = z.object({
  statut: z.enum(['EN_CONSULTATION', 'TERMINE', 'ABSENT']),
});

export const libererResultatsSchema = z.object({
  commentaire: z.string().trim().max(2000).optional(),
});

// Pas de PHARMACIEN : le personnel d'une pharmacie est cree par son titulaire,
// et une pharmacie d'hopital passe par une demande validee par l'administration.
export const roleAgentStructureSchema = z.enum(['ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME', 'INFIRMIER', 'AGENT_ACCUEIL', 'CAISSIER', 'TECHNICIEN_LABO']);

/** Le numero d'inscription a l'ordre : lettres, chiffres, tirets, barres. */
const numeroOrdre = z.string().trim().max(40).regex(/^[A-Za-z0-9 ./-]*$/, "Numero d'ordre : lettres, chiffres, tirets et barres seulement");

export const createAgentStructureSchema = z.object({
  telephone: phone,
  email: z.string().trim().email(),
  motDePasse: z.string().min(12, 'Le mot de passe doit contenir au moins 12 caractères.').max(128).optional(),
  prenom: z.string().trim().min(1).max(80),
  nom: z.string().trim().min(1).max(80),
  role: roleAgentStructureSchema,
  // Le metier d'un medecin (ignore pour les autres roles) : generaliste par
  // defaut, specialiste, chirurgien-dentiste.
  specialite: z.enum(SPECIALITES_MEDICALES).optional(),
  numeroOrdre: numeroOrdre.optional(),
  // Le service ou il exercera (medecin seulement).
  idService: id.optional(),
  // Ou le patient devra se rendre. **Facultatif** : beaucoup d'hopitaux ne
  // numerotent pas leurs bureaux, et l'agent accompagne a pied. Ignore pour
  // les roles autres que MEDECIN.
  bureau: z.string().trim().min(1).max(120).optional(),
  // Lot metiers (2026-12-04) : un metier de la structure.
  idMetier: id.optional(),
  // 2026-12-15 : son equipe, jour ou nuit ; absente ou null = les deux.
  equipe: z.enum(['JOUR', 'NUIT']).nullable().optional(),
}).strict();

// --- Creation d'un patient au comptoir (EF-03-01) -------------------
//
// Pas de mot de passe : il est genere et remis au patient. Pas d'antecedents
// non plus — au comptoir on enregistre une identite, le reste se recueille en
// consultation.
export const creerPatientComptoirSchema = z.object({
  telephone: phone,
  prenom: z.string().trim().min(1).max(80),
  nom: z.string().trim().min(1).max(80),
  dateNaissance: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Date invalide'),
  sexe: z.enum(['M', 'F']),
  prefecture: z.string().trim().min(1).max(80),
  sousPrefecture: z.string().trim().max(80).optional(),
  email: optionalEmail,
}).strict();

// --- Un versement de la compagnie a une officine (addendum, point 5.2) ---
//
// Pas d'`idAssureur` : il se deduit de la structure de l'agent connecte.
// L'accepter en entree laisserait un agent regler au nom d'un concurrent.
export const creerReglementSchema = z.object({
  idStructure: z.string().min(1, 'Choisissez une pharmacie'),
  montantGnf: z.number().int().positive('Le montant verse doit etre positif'),
  periodeDebut: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Date invalide'),
  periodeFin: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Date invalide'),
  reference: z.string().trim().max(120).optional(),
}).strict().refine((d) => new Date(d.periodeFin) >= new Date(d.periodeDebut), {
  message: 'La fin de periode precede son debut',
  path: ['periodeFin'],
});

/** Un bureau change : un medecin demenage, un service est redecoupe. */
export const modifierProfilAgentSchema = z.object({
  specialite: z.enum(SPECIALITES_MEDICALES).optional(),
  numeroOrdre: numeroOrdre.nullable().optional(),
  idService: id.nullable().optional(),
}).strict().refine((d) => d.specialite !== undefined || d.numeroOrdre !== undefined || d.idService !== undefined, { message: 'Rien a modifier' });

// Les services d'un etablissement.
export const creerServiceSchema = z.object({
  nom: z.string().trim().min(2).max(80),
}).strict();

export const modifierServiceSchema = z.object({
  nom: z.string().trim().min(2).max(80).optional(),
  actif: z.boolean().optional(),
}).strict().refine((d) => d.nom !== undefined || d.actif !== undefined, { message: 'Rien a modifier' });

export const definirBureauSchema = z.object({
  bureau: z.string().trim().min(1).max(120).nullable(),
}).strict();


/**
 * Les identifiants reglementaires d'une structure.
 *
 * Tous optionnels **ici**, volontairement : une structure publique n'a rien a
 * produire, et l'exigence d'une structure privee depend de son type. C'est
 * `validerIdentifiants` dans `piece-agrement.service` qui tranche, une seule
 * fois pour les trois portes de creation.
 *
 * Le RCCM n'est pas contraint par une expression reguliere : deux formes
 * circulent en Guinee et aucun texte officiel n'en fixe le format.
 */
export const identifiantsReglementaires = {
  rccm: z.string().trim().max(40).optional(),
  numeroAgrementCreation: z.string().trim().max(120).optional(),
  numeroAgrementExploitation: z.string().trim().max(120).optional(),
  lieuAutorise: z.string().trim().max(200).optional(),
} as const;

/**
 * Le point (0, 0) est en pleine mer, au large du Ghana.
 *
 * C'est la valeur que produit une saisie qui n'a pas abouti : un formulaire
 * vide coerce en zero, une geolocalisation qui echoue sans etre traitee. Une
 * structure posee la n'est pas mal placee, elle est perdue — et personne ne
 * comprend pourquoi. Le meme refus vaut deja pour la position qu'un titulaire
 * pose lui-meme (`definirPositionSchema`) : les deux portes se valent.
 */
const pasLePointZero = (d: { latitude?: number; longitude?: number }) =>
  !(d.latitude === 0 && d.longitude === 0);
const messagePointZero = {
  message: "Le point (0, 0) est en pleine mer : la position n'a pas ete relevee.",
  path: ['latitude'],
};

const structureBase = z.object({
  nom: z.string().trim().min(2).max(160),
  // `ASSURANCE` y figure desormais : c'est la structure de l'assureur qui
  // porte son agrement de la Banque Centrale, et aucune route ne savait la
  // creer — elle n'existait que par la semence. `PHARMACIE` reste absente :
  // elle a sa propre porte, qui cree aussi son pharmacien titulaire.
  type: z.enum(['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'LABORATOIRE', 'ASSURANCE']),
  prefecture: z.string().trim().min(1).max(80),
  commune: z.string().trim().min(1).max(80),
  quartier: z.string().trim().max(80).optional(),
  ...identifiantsReglementaires,
  adresse: z.string().trim().max(200).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  telephone: phone.optional(),
  telephone2: phone.optional(),
  email: optionalEmail,
  admin: z.object({
    prenom: z.string().trim().min(1).max(80),
    nom: z.string().trim().min(1).max(80),
    telephone: phone,
    email: optionalEmail,
  }).strict(),
}).strict();

/**
 * **Une compagnie d'assurance ne se cree plus par cette route.** Elle n'y
 * faisait que la structure : qui s'arretait la laissait un responsable devant
 * « Cette structure n'est rattachee a aucune compagnie d'assurance ». Elle se
 * cree en une fois par `POST /assurance/compagnies`, structure, compagnie et
 * compte ensemble. Deux portes pour la meme chose finissent par diverger.
 *
 * Le refus est pose ici, a la route, et non dans `structureBase` : le schema
 * de modification en derive, et une assurance existante doit rester
 * modifiable. Le service, lui, garde sa correspondance generique entre le
 * type d'une structure et le role de son responsable.
 */
export const createStructureSchema = structureBase
  .refine((d) => d.type !== 'ASSURANCE', {
    message: "Une compagnie d'assurance se crée depuis l'onglet Assurances (POST /assurance/compagnies), avec sa compagnie et son responsable.",
    path: ['type'],
  })
  .refine(pasLePointZero, messagePointZero);

const pharmacieBase = z.object({
  nom: z.string().trim().min(2).max(160),
  idStructureParente: id.optional(),
  prefecture: z.string().trim().min(1).max(80),
  commune: z.string().trim().min(1).max(80).optional(),
  quartier: z.string().trim().max(80).optional(),
  ...identifiantsReglementaires,
  adresse: z.string().trim().max(200).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  telephone: phone.optional(),
  telephone2: phone.optional(),
  email: optionalEmail,
  pharmacien: z.object({
    prenom: z.string().trim().min(1).max(80),
    nom: z.string().trim().min(1).max(80),
    telephone: phone,
    email: optionalEmail,
    motDePasse: z.string().min(12, 'Le mot de passe doit contenir au moins 12 caractères.').max(128).optional(),
  }).strict(),
}).strict();

export const createPharmacieSchema = pharmacieBase.refine(pasLePointZero, messagePointZero);

/**
 * La pharmacie qu'un hopital demande d'ouvrir en son sein.
 *
 * Ni parent, ni piece, ni mot de passe : le parent est l'hopital de
 * l'administrateur, la pharmacie opere sous son autorisation, et le mot de
 * passe du titulaire nait a la validation. Son adresse est donc
 * **obligatoire** : c'est la qu'il le recevra.
 */
export const demandePharmacieHospitaliereSchema = z.object({
  nom: z.string().trim().min(2).max(160),
  prefecture: z.string().trim().min(1).max(80),
  commune: z.string().trim().min(1).max(80).optional(),
  quartier: z.string().trim().max(80).optional(),
  adresse: z.string().trim().max(200).optional(),
  telephone: phone.optional(),
  pharmacien: z.object({
    prenom: z.string().trim().min(1).max(80),
    nom: z.string().trim().min(1).max(80),
    telephone: phone,
    email: z.string().trim().toLowerCase().email().max(160),
  }).strict(),
}).strict();

/**
 * Le profil de la structure, change par son responsable (2026-12-05).
 *
 * Ni le nom, ni le type, ni la prefecture, ni les numeros officiels : le nom
 * porte l'agrement et s'imprime sur les documents, la plateforme seule le
 * change. Un champ vide efface la valeur ; un champ absent n'y touche pas.
 */
const videEnNul = <T extends z.ZodTypeAny>(s: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), s.nullable().optional());

export const modifierProfilStructureSchema = z.object({
  telephone: videEnNul(phone),
  telephone2: videEnNul(phone),
  /** 2026-12-12 : structures de soins seulement (le service le verifie). */
  telephoneUrgence: videEnNul(phone),
  email: videEnNul(z.string().trim().toLowerCase().email().max(160)),
  adresse: videEnNul(z.string().trim().max(200)),
  quartier: videEnNul(z.string().trim().max(80)),
  commune: videEnNul(z.string().trim().max(80)),
}).strict();

/** Messagerie interne (2026-12-05). */
export const ouvrirConversationSchema = z.object({ idCollegue: id }).strict();
export const envoyerMessageInterneSchema = z.object({
  contenu: z.string().trim().min(1).max(MESSAGE_INTERNE_LONGUEUR_MAX),
  /** Lot 5 : les membres cites par @ dans le fil d'equipe. */
  mentions: z.array(z.string().min(1).max(64)).max(20).optional(),
}).strict();
/** Boite de la structure (lot 3) : le formulaire public, borne comme celui de contact. */
export const ecrireStructureSchema = z.object({
  nom: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  sujet: z.string().trim().max(150).optional(),
  message: z.string().trim().min(10).max(MESSAGE_STRUCTURE_LONGUEUR_MAX),
  site: z.string().max(200).optional(),
}).strict();
export const repondreMessageStructureSchema = z.object({
  contenu: z.string().trim().min(1).max(MESSAGE_STRUCTURE_LONGUEUR_MAX),
}).strict();
/** Lot 4 : la partie avant l'arobase ; le service en verifie la forme. */
export const changerAdresseBoiteSchema = z.object({
  adresse: z.string().trim().min(2).max(40),
}).strict();
/**
 * Lot 4 : ce que Brevo transmet (« Inbound parsing »). Un format venu d'un
 * tiers : on borne ce qu'on lit et on laisse passer le reste, sans le garder.
 */
const boiteCourriel = z.object({ Address: z.string().max(320).nullish(), Name: z.string().max(300).nullish() }).passthrough();
export const courrielsEntrantsSchema = z.object({
  items: z.array(z.object({
    MessageId: z.string().max(2000).nullish(),
    From: boiteCourriel.nullish(),
    ReplyTo: boiteCourriel.nullish(),
    To: z.array(boiteCourriel).max(200).nullish(),
    Cc: z.array(boiteCourriel).max(200).nullish(),
    Recipients: z.array(z.union([z.string().max(320), boiteCourriel])).max(200).nullish(),
    Subject: z.string().max(5000).nullish(),
    RawTextBody: z.string().nullish(),
    RawHtmlBody: z.string().nullish(),
    ExtractedMarkdownMessage: z.string().nullish(),
    SpamScore: z.number().nullish(),
    Spam: z.object({ Score: z.number().nullish() }).passthrough().nullish(),
    Attachments: z.array(z.unknown()).max(500).nullish(),
    Headers: z.record(z.string(), z.union([z.string(), z.array(z.string())])).nullish(),
  }).passthrough()).max(100),
}).passthrough();
export const messagesConversationQuerySchema = z.object({
  avant: z.string().datetime().optional(),
}).strict();
export const rechercheColleguesQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
}).strict();

// Le nom n'y est plus (2026-12-31) : il a son propre circuit, garde au
// journal (demande de la structure, ou renommage direct du super admin).
export const updateStructureSchema = structureBase
  .omit({ admin: true, nom: true })
  .partial()
  .extend({ estActive: z.boolean().optional() })
  .strict()
  .refine(pasLePointZero, messagePointZero);

/**
 * Accorder ou retirer le partenariat.
 *
 * Un seul champ, et il est obligatoire : une bascule qui se devine - absente,
 * elle vaudrait « inverse l'etat actuel » - rend l'appel dependant de ce que
 * le client croit savoir. Ici le client dit l'etat qu'il veut.
 */
export const definirPartenariatSchema = z.object({
  estPartenaire: z.boolean(),
}).strict();

/**
 * Une demande d'agrement, telle qu'un candidat sans compte la depose.
 *
 * Trois differences avec `createStructureSchema`, et chacune a sa raison :
 *   - l'adresse electronique du responsable est **obligatoire**, alors
 *     qu'elle est facultative a la creation administrative. Ici, tout passe
 *     par elle : l'accuse de reception, la decision, les identifiants. Sans
 *     elle, le candidat depose dans le vide ;
 *   - aucune coordonnee GPS n'est demandee. Le candidat n'est pas sur place
 *     au moment du depot, et une position fausse vaut moins que pas de
 *     position : elle se posera a la premiere connexion ;
 *   - les references reglementaires sont toutes facultatives **ici** parce
 *     qu'elles ne concernent pas tous les types. C'est le service qui exige
 *     celles du type demande - un schema zod ne sait pas dire « le RCCM si
 *     c'est une officine, l'acte de creation si c'est un CHU ».
 */
/** Le code d'une compagnie : il figure sur la carte de l'assure, court et lisible. */
const codeCompagnie = z.string().trim().min(2).max(16)
  .regex(/^[A-Za-z0-9-]+$/, 'Lettres, chiffres et tirets uniquement');

export const demandeAgrementSchema = z.object({
  type: z.enum(['PHARMACIE', 'CLINIQUE', 'LABORATOIRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'ASSURANCE']),
  nom: z.string().trim().min(2).max(160),
  prefecture: z.string().trim().min(1).max(80),
  commune: z.string().trim().min(1).max(80),
  quartier: z.string().trim().max(80).optional(),
  adresse: z.string().trim().min(1).max(200),
  telephone: phone,
  rccm: z.string().trim().max(40).optional(),
  numeroAgrementCreation: z.string().trim().max(80).optional(),
  numeroAgrementExploitation: z.string().trim().max(80).optional(),
  lieuAutorise: z.string().trim().max(200).optional(),
  // Assurance seulement : le code propose pour les cartes, et le mode
  // d'echange. Le service les ignore pour un autre type.
  codeAssureur: codeCompagnie.optional(),
  modeEchange: z.enum(['MANUEL', 'PORTAIL', 'API']).optional(),
  responsable: z.object({
    prenom: z.string().trim().min(1).max(80),
    nom: z.string().trim().min(1).max(80),
    telephone: phone,
    email: z.string().trim().toLowerCase().email().max(160),
  }).strict(),
}).strict().refine((d) => d.type !== 'ASSURANCE' || !!d.codeAssureur, {
  message: 'Proposez le code de la compagnie : il figurera sur les cartes des assurés.',
  path: ['codeAssureur'],
});

/**
 * Le motif d'une action sur une demande : mise en verification, validation ou
 * refus. Il part tel quel au candidat, par courriel.
 *
 * Dix caracteres au moins : « non », « ok » ou « voir avec moi » ne disent
 * rien au candidat. La borne haute laisse place a une explication reelle sans
 * ouvrir un champ de texte libre sans fin.
 */
const motifDemande = z.string().trim().min(10, 'Le motif doit être explicite.').max(600);

export const motifDemandeAgrementSchema = z.object({ motif: motifDemande }).strict();

/** Le refus d'une demande : un motif, rien d'autre. */
export const refusDemandeAgrementSchema = motifDemandeAgrementSchema;

/**
 * La validation d'une demande : un motif, et pour une assurance le code de la
 * compagnie si l'administration corrige celui que le candidat a propose.
 */
export const validationDemandeAgrementSchema = z.object({
  motif: motifDemande,
  codeAssureur: codeCompagnie.optional(),
}).strict();

export const createAgentPharmacieSchema = z.object({
  telephone: phone,
  email: optionalEmail,
  motDePasse: z.string().min(12, 'Le mot de passe doit contenir au moins 12 caractères.').max(128).optional(),
  prenom: z.string().trim().min(1).max(80),
  nom: z.string().trim().min(1).max(80),
  // Le role choisi dans le formulaire. Absent du schema, il faisait refuser
  // toute creation (schema strict). Jamais TITULAIRE : un titulaire ne cree
  // pas un second titulaire.
  roleOfficine: z.enum(['ADJOINT', 'PREPARATEUR', 'CAISSIER']).optional(),
  // 2026-12-15 : son equipe des la creation ; absente ou null = les deux.
  equipe: z.enum(['JOUR', 'NUIT']).nullable().optional(),
}).strict();

export const permissionTemporaireAgentSchema = z.object({
  roleOfficine: z.enum(['ADJOINT', 'PREPARATEUR', 'CAISSIER']),
  expireLe: z.string().datetime(),
}).strict();

export const etatAgentSchema = z.object({
  estActif: z.boolean(),
}).strict();

export const roleAgentSchema = z.object({
  roleOfficine: z.enum(['ADJOINT', 'PREPARATEUR', 'CAISSIER']),
}).strict();

export const reapprovisionnerStockSchema = z.object({
  idMedicament: id,
  quantiteAjoutee: positiveInt,
  unite: z.string().trim().min(1).max(40).optional(),
  datePeremption: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Date invalide').optional(),
  margeGnf: nonNegativeInt.optional(),
}).strict();

// Les rayons de l'officine et le rangement d'un produit (2026-11-23).
const CATEGORIES_PRODUIT = ['MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE'] as const;
export const creerRayonSchema = z.object({
  nom: z.string().trim().min(2).max(60),
  categorie: z.enum(CATEGORIES_PRODUIT),
}).strict();
export const renommerRayonSchema = z.object({
  nom: z.string().trim().min(2).max(60),
}).strict();
export const rangementStockSchema = z.object({
  idRayon: id.nullable().optional(),
  emplacement: z.string().trim().max(80).nullable().optional(),
  conserverAuFroid: z.boolean().optional(),
  /** `null` retire le code ; absent, il reste tel quel. */
  codeBarres: codeBarresSchema.nullable().optional(),
}).strict();

export const ajusterLotStockSchema = z.object({
  quantiteComptee: nonNegativeInt,
  motif: z.string().trim().min(5).max(300),
}).strict();

/**
 * Ce que le patient partage avec un medecin (EF-02-05) : au moins une partie.
 * Ne plus rien partager, c'est retirer l'accord.
 */
export const partiesDossierSchema = z.object({
  parties: z.array(z.enum(PARTIES_DOSSIER)).min(1, 'Choisissez au moins une partie, ou retirez l’accès').max(PARTIES_DOSSIER.length)
    .transform((liste) => [...new Set(liste)]),
}).strict();

/**
 * Renvoyer une demande d'analyse a un autre laboratoire (2026-11-28) : vers
 * qui, et pourquoi. Le motif est lu par le prescripteur : une vraie phrase.
 */
export const redirigerDemandeSchema = z.object({
  idLaboratoire: id,
  motif: z.string().trim().min(5, 'Expliquez le motif en quelques mots').max(500),
}).strict();

// Lot O1 (2026-12-05) : confier une demande a un laborantin ; le motif est
// exige par le service quand elle quitte un autre laborantin.
export const confierDemandeSchema = z.object({
  idLaborantin: id,
  motif: z.string().trim().max(500).optional(),
}).strict();

// A1 (suite, 2026-12-25) : l'ordonnance papier saisie au laboratoire autonome.
export const creerOrdonnancePapierSchema = z.object({
  idPatient: id,
  medecin: z.string().trim().min(2, 'Indiquez le nom du medecin qui a prescrit').max(120),
  lieuExercice: z.string().trim().max(120).optional(),
  dateOrdonnance: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date de l'ordonnance invalide"),
  examens: z.array(id).min(1, 'Cochez au moins un examen').max(40),
  urgence: z.enum(['ROUTINE', 'URGENT', 'URGENCE_VITALE']).optional(),
  consignesPatient: z.string().trim().max(1000).optional(),
}).strict();

export const annulerOrdonnancePapierSchema = z.object({
  motif: z.string().trim().min(5, 'Expliquez le motif en quelques mots').max(500),
}).strict();

export const recherchePatientLaboQuerySchema = z.object({
  q: z.string().trim().min(3, 'Saisissez au moins 3 caracteres').max(80),
}).strict();

export const choixRedirectionQuerySchema = z.object({
  toutLePays: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
}).strict();

/** Marquer un ecart de paiement traite (EF-08-08) : ce qui a ete fait. */
export const traiterEcartSchema = z.object({
  note: z.string().trim().min(5, 'Dites en quelques mots ce qui a ete fait').max(500),
}).strict();

/** Le palmares des ventes : la periode, et le filtre famille ou rayon. */
export const palmaresQuerySchema = z.object({
  jours: z.coerce.number().int().refine((j) => j === 7 || j === 30 || j === 90, 'Periode : 7, 30 ou 90 jours').default(30),
  categorie: z.nativeEnum(CategorieProduit).optional(),
  idRayon: z.union([z.literal('SANS'), id]).optional(),
}).strict();

export const mouvementsStockQuerySchema = z.object({
  limite: z.coerce.number().int().positive().max(200).default(100),
}).strict();

export const delivrerOrdonnanceSchema = z.object({
  modePaiement: z.enum(['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO']).optional(),
  quantiteDelivree: z.coerce.number().int().positive().optional(),
}).strict();

/**
 * Substituer un produit (EF-07-04).
 *
 * Le motif n'est pas facultatif : c'est le prescripteur qui le lira, et une
 * substitution muette est une modification de traitement decidee par
 * quelqu'un qui n'a pas vu le patient.
 */
export const substituerLigneSchema = z.object({
  idMedicamentDelivre: id,
  quantiteDelivree: z.coerce.number().int().positive().optional(),
  motif: z.string().trim().min(5).max(300),
}).strict();

/** Refuser une ligne (EF-07-05). Rien ne sort du stock, et on dit pourquoi. */
export const refuserLigneSchema = z.object({
  motif: z.string().trim().min(5).max(300),
}).strict();

// EF-07-01. Le service compare en majuscules : la casse saisie au comptoir ne
// doit pas faire echouer un controle legitime.
export const verifierOrdonnanceSchema = z.object({
  numero: z.string().trim().regex(/^OR-\d{4}-\d{6}$/i, 'Numero d ordonnance invalide'),
  codeVerification: z.string().trim().min(4).max(12),
}).strict();

// EF-05-05 : demande d'analyse des alertes avant prescription.
export const alertesPrescriptionSchema = z.object({
  idMedicament: id,
}).strict();

// ── P6 : commande pharmacie (EF-07) ──────────────────────────────────

export const repondreDisponibiliteSchema = z.object({
  // Une pharmacie prend tout, ou refuse. Ne servir qu'une partie se propose
  // par sa propre route : le patient doit l'accepter.
  aTousLesProduits: z.boolean(),
}).strict();

/** Les lignes d'ordonnance qu'une pharmacie peut servir, et elles seules. */
export const propositionPartielleSchema = z.object({
  lignes: z.array(id).min(1, 'Choisissez au moins un produit').max(50),
}).strict();

/** Le choix du patient devant une proposition partielle. */
export const reponsePartielleSchema = z.object({
  reponse: z.enum(['ACCEPTER_ET_RELANCER', 'ACCEPTER_SEUL', 'REFUSER']),
}).strict();

export const retirerPriseEnChargeSchema = z.object({
  // Le patient attend une explication, pas un desistement muet.
  motif: z.string().trim().min(5).max(300),
}).strict();

export const choisirModeRemiseSchema = z.object({
  mode: z.enum(['RETRAIT_PHARMACIE', 'LIVRAISON']),
  // EF-10-09 : exigee pour une livraison ; le service en verifie les regles.
  livraisonSouhaiteeA: z.string().datetime().optional(),
}).strict();

/** EF-10-09 : le patient change l'heure de sa livraison. */
export const heureLivraisonSchema = z.object({
  livraisonSouhaiteeA: z.string().datetime(),
}).strict();

export const annulerCommandeSchema = z.object({
  // Le meme minimum que la retractation : le patient attend une explication,
  // et la base l'exige aussi.
  motif: z.string().trim().min(5).max(300),
}).strict();

// P8-a : seules les informations necessaires a une course sont acceptees.
export const proposerOffreCourseSchema = z.object({
  prixGnf: positiveInt,
  delaiMinutes: positiveInt,
}).strict();

export const choisirOffreCourseSchema = z.object({
  idOffre: id,
}).strict();

export const renoncerLivraisonSchema = z.object({
  motif: z.string().trim().min(5).max(300),
}).strict();

export const remettreAuMotardSchema = z.object({
  qrCodeScanne: z.string().trim().min(1).max(128),
}).strict();

export const confirmerReceptionCourseSchema = z.object({}).strict().optional();

/** EF-10-06 : le QR code du bon (jeton), ou son code a six chiffres avec la course. */
export const receptionBonSchema = z.object({
  jeton: z.string().trim().min(10).max(500).optional(),
  idCourse: id.optional(),
  code: z.string().trim().regex(/^\d{6}$/, 'Le code fait six chiffres').optional(),
  resultat: z.enum(['TOUT_RECU', 'PROBLEME']),
  detail: z.string().trim().max(500).optional(),
}).strict().superRefine((d, ctx) => {
  if (!d.jeton && !(d.idCourse && d.code)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['code'], message: 'Scannez le QR code du bon, ou tapez son code a six chiffres' });
  }
  if (d.resultat === 'PROBLEME' && (d.detail ?? '').length < 5) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['detail'], message: 'Dites en quelques mots ce qui ne va pas' });
  }
});

/** EF-10-10 : la position du livreur pendant la livraison. */
export const positionLivreurSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
}).strict();

/** EF-10-08 : le livreur n'a pas pu remettre le colis. */
export const echecLivraisonSchema = z.object({
  motif: z.enum(['ABSENT', 'INJOIGNABLE', 'REFUS', 'ADRESSE_INTROUVABLE', 'AUTRE']),
  detail: z.string().trim().max(500).optional(),
}).strict().superRefine((d, ctx) => {
  if (d.motif === 'AUTRE' && (d.detail ?? '').length < 5) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['detail'], message: 'Precisez ce qui s est passe' });
  }
});

export const receptionParPharmacieSchema = z.object({
  motif: z.string().trim().min(10).max(500),
}).strict();

/**
 * Payer le panier d'une commande.
 *
 * **Aucun montant.** Il est fige en base au chiffrage ; un montant qui vient
 * du navigateur est un montant qu'on peut baisser.
 */
/** Le numero de recu du comptoir : ce qui permet de rapprocher la caisse. */
export const encaisserCommandeSchema = z.object({
  referenceOperateur: z.string().trim().min(3).max(120),
}).strict();

export const payerCommandeSchema = z.object({
  // Les memes trois valeurs que `initierPaiementSchema`, parce que c'est
  // l'enum `ModePaiement` de la base. Une premiere version en inventait
  // sept — carte, virement, deux operateurs qui n'existent pas ici — et le
  // schema aurait accepte des valeurs que Prisma aurait refusees.
  modePaiement: z.enum(['ORANGE_MONEY', 'MTN_MOMO', 'ESPECES']),
  numeroOperateur: z.string().trim().min(6).max(30).optional(),
}).strict();

/**
 * Ouvrir la consultation d'une visite.
 *
 * **Aucun patient dans le corps** : il vient de l'episode. Le redemander
 * ouvrirait la porte a une consultation rattachee a une visite qui parle
 * d'autre chose. Le motif est optionnel et vaut par defaut celui de la visite.
 */
/**
 * Paiement avant consultation (2026-12-26) : la dispense et son motif. AUTRE
 * se justifie en clair ; la facture reste due dans tous les cas.
 */
export const dispensePaiementSchema = z.object({
  motif: z.enum(['URGENCE', 'ENFANT', 'PERSONNE_AGEE', 'AUTRE']),
  detail: z.string().trim().max(300).optional(),
}).strict().refine((d) => d.motif !== 'AUTRE' || (d.detail ?? '').length >= 3, {
  message: 'Dites pourquoi le patient est dispense de payer avant la consultation',
  path: ['detail'],
});

export const ouvrirConsultationSchema = z.object({
  motifPrincipal: z.string().trim().min(2).max(500).optional(),
  dispensePaiement: dispensePaiementSchema.optional(),
}).strict();

export const createConsultationSchema = z.object({
  idPatient: id,
  motifPrincipal: z.string().trim().min(2).max(500),
  symptomes: z.array(z.string().trim().min(1).max(120)).optional(),
}).strict();

export const vitalsSchema = z.object({
  temperature: z.coerce.number().min(20).max(45).optional(),
  poidsKg: z.coerce.number().positive().max(300).optional(),
  tailleCm: z.coerce.number().positive().max(250).optional(),
  perimetreBrachial: z.coerce.number().positive().max(80).optional(),
  tensionSystolique: z.coerce.number().int().positive().max(300).optional(),
  tensionDiastolique: z.coerce.number().int().positive().max(200).optional(),
  frequenceCardiaque: z.coerce.number().int().positive().max(250).optional(),
  frequenceRespiratoire: z.coerce.number().int().positive().max(120).optional(),
  spo2: z.coerce.number().min(0).max(100).optional(),
  glycemie: z.coerce.number().positive().max(50).optional(),
}).strict();

/**
 * Un passage de l'infirmier : les memes bornes que les constantes d'une
 * consultation, et le soin fait. Le service refuse un passage vide.
 */
export const soinInfirmierSchema = vitalsSchema
  .omit({ tailleCm: true, perimetreBrachial: true })
  .extend({ note: z.string().trim().max(2000).optional() })
  .strict();

export const diagnosticSchema = z.object({
  libelle: z.string().trim().min(2).max(200),
  codeIcd11: z.string().trim().max(50).optional(),
  typeDiagnostic: z.enum(['PRINCIPAL', 'DIFFERENTIEL', 'SECONDAIRE']).optional(),
  severite: z.enum(['LEGER', 'MODERE', 'SEVERE', 'CRITIQUE']).optional(),
  source: z.enum(['IA_LOCALE', 'IA_CLAUDE', 'MEDECIN', 'ASC']),
}).strict();

export const ordonnanceSchema = z.object({
  idMedicament: id,
  posologie: z.string().trim().min(1).max(300),
  frequence: z.string().trim().min(1).max(120),
  dureeJours: positiveInt.max(365),
  quantite: positiveInt.max(10000).optional(),
  instructions: z.string().trim().max(500).optional(),
  // EF-05-06 : pourquoi le prescripteur passe outre une alerte. Une longueur
  // minimale evite le « ok » qui ne documente rien.
  motifDepassement: z.string().trim().min(5).max(500).optional(),
  // EF-05-09 : le plafond reel vient du parametre systeme ; ici on borne
  // seulement pour ne pas accepter n'importe quel entier.
  renouvellementsAutorises: z.coerce.number().int().min(0).max(24).optional(),
}).strict();

export const referralSchema = z.object({
  idStructureCible: id,
  urgence: z.enum(['ROUTINE', 'URGENT', 'URGENCE_VITALE']),
  resumeClinique: z.string().trim().min(10).max(3000),
}).strict();

export const initierPaiementSchema = z.object({
  idConsultation: id,
  montantGnf: positiveInt.max(10_000_000),
  modePaiement: z.enum(['ORANGE_MONEY', 'MTN_MOMO', 'ESPECES']),
  numeroOperateur: z.string().trim().min(6).max(30).optional(),
}).strict();

export const confirmerPaiementSchema = z.object({
  referenceOperateur: z.string().trim().min(3).max(120),
}).strict();

export const syncChangesQuerySchema = z.object({
  since: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Date invalide').optional(),
  limit: z.coerce.number().int().positive().max(500).optional(),
  scope: z.string().trim().min(1).max(80).optional(),
}).strict();

const syncOperationSchema = z.enum(['CREATE', 'UPDATE', 'DELETE']);

export const syncPushSchema = z.object({
  mutations: z.array(z.object({
    clientMutationId: z.string().trim().min(8).max(120),
    deviceId: z.string().trim().min(2).max(120).optional(),
    entityType: z.string().trim().min(2).max(80),
    entityId: z.string().trim().min(1).max(120).optional(),
    operation: syncOperationSchema,
    payload: z.record(z.string(), z.unknown()),
    baseVersion: z.coerce.number().int().positive().optional(),
  }).strict()).min(1).max(100),
}).strict();

export const triageSchema = z.object({
  ageAnnees: z.coerce.number().int().min(0).max(130).optional(),
  symptomes: z.array(z.string().trim().min(1).max(120)).min(1).max(40),
  constantes: z.object({
    temperature: z.coerce.number().min(20).max(45).optional(),
    spo2: z.coerce.number().min(0).max(100).optional(),
    frequenceRespiratoire: z.coerce.number().int().positive().max(120).optional(),
    frequenceCardiaque: z.coerce.number().int().positive().max(250).optional(),
    tensionSystolique: z.coerce.number().int().positive().max(300).optional(),
    glycemie: z.coerce.number().positive().max(50).optional(),
  }).strict().optional(),
}).strict();

export const consentSchema = z.object({
  scope: z.enum(['DOSSIER_MEDICAL', 'FHIR_EXPORT', 'RAPPELS_SMS', 'RECHERCHE_ANONYMISEE']),
  actif: z.boolean(),
  source: z.string().trim().min(2).max(40).optional(),
  commentaire: z.string().trim().max(500).optional(),
}).strict();

export const ussdSessionSchema = z.object({
  sessionId: z.string().trim().min(3).max(120),
  phoneNumber: phone,
  text: z.string().max(500).optional().default(''),
}).strict();

/** Le patient choisit son code PIN USSD ; son mot de passe est exige. */
export const definirPinUssdSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'Le code PIN doit contenir 4 chiffres'),
  motDePasse: z.string().min(1).max(128),
}).strict();

export const createVaccinationSchema = z.object({
  idPatient: id,
  vaccinNom: z.string().trim().min(2).max(120),
  codeEpi: z.string().trim().max(40).optional(),
  numeroLot: z.string().trim().max(80).optional(),
  siteInjection: z.string().trim().max(120).optional(),
  reaction: z.string().trim().max(500).optional(),
  dateProchaineD: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Date invalide').optional(),
}).strict();

export const updateVaccinationSchema = z.object({
  reaction: z.string().trim().max(500).optional(),
  urlCertificat: z.string().url().optional(),
  dateProchaineD: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Date invalide').optional(),
}).strict();

export const createAscStockSchema = z.object({
  idMedicament: id,
  quantite: nonNegativeInt,
  unite: z.string().trim().min(1).max(40).optional(),
  seuilAlerte: nonNegativeInt.optional(),
  datePeremption: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Date invalide').optional(),
}).strict();

export const updateAscStockSchema = z.object({
  quantite: nonNegativeInt.optional(),
  seuilAlerte: nonNegativeInt.optional(),
  datePeremption: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Date invalide').optional(),
}).strict();

export const sendSmsMasseSchema = z.object({
  prefecture: z.string().trim().min(1).max(80),
  message: z.string().trim().min(1).max(480),
}).strict();

/**
 * Valider et signer une consultation.
 *
 * **`idOrdonnances` manquait ici alors que le service le lit** pour signer les
 * ordonnances choisies. Le schema etant `.strict()`, la cle faisait rejeter
 * tout le corps : l'ecran de validation du medecin recevait 400 a chaque
 * tentative, et c'est le seul qu'il ait. `ValiderConsultationDto`
 * (shared-types) decrivait le bon contrat depuis le debut.
 */
export const validerConsultationSchema = z.object({
  notesMedecin: z.string().trim().max(3000).optional(),
  tarifGnf: z.coerce.number().int().min(0).max(10_000_000).optional(),
  idOrdonnances: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
}).strict();

// `motifRefus` : nom du champ dans RepondreReferencementDto (shared-types) et
// dans medecin.service ; le schema strict rejetait la cle sous l'ancien nom.
export const repondreReferencementSchema = z.object({
  statut: z.enum(['ACCEPTE', 'REFUSE', 'COMPLETE']),
  motifRefus: z.string().trim().max(1000).optional(),
}).strict();

// ─── Parametres systeme (super-admin) ────────────────────────────────────────
// Bornes alignees sur les curseurs de la page Parametres du web.
const texteCourt = z.string().trim().max(120);
const emailOuVide = z.string().trim().max(160).refine((v) => v === '' || z.string().email().safeParse(v).success, 'Adresse e-mail invalide');
const urlOuVide = z.string().trim().max(300).refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'URL invalide (http:// ou https://)');
const telephoneOuVide = z.string().trim().max(30).refine((v) => v === '' || /^[+0-9 ().-]{6,30}$/.test(v), 'Numéro de téléphone invalide');

/** Les textes des ecrans (2026-12-12) : les regles fines sont dans le service. */
export const publierTexteSiteSchema = z.object({
  cle: z.string().max(200),
  langue: z.enum(['fr', 'en']),
  valeur: z.string().max(5000).nullable(),
  origine: z.string().max(5000),
});

export const updateParametresSystemeSchema = z.object({
  identite: z.object({
    nom: z.string().trim().min(2).max(60),
    nomCourt: z.string().trim().max(20).regex(/^[A-Za-z0-9 .-]*$/, 'Lettres non accentuées et chiffres uniquement (SMS)'),
    slogan: texteCourt,
    logoUrl: logoOuVide,
    adresse: z.string().trim().max(200),
    ville: texteCourt,
    pays: texteCourt,
    telephone: telephoneOuVide,
    telephoneSupport: telephoneOuVide,
    emailContact: emailOuVide,
    emailSupport: emailOuVide,
    emailExpediteur: z.string().trim().max(60),
    siteWeb: urlOuVide,
    facebook: urlOuVide,
    whatsapp: telephoneOuVide,
    copyright: texteCourt,
    devise: z.string().trim().length(3).toUpperCase(),
  }).partial().strict().optional(),
  facturation: z.object({
    paiementOrangeMoney: z.boolean(),
    paiementMomo: z.boolean(),
    modeDemo: z.boolean(),
  }).partial().strict().optional(),
  securite: z.object({
    consentementDefaut: z.boolean(),
  }).partial().strict().optional(),
  alertes: z.object({
    seuilPaludisme: z.coerce.number().int().min(1).max(500),
    seuilEbola: z.coerce.number().int().min(1).max(50),
    activerIA: z.boolean(),
  }).partial().strict().optional(),
  sync: z.object({
    offlineMode: z.boolean(),
    frequenceMinutes: z.coerce.number().int().min(1).max(1440),
    ussdTimeoutSecondes: z.coerce.number().int().min(30).max(3600),
  }).partial().strict().optional(),

  // Ces deux sections manquaient. Le schema etant `.strict()`, l'onglet
  // « Ordonnances » de l'ecran d'administration envoyait un corps rejete en
  // 400 : il s'affichait, son bouton repondait, et rien ne s'enregistrait.
  // Constate le 2026-10-02 en ajoutant la section « pharmacie ».
  prescription: z.object({
    dureeValiditeJours: z.coerce.number().int().min(1).max(365),
    longueurCodeVerification: z.coerce.number().int().min(4).max(12),
    signatureObligatoire: z.boolean(),
    dureeValiditeReglementeJours: z.coerce.number().int().min(1).max(365),
    renouvellementsMax: z.coerce.number().int().min(0).max(24),
  }).partial().strict().optional(),

  pharmacie: z.object({
    categoriesExigeantOrdonnance: z.array(z.enum([
      'MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE',
      'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
    ])).max(8),
  }).partial().strict().optional(),

  // M5 : delai avant d'ouvrir un appel sans preneur a toute la prefecture.
  zones: z.object({
    delaiElargissementCommandeMinutes: z.coerce.number().int().min(1).max(1440),
    delaiElargissementCourseMinutes: z.coerce.number().int().min(1).max(1440),
    // R1 : au-dela, l'appel s'arrete (sans pharmacie, sans motard).
    delaiFinalCommandeMinutes: z.coerce.number().int().min(3).max(4320),
    delaiFinalCourseMinutes: z.coerce.number().int().min(3).max(4320),
  }).partial().strict().optional(),

  // Lot T1 : la consultation en ligne, et le numero d'urgence affiche.
  teleconsultation: z.object({
    ouverte: z.boolean(),
    numeroUrgence: z.string().trim().max(20).regex(/^[0-9+ ]*$/, 'Chiffres, espaces et + seulement'),
  }).partial().strict().optional(),

  // M1 : le pays de l'installation et son decoupage administratif. La
  // coherence d'ensemble (niveau d'elargissement plus large que le niveau de
  // base) se verifie apres fusion, dans le service.
  pays: z.object({
    code: z.string().trim().regex(/^[A-Z]{2}$/, 'Code pays ISO a deux lettres majuscules'),
    nom: z.string().trim().min(1).max(80),
    indicatifTelephone: z.string().trim().regex(/^\+\d{1,4}$/, 'Indicatif de la forme +224'),
    // R14 : de 6 a 12 chiffres selon les pays (UIT : 15 au plus, indicatif compris).
    longueurNumero: z.coerce.number().int().min(6).max(12),
    niveaux: z.array(z.object({
      code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,29}$/, 'Code en minuscules, sans espace'),
      libelles: z.object({
        fr: z.string().trim().min(1).max(40),
        en: z.string().trim().min(1).max(40).optional(),
        pt: z.string().trim().min(1).max(40).optional(),
      }).strict(),
    }).strict()).min(2).max(6),
    niveauBase: z.string().trim().min(1).max(30),
    niveauElargissement: z.string().trim().min(1).max(30),
  }).partial().strict().optional(),
}).strict();

// ─── P1 Hopital : episodes de soins et demandes d'analyse (EF-03) ────────────
const texteLibre = (max: number) => z.string().trim().max(max);

export const createEpisodeSchema = z.object({
  idPatient: id,
  motif: z.string().trim().min(3).max(300),
  service: texteLibre(120).optional(),
  idResponsable: id.optional(),
  notes: texteLibre(2000).optional(),
  // Lot 2 de l'argent des cliniques : la consultation facturee des l'admission.
  idActeConsultation: id.optional(),
  // 2026-12-26 : le patient voit le medecin avant d'avoir paye.
  dispensePaiement: dispensePaiementSchema.optional(),
}).strict();

/** Lot 2 : un acte ajoute a la facture de la visite. */
export const ajouterActeFactureSchema = z.object({
  idActe: id,
  quantite: z.number().int().min(1).max(100).optional(),
}).strict();

export const annulerLigneFactureSchema = z.object({
  motif: z.string().trim().min(3).max(300),
}).strict();

export const updateEpisodeSchema = z.object({
  motif: z.string().trim().min(3).max(300).optional(),
  service: texteLibre(120).optional(),
  idResponsable: id.nullable().optional(),
  notes: texteLibre(2000).nullable().optional(),
  statut: z.enum(['OUVERT', 'EN_COURS']).optional(),
}).strict();

// `prevuLe` a ete retire le 2026-09-30 : l'accueil oriente, le medecin fixe
// le creneau (addendum, point 3). `.strict()` fait donc echouer un ancien
// appel qui enverrait encore une date, plutot que de l'ignorer en silence.
export const orientationSchema = z.object({
  service: texteLibre(120).optional(),
  idMedecin: id.optional(),
  motif: texteLibre(300).optional(),
}).strict().refine((v) => v.idMedecin || v.service, { message: 'Indiquez un medecin ou un service' });

// Lot O2 (2026-12-05) : le motif est obligatoire, l ancien medecin le lira.
export const changerMedecinSchema = z.object({
  idMedecin: id,
  motif: z.string().trim().min(3, 'Indiquez le motif du changement').max(500),
  service: texteLibre(120).optional(),
}).strict();

export const annulerOrientationSchema = z.object({
  motif: z.string().trim().min(3, 'Indiquez le motif de l annulation').max(500),
}).strict();

export const createDemandeAnalyseSchema = z.object({
  idLaboratoire: id,
  urgence: z.enum(['ROUTINE', 'URGENT', 'URGENCE_VITALE']).optional(),
  indicationClinique: texteLibre(1000).optional(),
  consignesPatient: texteLibre(1000).optional(),
  examens: z.array(z.object({ idExamen: id, commentaire: texteLibre(300).optional() }).strict()).min(1).max(40),
}).strict();

// Une prescription repartie : un envoi par laboratoire, deux a quatre, chaque
// laboratoire et chaque examen une seule fois.
export const createDemandesRepartiesSchema = z.object({
  urgence: z.enum(['ROUTINE', 'URGENT', 'URGENCE_VITALE']).optional(),
  indicationClinique: texteLibre(1000).optional(),
  consignesPatient: texteLibre(1000).optional(),
  envois: z.array(z.object({
    idLaboratoire: id,
    examens: z.array(z.object({ idExamen: id, commentaire: texteLibre(300).optional() }).strict()).min(1).max(40),
  }).strict()).min(2).max(4),
}).strict()
  .refine((d) => new Set(d.envois.map((e) => e.idLaboratoire)).size === d.envois.length, {
    message: 'Chaque laboratoire ne figure qu\'une fois', path: ['envois'],
  })
  .refine((d) => {
    const ids = d.envois.flatMap((e) => e.examens.map((x) => x.idExamen));
    return new Set(ids).size === ids.length;
  }, { message: 'Chaque examen ne part que vers un laboratoire', path: ['envois'] });

/**
 * Les laboratoires proposes au medecin, avec la couverture des examens coches.
 *
 * `examens` est facultatif : a l'ouverture de l'ecran, rien n'est encore coche
 * et la liste se rend sans couverture.
 */
export const choixLaboratoiresQuerySchema = z.object({
  examens: z.union([z.string(), z.array(z.string())]).optional(),
  toutLePays: z.coerce.boolean().optional(),
}).strict();

/** La declaration complete du plateau technique, en un geste. */
export const declarerPlateauSchema = z.object({
  examens: z.array(z.object({
    idExamen: id,
    realise: z.boolean(),
    delaiHeures: z.coerce.number().int().positive().max(2160).nullish(),
    prixGnf: z.coerce.number().int().positive().max(10_000_000).nullish(),
  }).strict()).max(500),
}).strict();

export const conseillerStructureSchema = z.object({
  idStructureConseillee: id,
}).strict();

/**
 * Le depot de pieces sur une structure deja creee.
 *
 * Les fichiers eux-memes passent par multer, pas par zod : seuls les libelles
 * des pieces `AUTRE` arrivent en corps. La cle est le type de piece.
 */
export const deposerPiecesSchema = z.object({
  libelles: z.record(z.string().trim().min(1).max(120), z.string().trim().min(1).max(120)).optional(),
}).strict();

export const annulerDemandeSchema = z.object({
  motif: z.string().trim().min(3).max(300),
}).strict();

export const episodesQuerySchema = paginationQuerySchema.extend({
  statut: z.enum(['OUVERT', 'EN_COURS', 'CLOS', 'ANNULE']).optional(),
  q: z.string().trim().max(100).optional(),
});

// ── P2 — Laboratoire (EF-04) ─────────────────────────────────────────
const lieuPrelevement = z.enum(['SUR_PLACE', 'DOMICILE']);

export const fileLaboQuerySchema = paginationQuerySchema.extend({
  statut: z.enum(['TRANSMISE', 'RECUE', 'PRELEVEE', 'EN_ANALYSE', 'VALIDEE', 'ANNULEE']).optional(),
  q: z.string().trim().max(100).optional(),
  // Lot O1 : les miennes, ou celles que personne n a.
  confiee: z.enum(['MOI', 'PERSONNE']).optional(),
});

export const planifierPrelevementSchema = z.object({
  lieu: lieuPrelevement,
  creneau: z.string().datetime({ offset: true }).optional(),
}).strict();

export const enregistrerPrelevementSchema = z.object({
  echantillons: z.array(z.object({ specimen: z.string().trim().min(2).max(40), commentaire: texteLibre(300).optional() }).strict()).max(20).optional(),
  lieu: lieuPrelevement.optional(),
}).strict();

export const saisirResultatsSchema = z.object({
  resultats: z.array(z.object({
    idLigne: id.optional(),
    codeLoinc: z.string().trim().min(1).max(20).optional(),
    valeur: z.string().trim().min(1).max(200),
    unite: z.string().trim().max(30).optional(),
    commentaire: texteLibre(500).optional(),
    idEchantillon: id.optional(),
    interpretation: z.enum(['NORMAL', 'ANORMAL', 'CRITIQUE']).optional(),
  }).strict().refine((r) => r.idLigne || r.codeLoinc, { message: 'Indiquez idLigne ou codeLoinc' })).min(1).max(100),
}).strict();

export const validerResultatsSchema = z.object({
  commentaire: texteLibre(2000).optional(),
}).strict();

export const evolutionQuerySchema = z.object({
  codeLoinc: z.string().trim().min(1).max(20),
  idPatient: id.optional(),
});

// La description d'une image des pages publiques : une phrase, ou rien.
export const decrireVisuelSchema = z.object({
  description: z.string().max(400),
}).strict();

// Les couleurs de l'interface : une palette de la liste fermee, rien d'autre.
export const changerPaletteSchema = z.object({
  palette: z.enum(PALETTES_STRUCTURE),
});

export const notificationsQuerySchema = paginationQuerySchema.extend({
  lu: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

// ── Assurance et tiers payant (EF-09, addendum point 5) ──────────────

const categorieProduit = z.enum([
  'MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE',
  'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
]);

export const verifierEligibiliteSchema = z.object({
  idPatient: id,
}).strict();

export const simulerPriseEnChargeSchema = z.object({
  jetonCarteAssurance: jetonCarte,
  lignes: z.array(z.object({
    idMedicament: id,
    libelle: z.string().trim().min(1).max(200),
    categorie: categorieProduit,
    montantGnf: nonNegativeInt.max(1_000_000_000),
  })).min(1).max(100),
  montantNetGnf: nonNegativeInt.max(1_000_000_000),
}).strict();

/**
 * Une compagnie d'assurance creee en une fois : sa structure, son dossier, la
 * compagnie et le compte de son responsable.
 *
 * L'email du responsable est **exige** : un assureur est un professionnel, il
 * se connecte par son email et recoit un code a usage unique. Sans email, le
 * compte cree ne pourrait jamais servir.
 */
const assuranceBase = z.object({
  nom: z.string().trim().min(2).max(160),
  prefecture: z.string().trim().min(1).max(80),
  commune: z.string().trim().min(1).max(80),
  quartier: z.string().trim().max(80).optional(),
  ...identifiantsReglementaires,
  adresse: z.string().trim().max(200).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  telephone: phone.optional(),
  // Le code figure sur la carte de l'assure : court, sans espace, lisible.
  code: z.string().trim().min(2).max(16).regex(/^[A-Za-z0-9-]+$/, 'Lettres, chiffres et tirets uniquement'),
  modeEchange: z.enum(['MANUEL', 'PORTAIL', 'API']).optional(),
  responsable: z.object({
    prenom: z.string().trim().min(1).max(80),
    nom: z.string().trim().min(1).max(80),
    telephone: phone,
    email: z.string().trim().toLowerCase().email().max(160),
  }).strict(),
}).strict();

export const creerAssuranceSchema = assuranceBase.refine(pasLePointZero, messagePointZero);

// `exclu` et `tauxPourcent` ensemble seraient contradictoires ; le service le
// refuse, et une contrainte SQL le refuse aussi.
export const creerRegleCouvertureSchema = z.object({
  categorie: categorieProduit,
  exclu: z.boolean().optional(),
  tauxPourcent: z.coerce.number().int().min(0).max(100).optional(),
  plafondLigneGnf: nonNegativeInt.max(1_000_000_000).optional(),
  dateEffet: z.string().optional(),
}).strict();

export const verifierCarteAssuranceSchema = z.object({
  jetonCarte,
}).strict();

const dateAssurance = z.string().min(1).refine((value) => !Number.isNaN(Date.parse(value)), 'Date invalide');

const finApresDebut = (value: { dateEffet?: string; dateFin?: string }) =>
  !value.dateFin || !value.dateEffet || Date.parse(value.dateFin) >= Date.parse(value.dateEffet);
const messageFinApresDebut = {
  message: 'La date de fin doit etre posterieure ou egale a la date d’effet.',
  path: ['dateFin'],
};
const graceJours = z.coerce.number().int().min(0).max(90).optional();
/** Un contrat dure au moins un jour : sa fin suit strictement son effet. */
const contratFinApresDebut = (value: { dateEffet?: string; dateFin?: string }) =>
  !value.dateFin || !value.dateEffet || Date.parse(value.dateFin) > Date.parse(value.dateEffet);
const messageContratFinApresDebut = {
  message: 'La date de fin doit etre posterieure a la date d’effet.',
  path: ['dateFin'],
};

export const creerContratCollectifSchema = z.object({
  entreprise: z.object({
    raisonSociale: z.string().trim().min(2).max(160),
    identifiantLegal: z.string().trim().min(2).max(80).optional(),
    telephone: z.string().trim().max(40).optional(),
    email: z.string().trim().email().max(120).optional(),
  }).strict(),
  numeroContrat: z.string().trim().min(2).max(80),
  nomRegime: z.string().trim().min(2).max(120),
  tauxBasePourcent: z.coerce.number().int().min(0).max(100),
  plafondAnnuelGnf: nonNegativeInt.max(1_000_000_000).optional(),
  franchiseGnf: nonNegativeInt.max(1_000_000_000).optional(),
  dateEffet: dateAssurance,
  dateFin: dateAssurance,
  carenceJours: z.coerce.number().int().min(0).max(365).optional(),
  periodeGraceJours: graceJours,
}).strict().refine(contratFinApresDebut, messageContratFinApresDebut);

export const creerContratIndividuelSchema = z.object({
  idPatient: id,
  numeroPolice: z.string().trim().min(2).max(60),
  tauxBasePourcent: z.coerce.number().int().min(0).max(100).optional(),
  plafondAnnuelGnf: nonNegativeInt.max(1_000_000_000).optional(),
  franchiseGnf: nonNegativeInt.max(1_000_000_000).optional(),
  dateEffet: dateAssurance,
  dateFin: dateAssurance.optional(),
  carenceJours: z.coerce.number().int().min(0).max(365).optional(),
  periodeGraceJours: graceJours,
}).strict().refine(contratFinApresDebut, messageContratFinApresDebut);

export const creerAdhesionAssuranceSchema = z.object({
  idPatient: id,
  numeroAdherent: z.string().trim().min(2).max(80),
  dateEffet: dateAssurance.optional(),
  dateFin: dateAssurance.optional(),
}).strict().refine(finApresDebut, messageFinApresDebut);

export const terminerAdhesionSchema = z.object({
  motif: z.string().trim().min(5).max(500),
  dateEffet: dateAssurance.optional(),
}).strict();

export const renouvelerContratSchema = z.object({
  dateFin: dateAssurance,
}).strict();

export const creerReglePoliceSchema = z.object({
  typeCouverture: z.enum(['INDIVIDUELLE', 'COLLECTIVE']),
  idContrat: id,
  categorie: categorieProduit,
  exclu: z.boolean().optional(),
  tauxPourcent: z.coerce.number().int().min(0).max(100).optional(),
  plafondLigneGnf: nonNegativeInt.max(1_000_000_000).optional(),
  dateEffet: dateAssurance.optional(),
}).strict();

// ── Fiches d'identite des personnes assurees ─────────────────────────

const dateDuJourOuAvant = dateAssurance.refine((v) => Date.parse(v) <= Date.now(), 'La date ne peut pas etre dans le futur');

const champsPersonneAssuree = {
  nom: z.string().trim().min(1).max(80),
  prenoms: z.string().trim().min(1).max(120),
  sexe: z.enum(['M', 'F']),
  dateNaissance: dateDuJourOuAvant.refine((v) => Date.parse(v) >= Date.parse('1900-01-01'), 'Date de naissance invalide'),
  lieuNaissance: z.string().trim().min(2).max(120),
  nationalite: z.string().trim().min(2).max(60),
  typePiece: z.nativeEnum(TypePieceIdentite),
  numeroPiece: z.string().trim().min(3).max(40),
  dateDelivrancePiece: dateDuJourOuAvant.optional(),
  dateExpirationPiece: dateAssurance.optional(),
  adresse: z.string().trim().max(200).optional(),
};

const expirationApresDelivrance = (v: { dateDelivrancePiece?: string; dateExpirationPiece?: string }) =>
  !v.dateDelivrancePiece || !v.dateExpirationPiece || Date.parse(v.dateExpirationPiece) > Date.parse(v.dateDelivrancePiece);
const messageExpiration = {
  message: 'La date d’expiration de la piece doit suivre sa date de delivrance.',
  path: ['dateExpirationPiece'],
};

export const personneAssureeSchema = z.object({
  ...champsPersonneAssuree,
  telephone: phone,
  prefecture: z.string().trim().min(2).max(80),
}).strict().refine(expirationApresDelivrance, messageExpiration);

export const modifierPersonneAssureeSchema = z.object(champsPersonneAssuree)
  .partial().strict()
  .refine((v) => Object.keys(v).length > 0, 'Aucune modification')
  .refine(expirationApresDelivrance, messageExpiration);

export const ajouterTravailleurSchema = z.object({
  personne: personneAssureeSchema,
  numeroAdherent: z.string().trim().min(2).max(80),
  dateEffet: dateAssurance.optional(),
  dateFin: dateAssurance.optional(),
}).strict().refine(finApresDebut, messageFinApresDebut);

export const assurerPersonneSchema = z.object({
  personne: personneAssureeSchema,
  police: z.object({
    numeroPolice: z.string().trim().min(2).max(60),
    tauxBasePourcent: z.coerce.number().int().min(0).max(100).optional(),
    plafondAnnuelGnf: nonNegativeInt.max(1_000_000_000).optional(),
    franchiseGnf: nonNegativeInt.max(1_000_000_000).optional(),
    dateEffet: dateAssurance,
    dateFin: dateAssurance.optional(),
    carenceJours: z.coerce.number().int().min(0).max(365).optional(),
    periodeGraceJours: graceJours,
  }).strict().refine(contratFinApresDebut, messageContratFinApresDebut),
}).strict();

/** La liste du personnel : un CSV entier, borne a un millier de lignes environ. */
export const importerTravailleursSchema = z.object({
  contenu: z.string().min(1).max(500_000),
}).strict();

// ── Referentiels importables (EF-12-03) ──────────────────────────────
//
// Le contenu est un CSV entier : la borne haute est volontairement large
// (2 Mo), un referentiel national comptant des milliers de lignes. Au-dela,
// c'est un envoi de fichier qu'il faudra, pas un corps JSON.
// --- Journal d audit : recherche et export (EF-12-05) ---------------
//
// Les criteres arrivent en chaine de requete. Le schema reste `.strict()` :
// un critere mal orthographe doit se voir, pas s ignorer en silence et rendre
// un resultat trop large a une enquete.
//
// La liste des roles vient de l enumere Prisma plutot que d une copie : une
// copie se serait desynchronisee au premier role ajoute, et le filtre aurait
// refuse un role parfaitement valide.
//
// Il s applique a `req.query` via `validateQuery`, donc **toutes les valeurs
// arrivent en chaines** : les booleens sont lus depuis « true »/« false » et
// les nombres sont convertis. Une premiere version recopiait les criteres a
// la main dans le routeur, ce qui ecartait les cles inconnues avant que Zod
// ne les voie : `.strict()` ne servait a rien, et `echecSeulement` mal
// orthographie passait en silence avec un resultat trop large. Verifie contre
// l API reelle.
const booleenDeRequete = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

// --- Identito-vigilance (EF-01-04/10) -------------------------------
//
// Le numero de piece et le lieu de naissance sont exiges : ce sont eux que la
// contrainte SQL reclame pour une identite verifiee. Les redire ici permet de
// refuser tot, avec un message utile, plutot que de laisser remonter une
// violation de contrainte.
export const verifierIdentiteSchema = z.object({
  typePiece: z.nativeEnum(TypePieceIdentite),
  numeroPiece: z.string().trim().min(3).max(60),
  lieuNaissance: z.string().trim().min(2).max(120),
  nomMere: z.string().trim().min(2).max(120).optional(),
  remplacerPiece: z.boolean().optional(),
}).strict();

export const noterTraitsSchema = z.object({
  lieuNaissance: z.string().trim().min(2).max(120).optional(),
  nomMere: z.string().trim().min(2).max(120).optional(),
}).strict();

// R15 : le patient demande une correction ; l'accueil l'accepte ou la refuse.
export const demanderCorrectionIdentiteSchema = z.object({
  prenom: z.string().trim().min(1).max(80).optional(),
  nom: z.string().trim().min(1).max(80).optional(),
  sexe: z.enum(['M', 'F']).optional(),
  dateNaissance: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date AAAA-MM-JJ').optional(),
  justification: z.string().trim().min(10).max(500),
}).strict();

export const accepterDemandeCorrectionSchema = z.object({
  motif: z.string().trim().min(10).max(500),
}).strict();

export const refuserDemandeCorrectionSchema = z.object({
  reponse: z.string().trim().min(10).max(500),
}).strict();

// R15 : correction tracee de l'identite par l'accueil ou l'administration.
export const corrigerIdentiteSchema = z.object({
  prenom: z.string().trim().min(1).max(80).optional(),
  nom: z.string().trim().min(1).max(80).optional(),
  sexe: z.enum(['M', 'F']).optional(),
  dateNaissance: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date AAAA-MM-JJ').optional(),
  motif: z.string().trim().min(10).max(500),
}).strict();

export const filtreIdentitesSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  niveau: z.nativeEnum(NiveauIdentite).optional(),
}).strict();

// --- Numero d'ordre professionnel (EF-01-08) ------------------------
export const verifierOrdreSchema = z.object({
  numeroOrdre: z.string().trim().min(3, {
    message: "Saisissez le numero tel qu'il figure au registre de l'ordre.",
  }).max(60),
}).strict();

// Correction du nom d'un compte professionnel par l'administration.
export const corrigerNomCompteSchema = z.object({
  prenom: z.string().trim().min(1).max(80).optional(),
  nom: z.string().trim().min(1).max(80).optional(),
  motif: z.string().trim().min(10).max(500),
}).strict();

// --- Bris de glace (EF-02-06) ---------------------------------------
//
// Les bornes sont celles de la base (`bris_de_glace_*`). Le message est en
// francais et dit quoi faire : celui qui le lit a souvent un patient devant
// lui.
const EXPLICATION_BRIS =
  "Expliquez la situation en une phrase : c'est elle qui sera relue, et c'est elle qui vous protège.";

export const declarerBrisDeGlaceSchema = z.object({
  idPatient: z.string().trim().min(1, { message: 'Indiquez le dossier concerne.' }),
  motif: z.nativeEnum(MotifBrisDeGlace),
  explication: z.string().trim().min(20, { message: EXPLICATION_BRIS }).max(2000),
}).strict();

export const reviserBrisDeGlaceSchema = z.object({
  statut: z.enum(['JUSTIFIE', 'INJUSTIFIE']),
  avis: z.string().trim().min(20, {
    message: "Dites en une phrase pourquoi l'accès était fondé ou ne l'était pas.",
  }).max(2000),
}).strict();

export const filtreBrisDeGlaceSchema = z.object({
  idPatient: z.string().trim().min(1).optional(),
  aRevoirSeulement: z.enum(['true', 'false']).optional(),
}).strict();

// --- Textes de consentement (EF-02-01) ------------------------------
//
// Les bornes sont les memes qu'en base (`textes_consentement_*`) : refuser
// tot, avec un message utile, plutot que de laisser remonter une violation de
// contrainte. Un texte qui n'explique rien ne recueille pas un consentement
// eclaire — d'ou les 40 caracteres.
export const publierTexteConsentementSchema = z.object({
  scope: z.nativeEnum(ConsentScope),
  langue: z.string().trim().regex(/^[a-z]{2}$/, {
    message: 'La langue est un code de deux lettres minuscules : fr, en, pu, ml.',
  }),
  titre: z.string().trim().min(3).max(200),
  corps: z.string().trim().min(40, {
    message: "Le texte doit dire a quoi la personne s'engage : quarante caracteres au moins.",
  }).max(20000),
}).strict();

export const filtreTextesConsentementSchema = z.object({
  scope: z.nativeEnum(ConsentScope).optional(),
}).strict();

// --- Fusion de dossiers patients (EF-01-06) -------------------------
//
// Le motif est exige et sa longueur minimale est la meme qu'en base
// (`fusions_dossier_motif_dit_quelque_chose`) : le schema refuse tot, avec un
// message utile, plutot que de laisser remonter une violation de contrainte.
//
// **Le message est en francais et dit quoi faire.** Sans lui, Zod repondait
// « Too small: expected string to have >=10 characters » — l'agent lisait de
// l'anglais technique, et la phrase ecrite pour lui dans le service n'etait
// jamais atteinte, puisque la validation refuse avant. Vu en appelant la vraie
// route le 2026-10-04.
const MOTIF_FUSION =
  "Dites en une phrase sur quoi vous vous fondez : c'est ce qui permettra de contester la fusion plus tard.";

export const fusionnerSchema = z.object({
  idAbsorbe: z.string().trim().min(1, { message: 'Indiquez le dossier a absorber.' }),
  motif: z.string().trim().min(10, { message: MOTIF_FUSION }).max(2000),
}).strict();

export const annulerFusionSchema = z.object({
  motifAnnulation: z.string().trim().min(10, {
    message: "Dites en une phrase pourquoi cette fusion est annulee : c'est ce qui restera au dossier.",
  }).max(2000),
}).strict();

// --- Demandes d exercice de droits (EF-12-09) -----------------------
//
// La precision est obligatoire pour une rectification : sans elle, on ne sait
// pas quoi corriger. Le service le verifie aussi, parce qu un schema ne peut
// pas exprimer cette dependance sans devenir illisible.
export const deposerDemandeRgpdSchema = z.object({
  type: z.nativeEnum(TypeDemandeRgpd),
  precision: z.string().trim().min(1).max(2000).optional(),
}).strict();

// La reponse fait au moins dix caracteres : un refus qu on ne motive pas n est
// pas contestable. La meme regle vit dans le service et dans une contrainte
// SQL, pour qu elle ne depende d aucun des trois seul.
export const repondreDemandeRgpdSchema = z.object({
  satisfaite: z.boolean(),
  reponse: z.string().trim().min(10).max(4000),
}).strict();

export const filtreDemandesRgpdSchema = z.object({
  // OUVERTES : ce qui attend encore une reponse (recue ou en cours).
  statut: z.union([z.nativeEnum(StatutDemandeRgpd), z.literal('OUVERTES')]).optional(),
  type: z.nativeEnum(TypeDemandeRgpd).optional(),
}).strict();

// --- Suspension de compte (EF-12-01) --------------------------------
//
// Le motif est long d au moins dix caracteres : « non » ou « rgpd » ne disent
// rien, et une suspension qu on ne peut pas expliquer ne peut pas etre
// contestee. La meme regle vit dans le service et dans une contrainte SQL,
// pour qu elle ne depende d aucune des trois seules.
export const suspendreCompteSchema = z.object({
  motif: z.string().trim().min(10).max(500),
}).strict();

/**
 * Supprimer un compte ou une structure (2026-11-29). Dix caracteres au moins :
 * une suppression qu'on ne peut pas expliquer ne peut pas etre contestee.
 */
export const supprimerSchema = z.object({
  motif: z.string().trim().min(10).max(500),
}).strict();

export const filtreComptesSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  role: z.nativeEnum(Role).optional(),
  actifs: booleenDeRequete,
  /** Vrai : l'historique des comptes supprimes. Sinon, ils sont exclus. */
  supprimes: booleenDeRequete,
  page: positiveInt.optional(),
  limit: positiveInt.max(100).optional(),
}).strict();

/**
 * Le super administrateur recrute l'encadrement de la plateforme.
 *
 * **L'email est exige** : tout compte qui n'est ni PATIENT ni LIVREUR se
 * connecte par son email professionnel, puis par un code. Sans adresse, le
 * compte serait cree et ne pourrait jamais servir.
 *
 * Aucune prefecture : `Utilisateur` n'en porte pas, et `ADMIN_REGIONAL` passe
 * aujourd'hui le controle d'acces sans filtre geographique. La demander
 * afficherait un cloisonnement qui n'existe pas encore.
 */
export const creerAdministrateurSchema = z.object({
  prenom: z.string().trim().min(1).max(80),
  nom: z.string().trim().min(1).max(80),
  telephone: phone,
  email: z.string().trim().email().max(160),
  role: z.enum(['ADMIN_REGIONAL', 'ADMIN_NATIONAL']),
}).strict();

/**
 * Le dossier d'un motard livreur, tel que l'envoient les deux portes : le
 * formulaire public et la creation par l'administration. Une seule forme,
 * pour que l'une n'exige jamais moins que l'autre.
 *
 * La date se lit ici comme une chaine `AAAA-MM-JJ` ; sa realite (pas de 30
 * fevrier) et l'age minimum sont verifies par le service, qui sait
 * l'expliquer au candidat.
 */
const dossierLivreur = {
  prenom: z.string().trim().min(1).max(100),
  nom: z.string().trim().min(1).max(100),
  dateNaissance: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de naissance attendue au format AAAA-MM-JJ.'),
  sexe: z.enum(['M', 'F']),
  telephone: phone,
  email: z.string().trim().toLowerCase().email().max(160).optional()
    .or(z.literal('').transform(() => undefined)),
  /** Le quartier est exige : le profil du livreur ne sait pas s'en passer. */
  quartier: z.string().trim().min(1).max(120),
  prefecture: z.string().trim().min(1).max(120),
  /** Commune de travail : la zone des courses qu'il recoit (utils/zone.ts). */
  commune: z.string().trim().min(1).max(120).optional(),
};

export const candidatureLivreurSchema = z.object(dossierLivreur).strict();

export const creerLivreurSchema = z.object(dossierLivreur).strict();

export const activiteLivreurSchema = z.object({
  estActif: z.boolean(),
}).strict();

export const filtreJournalSchema = z.object({
  du: z.string().trim().min(1).optional(),
  au: z.string().trim().min(1).optional(),
  idUtilisateur: id.optional(),
  idPatient: id.optional(),
  role: z.nativeEnum(Role).optional(),
  ressource: z.string().trim().min(1).max(60).optional(),
  echecsSeulement: booleenDeRequete,
  parTiers: booleenDeRequete,
  page: positiveInt.optional(),
  limit: positiveInt.max(200).optional(),
}).strict();

/** S7c : l'historique des connexions, vu par l'administration nationale. */
export const filtreConnexionsSchema = z.object({
  du: z.string().trim().min(1).optional(),
  au: z.string().trim().min(1).optional(),
  idUtilisateur: id.optional(),
  type: z.enum(['CONNEXION_REUSSIE', 'ECHEC_AUTHENTIFICATION', 'ECHEC_CODE', 'DECONNEXION']).optional(),
  echecsSeulement: booleenDeRequete,
  page: positiveInt.optional(),
  limit: positiveInt.max(200).optional(),
}).strict();

/** S7c : l'historique des alertes de surveillance. */
export const filtreAlertesSchema = z.object({
  du: z.string().trim().min(1).optional(),
  au: z.string().trim().min(1).optional(),
  type: z.string().trim().regex(/^[A-Z_]{2,40}$/).optional(),
  page: positiveInt.optional(),
  limit: positiveInt.max(200).optional(),
}).strict();

/** P9 : le registre des envois, vu par l'administration. */
export const filtreEnvoisSchema = z.object({
  statut: z.enum(['ENVOYE', 'ECHEC', 'ABANDONNE']).optional(),
  canal: z.enum(['SMS', 'EMAIL']).optional(),
  page: positiveInt.optional(),
  limit: positiveInt.max(100).optional(),
}).strict();

/**
 * Le formulaire de contact de la page d'accueil : la seule saisie libre
 * ouverte a tous. Des bornes partout, et un champ piege (`site`) que seul un
 * robot remplit.
 */
export const envoyerMessageContactSchema = z.object({
  nom: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  sujet: z.string().trim().max(150).optional(),
  message: z.string().trim().min(10).max(5000),
  site: z.string().max(200).optional(),
}).strict();

export const filtreMessagesContactSchema = z.object({
  filtre: z.enum(['NON_LUS', 'TOUS', 'ARCHIVES']).optional(),
  page: positiveInt.optional(),
  limit: positiveInt.max(100).optional(),
}).strict();

export const modifierMessageContactSchema = z.object({
  lu: z.boolean().optional(),
  archive: z.boolean().optional(),
}).strict().refine((d) => d.lu !== undefined || d.archive !== undefined, { message: 'Rien a modifier' });

/** P9 : les canaux et la langue des notifications de la personne. */
export const modifierPreferencesNotificationSchema = z.object({
  sms: z.boolean().optional(),
  email: z.boolean().optional(),
  langue: z.enum(['fr', 'en']).optional(),
}).strict().refine((d) => Object.keys(d).length > 0, { message: 'Rien a modifier' });

// ── Les demandes d'ajout au catalogue national ───────────────────────
const texteProduit = (max: number) => z.string().trim().min(1).max(max);
const texteFacultatif = (max: number) => z.string().trim().max(max).optional();

export const creerDemandeProduitSchema = z.object({
  libelle: texteProduit(160),
  dci: texteProduit(160),
  forme: texteProduit(80),
  dosage: texteProduit(80),
  nomCommercial: texteFacultatif(160),
  numeroAmm: texteFacultatif(60),
  laboratoire: texteFacultatif(160),
  commentaire: texteFacultatif(1000),
}).strict();

export const accepterDemandeProduitSchema = z.object({
  idMedicamentExistant: id.optional(),
  libelle: texteProduit(160).optional(),
  dci: texteProduit(160).optional(),
  forme: texteProduit(80).optional(),
  dosage: texteProduit(80).optional(),
  nomCommercial: texteFacultatif(160),
  numeroAmm: texteFacultatif(60),
  classeTherapeutique: texteFacultatif(120),
  prixUnitaireGnf: nonNegativeInt.max(2_000_000_000).optional(),
  listeEssentielle: z.boolean().optional(),
  estReglemente: z.boolean().optional(),
}).strict();

export const refuserDemandeProduitSchema = z.object({
  motif: z.string().trim().min(5).max(1000),
}).strict();

// L'assistant IA : la conversation renvoyee a chaque question, bornee pour
// tenir le cout. Elle commence et finit par une question de la personne.
export const ASSISTANT_MESSAGES_MAX = 20;
export const ASSISTANT_MESSAGE_LONGUEUR_MAX = 2000;
export const questionAssistantSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    contenu: z.string().trim().min(1).max(ASSISTANT_MESSAGE_LONGUEUR_MAX),
  }).strict()).min(1).max(ASSISTANT_MESSAGES_MAX)
    .refine((m) => m[0]!.role === 'user' && m[m.length - 1]!.role === 'user', {
      message: 'La conversation commence et finit par une question',
    })
    .refine((m) => m.every((x, i) => i === 0 || x.role !== m[i - 1]!.role), {
      message: 'Les questions et les reponses alternent',
    }),
  langue: z.enum(['fr', 'en']).optional(),
}).strict();

// ── Changement de nom d'une structure (2026-12-31) ──
const nomStructure = z.string().trim().min(2).max(160);
const objectifChangementNom = z.enum(['PHASE_TEST', 'ERREUR_NOM', 'CHANGEMENT_OFFICIEL', 'AUTRE']);
const explicationNom = z.string().trim().min(10).max(500);
export const creerDemandeNomSchema = z.object({
  nomDemande: nomStructure,
  objectif: objectifChangementNom,
  explication: explicationNom,
}).strict();
export const accepterDemandeNomSchema = z.object({
  nomRetenu: nomStructure.optional(),
}).strict();
export const refuserDemandeNomSchema = z.object({
  motif: z.string().trim().min(5).max(500),
}).strict();
export const renommerStructureSchema = z.object({
  nom: nomStructure,
  objectif: objectifChangementNom,
  explication: explicationNom,
}).strict();
export const filtreDemandesNomSchema = z.object({
  statut: z.enum(['EN_ATTENTE', 'ACCEPTEE', 'REFUSEE', 'DIRECTE']).optional(),
}).strict();

export const filtreDemandesProduitSchema = z.object({
  statut: z.enum(['EN_ATTENTE', 'ACCEPTEE', 'REFUSEE']).optional(),
}).strict();

export const importerReferentielSchema = z.object({
  contenu: z.string().min(1).max(2_000_000),
  simulation: z.boolean().optional(),
}).strict();

/** Lot T5 : un geste de l'administration nationale sur le catalogue, toujours motive. */
export const motifAdministrationSchema = z.object({
  motif: z.string().trim().min(5).max(500),
}).strict();

/** Lot T5 : la case « reglemente » de l'administration nationale. */
export const definirReglementeSchema = z.object({
  reglemente: z.boolean(),
  motif: z.string().trim().min(5).max(500),
}).strict();

/** Lot T5 : chercher un produit du catalogue national. */
export const rechercheProduitDistanceSchema = z.object({
  q: z.string().trim().max(100).optional(),
}).strict();

// M4 : disponibilite et zone du motard. La limite de 5 communes est appliquee
// par le service, apres retrait des doublons et de la commune du motard.
export const definirEnServiceSchema = z.object({ enService: z.boolean() }).strict();
export const definirCommunesDesserviesSchema = z.object({ communes: z.array(z.string().trim().min(1).max(80)).max(20) }).strict();

// A1 : recherche publique de produits. Deux lettres au minimum, parce qu'une
// seule ramenerait la moitie du catalogue.
//
// **La zone est facultative** : exiger de la choisir avant de pouvoir taper
// arretait net quelqu'un qui voulait juste savoir ou trouver du paracetamol.
// Sans elle, on cherche dans tout le pays et chaque pharmacie dit ou elle est.
// 2026-12-26 : les propositions pendant la frappe. 40 caracteres suffisent
// pour un nom ; au-dela, ce n'est plus une saisie au clavier.
export const suggestionsRechercheSchema = z.object({
  q: z.string().trim().min(2).max(40),
  portee: z.enum(['tout', 'produits', 'structures']).default('tout'),
});

export const rechercheProduitsSchema = z.object({
  q: z.string().trim().min(2).max(60),
  prefecture: z.string().trim().max(80).optional(),
  commune: z.string().trim().max(80).optional(),
});

// A3 : le rayon d'une officine. `q` n'est pas obligatoire — on arrive souvent
// ici depuis la recherche d'un produit, et on veut alors le retrouver sans
// parcourir deux cents lignes.
export const cataloguePharmacieSchema = z.object({
  q: z.string().trim().max(60).optional(),
});

// Horaires d'une structure : un creneau par jour, ou rien. Les heures sont
// validees ici dans leur forme. Une fermeture plus tot que l'ouverture finit le
// lendemain, une fermeture egale dure 24 heures (2026-12-16, utils/horaires).
const heureDuJour = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'heure attendue au format HH:MM');

// A3 (2026-12-26) : les documents medicaux.
const texteDocument = z.string().trim().max(8000).optional();
export const creerDocumentMedicalSchema = z.object({
  type: z.enum(['COMPTE_RENDU_SORTIE', 'CERTIFICAT_MEDICAL', 'ARRET_TRAVAIL']),
  idSejour: z.string().trim().min(1).max(64).optional(),
  idEpisode: z.string().trim().min(1).max(64).optional(),
  idConsultation: z.string().trim().min(1).max(64).optional(),
  contenu: z.string().trim().min(5, 'Le texte du document est trop court').max(8000),
  diagnostic: texteDocument,
  traitement: texteDocument,
  suivi: texteDocument,
  dateDebut: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateFin: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict().refine((d) => [d.idSejour, d.idEpisode, d.idConsultation].filter(Boolean).length === 1, {
  message: 'Precisez une seule hospitalisation, visite ou consultation',
});
export const documentsDuQuerySchema = z.object({
  idSejour: z.string().trim().min(1).max(64).optional(),
  idEpisode: z.string().trim().min(1).max(64).optional(),
  idConsultation: z.string().trim().min(1).max(64).optional(),
}).refine((d) => [d.idSejour, d.idEpisode, d.idConsultation].filter(Boolean).length === 1, {
  message: 'Precisez une seule hospitalisation, visite ou consultation',
});
export const annulerDocumentMedicalSchema = z.object({
  motif: z.string().trim().min(5, 'Expliquez le motif en quelques mots').max(500),
}).strict();

// A2 (2026-12-26) : une garde de pharmacie, heure de Conakry.
const dateHeureGarde = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Date et heure attendues : AAAA-MM-JJTHH:MM');
export const declarerGardeSchema = z.object({ debut: dateHeureGarde, fin: dateHeureGarde }).strict();
export const finirGardeSchema = z.object({
  motif: z.string().trim().min(5, 'Expliquez le motif en quelques mots').max(500),
}).strict();

export const definirHorairesSchema = z.object({
  horaires: z.record(
    z.enum(['0', '1', '2', '3', '4', '5', '6']),
    z.object({ ouvre: heureDuJour, ferme: heureDuJour }).nullable(),
  ),
});

/**
 * La position d'une officine sur la carte.
 *
 * Les bornes sont celles du monde, pas celles du pays installe : la
 * plateforme vise plusieurs pays, et une borne nationale ferait echouer la
 * saisie le jour de l'ouverture du suivant.
 *
 * Le point (0, 0) est refuse. Il est en pleine mer, et c'est la valeur que
 * produit un formulaire dont la saisie n'a pas abouti : l'accepter poserait
 * un marqueur au large du Ghana sans que personne comprenne pourquoi.
 */
// L argent des cliniques, lot 1 (2026-12-02) : les prix et les regles de caisse.
const categorieActeSchema = z.enum(['CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE']);
const champsActeTarife = {
  libelle: z.string().trim().min(2).max(120),
  categorie: categorieActeSchema,
  specialite: z.string().trim().max(80).nullable().optional(),
  prixGnf: z.number().int().positive().max(1_000_000_000),
};
export const creerActeTarifeSchema = z.object(champsActeTarife).strict();
export const modifierActeTarifeSchema = z.object({
  libelle: champsActeTarife.libelle.optional(),
  categorie: champsActeTarife.categorie.optional(),
  specialite: champsActeTarife.specialite,
  prixGnf: champsActeTarife.prixGnf.optional(),
  actif: z.boolean().optional(),
}).strict().refine((dto) => Object.keys(dto).length > 0, 'Au moins un champ doit etre modifie');
/** Lot T2 : les regles de la consultation en ligne d'une clinique. */
export const reglesTeleconsultationSchema = z.object({
  proposee: z.boolean(),
  idsActesEnLigne: z.array(id).max(50),
  dureeMinutes: z.number().int().min(DUREE_SEANCE_MIN).max(DUREE_SEANCE_MAX),
  // Lot T6 : la regle d'annulation de la clinique.
  delaiAnnulationHeures: z.number().int().min(0).max(DELAI_ANNULATION_MAX_HEURES),
  remboursementTardifPourcent: z.number().int().min(0).max(100),
}).strict();

export const reglesCaisseSchema = z.object({
  paiementAvantConsultation: z.boolean(),
  modesAcceptes: z.array(z.enum(['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'])).min(1).max(3),
  plafondRemisePourcent: z.number().int().min(0).max(100),
  cautionHospitalisationGnf: z.number().int().min(0).max(1_000_000_000).optional(),
}).strict();

// L argent des cliniques, lot 6a (2026-12-04) : les chambres et les lits.
const prixNuit = z.number().int().min(0).max(100_000_000);
const genreChambre = z.enum(['MIXTE', 'HOMMES', 'FEMMES']);
export const creerCategorieChambreSchema = z.object({
  nom: z.string().trim().min(2).max(60),
  prixNuitGnf: prixNuit,
  description: z.string().trim().max(300).nullable().optional(),
}).strict();
export const modifierCategorieChambreSchema = z.object({
  nom: z.string().trim().min(2).max(60).optional(),
  prixNuitGnf: prixNuit.optional(),
  description: z.string().trim().max(300).nullable().optional(),
  actif: z.boolean().optional(),
}).strict().refine((d) => Object.keys(d).length > 0, 'Au moins un champ doit etre modifie');
export const creerChambreSchema = z.object({
  numero: z.string().trim().min(1).max(20),
  idCategorie: z.string().min(1).max(40),
  idService: z.string().min(1).max(40).nullable().optional(),
  genre: genreChambre.optional(),
  nombreLits: z.number().int().min(1).max(26),
}).strict();
export const modifierChambreSchema = z.object({
  numero: z.string().trim().min(1).max(20).optional(),
  idCategorie: z.string().min(1).max(40).optional(),
  idService: z.string().min(1).max(40).nullable().optional(),
  genre: genreChambre.optional(),
  actif: z.boolean().optional(),
}).strict().refine((d) => Object.keys(d).length > 0, 'Au moins un champ doit etre modifie');
export const modifierLitSchema = z.object({
  etat: z.enum(['LIBRE', 'A_NETTOYER', 'HORS_SERVICE']).optional(),
  motif: z.string().trim().max(300).optional(),
  actif: z.boolean().optional(),
}).strict().refine((d) => d.etat !== undefined || d.actif !== undefined, 'Au moins un champ doit etre modifie');

// Les metiers de l'etablissement (2026-12-04).
const codePermission = z.enum(['ACCUEIL_ADMISSION', 'ACCUEIL_RENDEZ_VOUS', 'ACCUEIL_FACTURE', 'CAISSE_ENCAISSER', 'CAISSE_REMISE', 'CAISSE_ASSURANCE', 'LITS_VOIR', 'LITS_MENAGE', 'GESTION_FINANCES', 'GESTION_TARIFS', 'GESTION_CHAMBRES', 'GESTION_STOCK', 'HOSPI_INSTALLER', 'MESSAGERIE_PUBLIER', 'BOITE_STRUCTURE']);
const perimetre = z.array(z.string().min(1).max(40)).max(50);
export const creerMetierSchema = z.object({
  nom: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).nullable().optional(),
  roleBase: z.enum(['AGENT_ACCUEIL', 'CAISSIER', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN']),
  permissions: z.array(codePermission).max(20),
  idServices: perimetre.optional(),
}).strict();
export const modifierMetierSchema = z.object({
  nom: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  permissions: z.array(codePermission).max(20).optional(),
  idServices: perimetre.optional(),
  actif: z.boolean().optional(),
}).strict().refine((d) => Object.keys(d).length > 0, 'Au moins un champ doit etre modifie');

// Lot 8a (2026-12-06) : le plan de soins.
export const ajouterLignePlanSchema = z.object({
  type: z.enum(['MEDICAMENT', 'SOIN', 'CONSIGNE']),
  idMedicament: z.string().min(1).max(40).optional(),
  libelle: z.string().trim().max(300).optional(),
  dose: z.string().trim().max(80).optional(),
  voie: z.enum(['ORALE', 'INTRAVEINEUSE', 'INTRAMUSCULAIRE', 'SOUS_CUTANEE', 'PERFUSION', 'CUTANEE', 'RECTALE', 'INHALEE', 'AUTRE']).optional(),
  heures: z.array(z.number().int().min(0).max(23)).max(24).optional(),
  siBesoin: z.boolean().optional(),
  maxParJour: z.number().int().min(1).max(24).optional(),
  dureeJours: z.number().int().min(1).max(90).optional(),
  quantiteParPrise: z.number().int().min(1).max(100).optional(),
  apporteParPatient: z.boolean().optional(),
}).strict();
export const arreterLignePlanSchema = z.object({ motif: z.string().trim().min(3).max(300) }).strict();
// Lot 9a (2026-12-04) : le stock de la clinique.
export const receptionStockSchema = z.object({
  idMedicament: z.string().min(1).max(64),
  quantite: z.number().int().min(1).max(1_000_000),
  unite: z.string().trim().max(30).optional(),
  numeroLot: z.string().trim().max(60).optional(),
  datePeremption: z.string().datetime().optional(),
  prixAchatGnf: z.number().int().min(0).max(100_000_000).optional(),
}).strict();

export const reglerStockSchema = z.object({
  seuilAlerte: z.number().int().min(0).max(1_000_000).optional(),
  prixVenteGnf: z.number().int().min(0).max(100_000_000).nullable().optional(),
}).strict();

// Lot 8b (2026-12-04) : la releve des equipes de soins.
export const ecrireReleveSchema = z.object({
  texte: z.string().trim().min(3).max(2000),
}).strict();

// Lot B des parametres (2026-12-15) : ce que la structure recoit par courriel.
export const notificationsStructureSchema = z.object({
  messagesPublic: z.boolean().optional(),
  demandesRendezVous: z.boolean().optional(),
  ecartsCaisse: z.boolean().optional(),
  resumeStock: z.boolean().optional(),
}).strict();

// Lot B des parametres (2026-12-15) : les seuils du stock d'une pharmacie.
export const seuilsStockSchema = z.object({
  seuilAlerteDefaut: z.number().int().min(0).max(100_000),
  delaiPeremptionJours: z.number().int().min(7).max(365),
  margeDefautPct: z.number().int().min(0).max(200).optional(),
  appliquerAuxProduits: z.boolean().optional(),
}).strict();

export const equipesSoinsSchema = z.object({
  debutJour: z.number().int().min(0).max(23),
  debutNuit: z.number().int().min(0).max(23),
}).strict().refine((d) => d.debutJour < d.debutNuit, { message: 'L equipe de jour commence avant celle de nuit', path: ['debutNuit'] });

/** L'equipe d'un agent de pharmacie (2026-12-05), ou de clinique (2026-12-15) : null = les deux. */
export const equipeAgentSchema = z.object({
  equipe: z.enum(['JOUR', 'NUIT']).nullable(),
}).strict();

export const administrerSoinSchema = z.object({
  prevueLe: z.string().datetime().optional(),
  statut: z.enum(['FAIT', 'NON_FAIT']),
  motif: z.string().trim().max(300).optional(),
}).strict();

// Lot 7a (2026-12-04) : l'hospitalisation.
export const hospitaliserSchema = z.object({
  idServiceSouhaite: z.string().min(1).max(40).nullable().optional(),
  consigne: z.string().trim().max(300).nullable().optional(),
}).strict();
export const installerSejourSchema = z.object({
  idLit: z.string().min(1).max(40),
  motifGenre: z.string().trim().max(300).optional(),
}).strict();
export const sortieSejourSchema = z.object({
  modeSortie: z.enum(['NORMALE', 'TRANSFERT_EXTERNE', 'CONTRE_AVIS_MEDICAL', 'DECES']),
}).strict();
// Lot 7b (2026-12-05) : la sortie validee, l'accord de l'assureur.
export const validerSortieSchema = z.object({
  autorisation: z.object({ telephone: z.string().trim().min(6).max(30), motDePasse: z.string().min(1).max(200) }).strict().optional(),
}).strict();
export const accordAssureurSejourSchema = z.object({
  numero: z.string().trim().min(2).max(60),
  plafondGnf: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
}).strict();

// Lot 6b (2026-12-04) : le menage d'un lit, sur le plan.
export const changerEtatLitSchema = z.object({ etat: z.enum(['LIBRE', 'A_NETTOYER']) }).strict();

// Lot C des parametres (2026-12-15) : les deux mentions de l'en-tete des
// documents. Une ligne chacune : pas de saut de ligne.
const mentionDocument = (max: number) => z.string().trim().max(max).regex(/^[^\r\n]*$/, 'Une seule ligne').nullable();
export const enteteDocumentsSchema = z.object({
  ligneSousNom: mentionDocument(120),
  mentionPied: mentionDocument(160),
}).strict();

// Lot C des parametres (2026-12-15) : la periode d'un export de la structure.
export const exportStructureQuerySchema = z.object({
  du: z.string().date().optional(),
  au: z.string().date().optional(),
}).strict();

// L argent des cliniques, lot 4 (2026-12-04) : le tableau financier.
export const financesQuerySchema = z.object({
  periode: z.enum(['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE']).default('MOIS'),
  date: z.string().date().optional(),
}).strict();

// L argent des cliniques, lot 3 (2026-12-02) : la caisse.
const autorisationAdminSchema = z.object({ telephone: z.string().trim().min(6).max(30), motDePasse: z.string().min(1).max(200) }).strict();
const modePaiementSchema = z.enum(['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO']);
const montantCaisse = z.number().int().min(0).max(2_000_000_000);
export const ouvrirCaisseCliniqueSchema = z.object({ montantOuvertureGnf: montantCaisse }).strict();
export const cloturerCaisseCliniqueSchema = z.object({ montantCompteGnf: montantCaisse, motifEcart: z.string().trim().max(300).optional() }).strict();
export const encaisserFactureSchema = z.object({
  montantGnf: z.number().int().positive().max(2_000_000_000),
  modePaiement: modePaiementSchema,
  referenceTransaction: z.string().trim().max(60).optional(),
  caution: z.boolean().optional(),
}).strict();
export const remiseFactureSchema = z.object({
  montantGnf: montantCaisse,
  motif: z.string().trim().min(3).max(300),
  autorisation: autorisationAdminSchema.optional(),
}).strict();
// Lot 3b (2026-12-03) : payer sur son telephone, ou en ligne.
const modeMobileSchema = z.enum(['ORANGE_MONEY', 'MTN_MOMO']);
// Lot 5 (2026-12-03) : le tiers payant a la caisse de l'etablissement.
export const appliquerAssuranceFactureSchema = z.object({
  jetonCarte,
  photoComparee: z.boolean().optional(),
}).strict();
// 2026-12-26 : la couverture d'un produit precis, par la compagnie.
export const fixerProduitCouvertureSchema = z.object({
  exclu: z.boolean(),
  tauxPourcent: z.number().int().min(1).max(100).nullable().optional(),
  motif: z.string().trim().max(300).optional(),
}).strict();
export const rechercheProduitsAssureurSchema = z.object({
  q: z.string().trim().min(2).max(80),
}).strict();

export const exclusionsActesSchema = z.object({
  categories: z.array(z.enum(['CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE', 'EXAMEN', 'HOSPITALISATION'])).max(9),
}).strict();

export const demanderPaiementTelephoneSchema = z.object({
  montantGnf: z.number().int().positive().max(2_000_000_000),
  modePaiement: modeMobileSchema,
  numero: z.string().trim().min(8).max(20),
}).strict();
export const payerFactureVisiteSchema = z.object({
  modePaiement: modeMobileSchema,
  numero: z.string().trim().min(8).max(20).optional(),
}).strict();

export const annulerEncaissementSchema = z.object({
  motif: z.string().trim().min(3).max(300),
  autorisation: autorisationAdminSchema,
}).strict();

export const definirPositionSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
})
  .strict()
  .refine((d) => (d.latitude === null) === (d.longitude === null), {
    message: 'La latitude et la longitude vont ensemble : les deux, ou aucune.',
  })
  .refine((d) => !(d.latitude === 0 && d.longitude === 0), {
    message: 'Le point (0, 0) est en pleine mer : la position n\'a pas ete relevee.',
  });

// ── A4 (2026-12-26) : la maternite ─────────────────────────────────────
const jourMaternite = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ');
export const ouvrirGrossesseSchema = z.object({
  idPatient: z.string().trim().min(1).max(64),
  ddr: jourMaternite,
  gestite: z.number().int().min(1).max(30),
  parite: z.number().int().min(0).max(29),
  facteursRisque: z.string().trim().max(2000).optional(),
  aRisque: z.boolean().optional(),
}).strict();
export const ajouterVisitePrenataleSchema = z.object({
  poidsKg: z.number().min(25).max(250).optional(),
  tensionSystolique: z.number().int().min(50).max(260).optional(),
  tensionDiastolique: z.number().int().min(30).max(180).optional(),
  hauteurUterineCm: z.number().int().min(5).max(50).optional(),
  bcf: z.number().int().min(60).max(220).optional(),
  observations: z.string().trim().max(4000).optional(),
  prochaineVisite: jourMaternite.optional(),
}).strict();
export const enregistrerAccouchementSchema = z.object({
  le: z.string().trim().datetime({ offset: true }),
  mode: z.enum(['VOIE_BASSE', 'VOIE_BASSE_INSTRUMENTALE', 'CESARIENNE']),
  complications: z.string().trim().max(4000).optional(),
  naissances: z.array(z.object({
    sexe: z.enum(['F', 'M', 'I']),
    poidsGrammes: z.number().int().min(200).max(7000).nullable().optional(),
    apgar1: z.number().int().min(0).max(10).nullable().optional(),
    apgar5: z.number().int().min(0).max(10).nullable().optional(),
    issue: z.enum(['VIVANT', 'MORT_NE']),
  }).strict()).min(1, 'Au moins un enfant').max(6),
}).strict();
export const interrompreGrossesseSchema = z.object({
  motif: z.string().trim().min(5, 'Expliquez le motif en quelques mots').max(1000),
}).strict();

// ── PH1 (2026-12-26) : un stock juste ─────────────────────────────────
export const declarerSortieStockSchema = z.object({
  categorie: z.enum(['PERTE', 'CASSE', 'PERIME', 'USAGE_INTERNE', 'DON']),
  quantite: z.number().int().min(1).max(100000),
  motif: z.string().trim().min(5, 'Expliquez la sortie en quelques mots').max(300),
}).strict();
export const quarantaineLotSchema = z.object({
  motif: z.string().trim().min(5, 'Expliquez le doute en quelques mots').max(300),
}).strict();
export const lancerRappelLotSchema = z.object({
  message: z.string().trim().min(10, 'Le message aux patients est trop court').max(1000),
}).strict();

// ── PH2 (2026-12-26) : l'inventaire ───────────────────────────────────
export const ouvrirInventaireSchema = z.object({
  perimetre: z.enum(['TOUT', 'RAYON', 'CATEGORIE']),
  valeur: z.string().trim().min(1).max(64).optional(),
}).strict();
export const compterInventaireSchema = z.object({
  lignes: z.array(z.object({
    idLigne: z.string().trim().min(1).max(64),
    quantiteComptee: z.number().int().min(0).max(1000000).nullable(),
    motifEcart: z.string().trim().max(300).optional(),
  }).strict()).min(1).max(5000),
}).strict();
