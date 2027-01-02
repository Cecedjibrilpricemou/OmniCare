export { SEPARATEUR_CSV, BOM_UTF8, champCsv, enCsv } from './csv';
export {
  LANGUES_TEXTES_SITE, CLE_TEXTE_SITE, CLE_TEXTE_SITE_MAX, TEXTE_COURT_ORIGINE, TEXTE_COURT_MAX, TEXTE_LONG_MAX,
  valeursDuTexte, longueurMaxTexteSite, erreurTexteSite,
} from './textes-site';
export type { LangueTexteSite, ErreurTexteSite } from './textes-site';
export { estTexteRiche, lienAutorise, liensInterdits, analyserTexteRiche } from './texte-riche';
export type { SegmentRiche, BlocRiche } from './texte-riche';

// ─── Common API wrapper types ──────────────────────────────────────────────────
export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  meta?: PaginationMeta;
  error?: string;
  message?: string;
}

export interface PaginatedData<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ─── Enums (mirror Prisma schema values) ──────────────────────────────────────
export type Role =
  | 'PATIENT'
  | 'ASC'
  | 'ASC_SUPERVISOR'
  | 'MEDECIN'
  /** Sage-femme : les ecrans et les actes du medecin, un metier a part. */
  | 'SAGE_FEMME'
  /** Infirmier : il soigne sans prescrire. Constantes, vaccins, notes de soins. */
  | 'INFIRMIER'
  | 'PHARMACIEN'
  | 'AGENT_ACCUEIL'
  /** Caissier d un etablissement de soins (2026-12-02) : il encaisse, sans lire de dossier. */
  | 'CAISSIER'
  | 'TECHNICIEN_LABO'
  | 'LIVREUR'
  /** Agent d'un assureur : il se connecte lui-meme, et ne lit aucun dossier medical. */
  | 'ASSUREUR'
  | 'ADMIN_STRUCTURE'
  | 'ADMIN_REGIONAL'
  | 'ADMIN_NATIONAL'
  | 'SUPER_ADMIN';

/** Responsabilites d'un utilisateur au sein de son officine. */
export type RoleOfficine = 'TITULAIRE' | 'ADJOINT' | 'PREPARATEUR' | 'CAISSIER';

export type EncounterStatus =
  | 'PLANIFIEE'
  | 'EN_COURS'
  | 'TERMINEE'
  | 'ANNULEE'
  | 'REFERENCEE';

export type ReferralStatus =
  | 'EN_ATTENTE'
  | 'ACCEPTE'
  | 'REFUSE'
  | 'COMPLETE';

export type InvoiceStatus =
  | 'EN_ATTENTE'
  | 'PAYEE'
  | 'PARTIELLE'
  | 'ANNULEE'
  | 'REMBOURSEE';

export type ModePaiement =
  | 'ESPECES'
  | 'ORANGE_MONEY'
  | 'MTN_MOMO';

export type TypeStructure =
  | 'POSTE'
  | 'CENTRE'
  | 'HOPITAL_PREF'
  | 'HOPITAL_REG'
  | 'CHU'
  | 'CLINIQUE'
  | 'PHARMACIE'
  | 'LABORATOIRE'
  // Un assureur : ses agents se connectent comme les autres (EF-09).
  | 'ASSURANCE';

/**
 * Partage par l'ordonnance (le document) et par ses lignes. Une ligne ne prend
 * que `EN_ATTENTE` ou `DELIVREE` ; le document ajoute `PARTIELLEMENT_SERVIE` et
 * `SERVIE`, deduits de ses lignes.
 */
export type StatutOrdonnance =
  | 'EN_ATTENTE'
  | 'DELIVREE'
  | 'PARTIELLEMENT_SERVIE'
  | 'SERVIE'
  | 'EXPIREE'
  | 'ANNULEE';

export type Urgence = 'ROUTINE' | 'URGENT' | 'URGENCE_VITALE';

export type StatutEpisode = 'OUVERT' | 'EN_COURS' | 'CLOS' | 'ANNULE';
export type StatutDemandeAnalyse = 'TRANSMISE' | 'RECUE' | 'PRELEVEE' | 'EN_ANALYSE' | 'VALIDEE' | 'ANNULEE';
export type LieuPrelevement = 'SUR_PLACE' | 'DOMICILE';
export type InterpretationResultat = 'NORMAL' | 'ANORMAL' | 'CRITIQUE';

export type SyncOperation = 'CREATE' | 'UPDATE' | 'DELETE';

export type ConsentScope =
  | 'DOSSIER_MEDICAL'
  | 'FHIR_EXPORT'
  | 'RAPPELS_SMS'
  | 'RECHERCHE_ANONYMISEE'
  /**
   * Lot T1 (2026-12-11) : les conditions de la consultation en ligne. Ce
   * n'est pas un accord durable : il se donne a chaque demande en ligne, et
   * n'apparait pas dans l'ecran « Mes consentements ».
   */
  | 'TELECONSULTATION';

export type TypeNotification =
  | 'RAPPEL_RENDEZ_VOUS'
  | 'REFERENCEMENT_ACCEPTE'
  | 'REFERENCEMENT_REFUSE'
  | 'ALERTE_STOCK'
  | 'RAPPEL_VACCINATION'
  | 'ORDONNANCE_SIGNEE'
  | 'NOUVEAU_MESSAGE'
  | 'ALERTE_VITALE'
  | 'EPISODE_OUVERT'
  | 'DEMANDE_ANALYSE'
  | 'ORIENTATION'
  | 'PRELEVEMENT_PLANIFIE'
  | 'RESULTATS_DISPONIBLES'
  | 'RESULTAT_CRITIQUE'
  | 'ESCALADE_CRITIQUE'
  | 'COMMANDE_A_SERVIR'
  | 'COMMANDE_PRISE_EN_CHARGE'
  | 'COMMANDE_SANS_PHARMACIE'
  | 'COMMANDE_A_PAYER'
  | 'COMMANDE_PAYEE'
  | 'COMMANDE_PRETE'
  | 'COMMANDE_REMISE'
  | 'COMMANDE_ANNULEE'
  | 'ORDONNANCE_SUBSTITUTION'
  | 'ORDONNANCE_LIGNE_REFUSEE'
  | 'COURSE_OUVERTE'
  | 'OFFRE_COURSE'
  | 'COURSE_ATTRIBUEE'
  | 'COURSE_SANS_MOTARD'
  | 'COMMANDE_RECUE'
  | 'RECEPTION_PROBLEME'
  | 'LIVRAISON_ECHEC'
  | 'LIVRAISON_SUITE'
  | 'IDENTITE_DEMANDE_TRAITEE'
  | 'ACCES_DOSSIER_DEMANDE'
  | 'ACCES_DOSSIER_ACCORDE'
  | 'DEMANDE_PRODUIT'
  | 'DEMANDE_PRODUIT_TRAITEE'
  | 'ECART_PAIEMENT'
  | 'SECURITE_COMPTE'
  | 'RAPPEL_GARDE'
  | 'SUIVI_GROSSESSE'
  | 'RAPPEL_LOT'
  | 'SORTIE_CAISSE'
  | 'DEMANDE_NOM'
  | 'DEMANDE_NOM_TRAITEE';

/** Statut d'une commande pharmacie (EF-07). */
// ═══════════════════════════════════════════════════════════════════
// P6 / EF-07 — La commande en pharmacie
//
// **Ce que la pharmacie voit du patient : son nom, et les produits.** Elle va
// les lui delivrer, elle a besoin des deux. Rien d'autre du dossier ne sort :
// ni diagnostic, ni motif de consultation, ni antecedent. Un pharmacien n'a
// pas a savoir pourquoi on soigne quelqu'un pour lui remettre une boite.
//
// L'API rendait jusqu'ici l'objet Prisma complet — ordonnance, consultation,
// patient imbriques. Cette vue est le contrat, et elle dit ou s'arrete le
// partage.
// ═══════════════════════════════════════════════════════════════════

export interface LigneCommandeView {
  id: string;
  libelle: string;
  dosage?: string | null;
  forme?: string | null;
  quantite: number;
  /** Ce que le medecin a ecrit sur la facon de prendre le produit. */
  posologie?: string | null;

  /**
   * Le prix de cette officine, **fige au chiffrage**.
   *
   * Absent tant que la commande n'est pas chiffree : avant, il n'y a qu'une
   * prescription, et annoncer un prix tire du catalogue national serait
   * annoncer un prix que personne ne tiendra. Prix de reference plus la
   * marge de l'officine, exactement la regle du comptoir.
   */
  prixUnitaireGnf?: number | null;
  /** `quantite * prixUnitaireGnf`, figee elle aussi. */
  montantGnf?: number | null;
}

/** Ce qu'une pharmacie sollicitee a repondu. */
export interface ReponsePharmacieView {
  idStructure: string;
  nom: string;
  aTousLesProduits: boolean;
  repondueLe: HorodatageApi;
}

/** Ce que la pharmacie sait du motard qui vient chercher le colis. */
export interface LivreurAttribueView {
  prenom: string;
  nom: string;
  telephone: string;
  /** Chemin `/uploads/avatars/…`, ou null si le motard n'a pas mis de photo. */
  photoUrl: string | null;
}

/** Ou se trouve une officine par rapport au patient (EF-07-06). */
export type ProximiteAlternative = 'QUARTIER' | 'COMMUNE' | 'PREFECTURE' | 'PAYS';

/** Une officine qui a, selon son stock declare, tout ou partie des produits. */
export interface PharmacieAlternativeView {
  id: string;
  nom: string;
  prefecture: string;
  commune: string | null;
  quartier: string | null;
  telephone: string | null;
  ouverture: EtatOuvertureView;
  proximite: ProximiteAlternative;
  /** Les produits de l'ordonnance qu'elle a en rayon. */
  produits: string[];
}

/**
 * GET /commandes/:id/alternatives — ou trouver ses medicaments quand la
 * commande n'a pas trouve de pharmacie. Des officines qui ont tout, ou a
 * defaut des paires qui, a deux, ont tout. Vide tant que la commande n'est
 * pas « sans pharmacie ».
 */
export interface PharmaciesAlternativesView {
  produits: { id: string; libelle: string }[];
  completes: PharmacieAlternativeView[];
  paires: { pharmacies: [PharmacieAlternativeView, PharmacieAlternativeView] }[];
}

// ── Le rapprochement quotidien des paiements (EF-08-08, 2026-11-29) ─────

export type TypeEcartPaiement =
  | 'PAYE_SANS_OPERATEUR' | 'ENCAISSE_NON_ENREGISTRE' | 'ENCAISSE_ANNULE' | 'MONTANT_DIFFERENT' | 'ILLISIBLE';

/** Un jour rapproche avec la passerelle. */
export interface RapprochementJourView {
  /** AAAA-MM-JJ. */
  jour: string;
  commenceLe: HorodatageApi;
  termineLe: HorodatageApi | null;
  lues: number;
  ecarts: number;
  /** Les paiements abouties chez l'operateur, rattrapes chez nous. */
  corriges: number;
}

/** Un ecart entre notre base et la passerelle, pour une operation. */
export interface EcartPaiementView {
  id: string;
  jour: string;
  type: TypeEcartPaiement;
  idOperation: string;
  montantAttenduGnf: number;
  montantOperateurGnf: number | null;
  statutPlateforme: string;
  statutOperateur: string | null;
  detail: string;
  corrigeAuto: boolean;
  origine: 'FACTURE' | 'VENTE';
  structure: string | null;
  traiteLe: HorodatageApi | null;
  noteTraitement: string | null;
  traitePar: string | null;
}

/** GET /rapprochement — l'ecran du super administrateur. */
export interface RapprochementsView {
  /** Sans passerelle configuree, il n'y a rien a rapprocher. */
  configure: boolean;
  jours: RapprochementJourView[];
  aTraiter: EcartPaiementView[];
  traites: EcartPaiementView[];
}

export interface CommandeView {
  id: string;
  /** Identifiant de la course active, pour les gestes patient/pharmacie en livraison. */
  idCourse?: string | null;
  /** Etat de la course active, pour ne proposer que les gestes permis. */
  statutCourse?: StatutCourse | null;
  /**
   * Un bon de remise a ete imprime pour la course (EF-10-06) : la reception
   * se confirme alors par son QR code ou son code a six chiffres.
   */
  bonDeRemiseEmis?: boolean;
  /** Le probleme signale par le patient a la reception, s'il y en a un. */
  problemeReception?: string | null;
  /** EF-10-08 : la livraison n'a pas abouti ; la pharmacie decide de la suite. */
  echecLivraison?: { motif: MotifEchecLivraison; detail: string | null; tentatives: number } | null;
  /**
   * Les produits delivres uniquement sur ordonnance (reglementes) : la
   * commande ne se livre pas, le patient vient la chercher a la pharmacie.
   */
  retraitObligatoire?: string[];
  statut: StatutCommande;
  /** Le quartier ou l'appel a ete lance. */
  quartierRecherche?: string | null;
  modeRemise?: ModeRemise | null;
  /** EF-10-09 : l'heure de livraison choisie par le patient, ou nul. */
  livraisonSouhaiteeA?: HorodatageApi | null;
  creeLe: HorodatageApi;

  numeroOrdonnance: string;
  patient: { id: string; prenom: string; nom: string };
  lignes: LigneCommandeView[];

  /** La pharmacie qui a pris la commande, le cas echeant. */
  pharmacie?: { id: string; nom: string; quartier?: string | null } | null;

  /**
   * Les reponses deja recues.
   *
   * Utile au comptoir : savoir que trois officines ont dit « non » avant soi
   * change la facon dont on regarde sa propre disponibilite.
   */
  reponses: ReponsePharmacieView[];

  /** Vrai quand **cette** pharmacie l'a prise : l'API le calcule pour elle. */
  estLaMienne?: boolean;

  /**
   * Le motard choisi par le patient, rendu a la seule pharmacie qui lui remet
   * le colis, de l'attribution a la livraison : elle le reconnait au comptoir
   * avant de scanner son QR.
   */
  livreur?: LivreurAttribueView;

  /**
   * Le total du panier, nul tant qu'il n'est pas chiffre.
   *
   * Redondant avec la somme des lignes, et garde par un declencheur
   * differe cote base : l'ecran n'a pas a recalculer un total pour
   * l'afficher, et les deux ne peuvent pas se contredire.
   */
  montantTotalGnf?: number | null;
  chiffreeLe?: HorodatageApi | null;
  preteLe?: HorodatageApi | null;
  remiseLe?: HorodatageApi | null;
  clotureeLe?: HorodatageApi | null;
  motifAnnulation?: string | null;

  /** Le numero de la commande (CM-2026-000123). */
  numero?: string;
  /**
   * Un reliquat : les produits manquants d'une autre commande, relances aux
   * pharmacies de la zone. Il porte le numero de la commande d'origine.
   */
  numeroCommandeOrigine?: string | null;
  /**
   * La proposition partielle d'une pharmacie, et ce que le patient en a
   * fait. Presente des qu'une pharmacie a propose une partie.
   */
  propositionPartielle?: PropositionPartielleView | null;
  /**
   * Ce que **cette** pharmacie a en stock pour la commande, calcule pour
   * elle seule quand l'appel lui arrive. Absent pour tout autre lecteur.
   */
  disponibilite?: DisponibiliteCommandeView;
}

/** Une ligne de la proposition : le produit et sa quantite, sans prix. */
export interface LignePropositionView {
  idLigneOrdonnance: string;
  libelle: string;
  quantite: number;
}

/** Ce que le patient a fait d'une proposition partielle. */
export type ChoixPatientPartiel = 'ACCEPTE_ET_RELANCE' | 'ACCEPTE_SEUL' | 'REFUSE' | 'EXPIRE';

/** Les trois reponses possibles du patient. */
export type ReponsePartielle = 'ACCEPTER_ET_RELANCER' | 'ACCEPTER_SEUL' | 'REFUSER';

export interface PropositionPartielleView {
  /** Ce que la pharmacie peut servir. */
  disponibles: LignePropositionView[];
  /** Ce qui manque, et que le patient peut faire relancer. */
  manquants: LignePropositionView[];
  proposeeLe: HorodatageApi;
  /** Sans reponse a cette heure, la commande retourne au quartier. */
  expireLe: HorodatageApi;
  choix: ChoixPatientPartiel | null;
  choixLe: HorodatageApi | null;
}

export type EtatLigneStock = 'DISPONIBLE' | 'INSUFFISANT' | 'ABSENT';

export interface DisponibiliteLigneView {
  idLigneOrdonnance: string;
  libelle: string;
  quantiteDemandee: number;
  /** Lots non perimes seulement. */
  quantiteEnStock: number;
  etat: EtatLigneStock;
  /** Meme molecule, meme dosage, autre marque : signales, jamais substitues. */
  equivalents: { idMedicament: string; libelle: string; quantiteEnStock: number }[];
}

export interface DisponibiliteCommandeView {
  etat: 'COMPLETE' | 'PARTIELLE' | 'AUCUNE';
  disponibles: number;
  total: number;
  lignes: DisponibiliteLigneView[];
}

/**
 * Ou en est une commande.
 *
 * Le tronc commun va de l'appel au quartier jusqu'a la preparation, puis
 * deux sorties selon le mode de remise choisi par le patient.
 *
 * `PRETE_POUR_LIVRAISON` est le point de jonction avec P8 : a cet etat, une
 * course d'appel d'offres est ouverte dans la meme transaction.
 */
export type StatutCommande =
  | 'RECHERCHE_PHARMACIE'
  | 'PRISE_EN_CHARGE'
  /** Une pharmacie propose une partie : le patient choisit, sous deux heures. */
  | 'ATTENTE_ACCORD_PATIENT'
  | 'A_PAYER'
  | 'PAYEE'
  | 'EN_PREPARATION'
  | 'PRETE_POUR_RETRAIT'
  | 'PRETE_POUR_LIVRAISON'
  | 'RETIREE'
  | 'CLOTUREE'
  | 'SANS_PHARMACIE'
  | 'ANNULEE';

/**
 * Comment le patient recupere ses produits. La livraison n'est jamais
 * imposee : beaucoup de patients habitent a cote d'une pharmacie.
 */
export type ModeRemise = 'RETRAIT_PHARMACIE' | 'LIVRAISON';

/** Etats propres a l'appel d'offres et a la livraison d'une commande P8-a. */
export type StatutCourse =
  | 'APPEL_OFFRES'
  | 'ATTRIBUEE'
  | 'EN_COURS'
  | 'LIVREE'
  | 'SANS_MOTARD'
  | 'ANNULEE'
  | 'ECHEC_LIVRAISON'
  | 'RETOURNEE';

/** Pourquoi une livraison a echoue (EF-10-08). */
export type MotifEchecLivraison = 'ABSENT' | 'INJOIGNABLE' | 'REFUS' | 'ADRESSE_INTROUVABLE' | 'AUTRE';

/** POST /courses/:id/echec, par le livreur. « AUTRE » se precise. */
export interface EchecLivraisonDto {
  motif: MotifEchecLivraison;
  detail?: string;
}

/** Vue explicite de la course remise au patient et aux professionnels autorises. */
export interface CourseView {
  id: string;
  numero: string;
  statut: StatutCourse;
  quartier: string;
  prefecture: string;
  prixGnf: number | null;
  delaiAnnonceMinutes: number | null;
  creeeLe: HorodatageApi;
  attribueeLe: HorodatageApi | null;
  remiseLe: HorodatageApi | null;
  livreeLe: HorodatageApi | null;
  annuleeLe: HorodatageApi | null;
  motifAnnulation: string | null;
  pharmacie: { id: string; nom: string } | null;
}

/**
 * Vue exclusivement destinee au livreur. Elle ne contient jamais de produit,
 * d'ordonnance, de posologie ni de diagnostic : le livreur transporte un colis
 * scelle et n'a pas a connaitre le soin. Le nom et le telephone du patient ne
 * sont rendus qu'apres attribution, pour permettre la remise a domicile.
 */
export interface CourseLivreurView {
  id: string;
  numero: string;
  statut: StatutCourse;
  quartier: string;
  prefecture: string;
  prixGnf: number | null;
  delaiAnnonceMinutes: number | null;
  creeeLe: HorodatageApi;
  attribueeLe: HorodatageApi | null;
  remiseLe: HorodatageApi | null;
  livreeLe: HorodatageApi | null;
  pharmacie: { id: string; nom: string } | null;
  patient?: { prenom: string; nom: string; telephone: string };
  /**
   * M3 : ou livrer. Seulement pendant que la course est en main (attribuee ou
   * en cours) : une fois livree, le motard n'a plus a savoir ou habite le patient.
   */
  adresseLivraison?: AdresseLivraisonView;
  /** EF-10-09 : l'heure a laquelle le patient attend le colis, ou nul. */
  livraisonSouhaiteeA?: HorodatageApi | null;
}

// ── M1 : referentiel geographique generique ──────────────────────────
// Un arbre de lieux, aux niveaux declares par le pays (ParametresPaysView).
// Il propose des noms ; les saisies restent du texte libre.

/** GET /geographie/configuration — public : le decoupage du pays installe. */
export interface ConfigurationGeoView {
  code: string;
  nom: string;
  indicatifTelephone: string;
  niveaux: NiveauAdministratifView[];
  niveauBase: string;
  niveauElargissement: string;
  /** Un jeu de depart existe-t-il pour ce pays et ce decoupage ? */
  jeuDeDepartDisponible: boolean;
}

/** GET /geographie/lieux */
export interface LieuGeoView {
  id: string;
  niveau: string;
  nom: string;
  idParent: string | null;
  /** Nom du parent, pour l'affichage (« Ratoma — Conakry »). */
  parent: string | null;
  /** Lieux limitrophes du meme niveau. */
  voisins: { id: string; nom: string }[];
  /** Donnee de depart pas encore confirmee par un administrateur. */
  aValider: boolean;
}

/** POST /geographie/lieux (administration). */
export interface CreerLieuGeoDto {
  niveau: string;
  nom: string;
  /** Obligatoire, sauf pour le niveau le plus large. */
  idParent?: string;
}

/** PUT /geographie/lieux/:id (administration). */
export interface ModifierLieuGeoDto {
  voisins?: string[];
  aValider?: boolean;
}

/**
 * R7 : ce qui porte le nom d'un lieu. Les adresses le recopient en texte
 * (niveau de base : `commune`, dans sa zone ; niveau d'elargissement :
 * `prefecture`) ; les autres niveaux ne sont recopies nulle part.
 */
export interface UtilisationLieuGeoView {
  enfants: number;
  structures: number;
  patients: number;
  /** Motards dont l'adresse ou une commune desservie porte ce nom. */
  motards: number;
  /** Commandes en recherche de pharmacie et courses en appel d'offres. */
  appelsEnCours: number;
}

/** POST /geographie/lieux/:id/renommer (administration). */
export interface RenommerLieuGeoDto {
  nom: string;
}

/** Le lieu renomme, et ce qui a pris son nouveau nom avec lui. */
export interface RenommageLieuGeoView {
  lieu: LieuGeoView;
  renommes: Omit<UtilisationLieuGeoView, 'enfants'>;
}

/** POST /geographie/jeu-de-depart (administration). */
export interface JeuDeDepartGeoView {
  crees: number;
  dejaPresents: number;
}

/**
 * GET /geographie/hors-referentiel : les lieux du niveau de base saisis sur
 * des patients, structures ou motards et absents du referentiel, a ajouter.
 * `zone` est le lieu du niveau d'elargissement saisi avec (champ `prefecture`).
 */
export interface LieuHorsReferentielView {
  zone: string;
  lieu: string;
  patients: number;
  structures: number;
  livreurs: number;
  total: number;
}

/** Ce que le motard voit de l'adresse du patient (M3). */
export interface AdresseLivraisonView {
  commune: string | null;
  quartier: string | null;
  pointRepere: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** GET/PUT /patients/me/adresse — l'adresse du patient, vue par lui-meme (M3). */
export interface AdressePatientView extends AdresseLivraisonView {
  prefecture: string;
  positionLe: HorodatageApi | null;
}

/**
 * PUT /patients/me/adresse. La position est facultative et ne s'envoie
 * qu'avec l'accord du patient ; `effacerPosition` la retire.
 */
export interface DefinirAdresseDto {
  /**
   * R8 : en demenageant dans une autre prefecture. Nom du referentiel ; la
   * position enregistree s'efface si aucune nouvelle n'est donnee.
   */
  prefecture?: string;
  commune: string;
  quartier: string;
  pointRepere?: string;
  latitude?: number;
  longitude?: number;
  effacerPosition?: boolean;
}

/** Courses attribuees au livreur et QR de son profil, y compris sans course active. */
export interface MesCoursesLivreurView {
  qrCode: string;
  courses: CourseLivreurView[];
}

/** Disponibilite et zone de travail du motard, vues par lui-meme. */
export interface LivreurZoneView {
  prefecture: string;
  commune: string | null;
  quartier: string;
  /** Communes desservies en plus de la sienne, dans la meme prefecture (5 au plus). */
  communesDesservies: string[];
  /**
   * Disponible : seul un motard disponible est prevenu des courses et peut
   * proposer une offre. (Le champ garde son ancien nom.)
   */
  enService: boolean;
  enServiceDepuis: HorodatageApi | null;
  estActif: boolean;
  /** 2026-12-26 : ses livraisons en cours ; au moins une, il est « en service ». */
  livraisonsEnCours: number;
}
export interface DefinirEnServiceDto { enService: boolean; }
export interface DefinirCommunesDesserviesDto { communes: string[]; }

/** Offre d'un livreur, ordonnee par prix puis par delai pour le patient. */
export interface OffreCourseView {
  id: string;
  prixGnf: number;
  delaiMinutes: number;
  creeeLe: HorodatageApi;
}

/** Prix et delai proposes par un livreur pour une course ouverte. */
export interface ProposerOffreCourseDto {
  prixGnf: number;
  delaiMinutes: number;
}

/** Identifiant de l'offre retenue par le patient proprietaire de la commande. */
export interface ChoisirOffreCourseDto {
  idOffre: string;
}

/** Motif de la decision du patient de revenir au retrait en pharmacie. */
export interface RenoncerALaLivraisonDto {
  motif: string;
}

/** QR du livreur scanne par le pharmacien avant la remise du colis. */
export interface RemettreAuMotardDto {
  qrCodeScanne: string;
}

export type CanalNotification = 'SMS' | 'PUSH' | 'IN_APP';

// ─── Auth DTOs ─────────────────────────────────────────────────────────────────
export interface LoginDto {
  identifiant: string;
  motDePasse: string;
}

export interface RegisterDto {
  telephone: string;
  /**
   * Facultatif : l'inscription publique cree un compte PATIENT, qui se
   * connecte par telephone. L'email professionnel n'est exige que pour les
   * comptes crees par une structure ou une compagnie (createAgentStructure,
   * creerAgentAssureur), et `registerSchema` le laisse facultatif.
   */
  email?: string;
  motDePasse: string;
  prenom: string;
  nom: string;
  /** 2026-12-06 : AAAA-MM-JJ, demandee a l'inscription (le serveur l'inventait). */
  dateNaissance: string;
  sexe: 'M' | 'F';
  prefecture: string;
}

/** 2026-12-06 : le patient complete une fois sa date de naissance et son sexe. */
export interface CompleterIdentiteDto {
  dateNaissance: string;
  sexe: 'M' | 'F';
}

export interface VerifyLoginOtpDto {
  email: string;
  code: string;
}

export interface OtpRequestDto {
  telephone: string;
}

export interface OtpVerifyDto {
  telephone: string;
  code: string;
}

export interface ForgotPasswordDto {
  email: string;
}

export interface ResetPasswordDto {
  token: string;
  nouveauMotDePasse: string;
}

/** Mot de passe oublie, etape 1 : la reponse, la meme que le compte existe ou non. */
export interface DemandeResetReponse {
  expireDansMinutes: number;
  /** En developpement seulement, quand le courriel n'a pas pu partir. */
  devCode?: string;
}

/** Mot de passe oublie, etape 2 : le code recu par courriel. */
export interface VerifierCodeResetDto {
  email: string;
  code: string;
}

/** Le bon code ouvre ce jeton : il sert a choisir le nouveau mot de passe. */
export interface CodeResetVerifie {
  jeton: string;
  expireDansMinutes: number;
}

export interface OtpLoginChallenge {
  requiresOtp: true;
  email: string;
  message: string;
  expiresInMinutes: number;
  devOtp?: string;
  /** S1d : APPLICATION pour le back-office ; absent ou EMAIL sinon. */
  methode?: MethodeCodeConnexion;
}

export interface UserDto {
  id: string;
  telephone: string;
  email?: string;
  nom: string;
  prenom: string;
  role: Role;
  roleOfficine?: RoleOfficine | null;
  langue: string;
  photoUrl?: string;
  estActif: boolean;
  doitChangerMotDePasse: boolean;
  /**
   * S1d : le code d'application est-il en place ? Un compte du back-office
   * qui ne l'a pas encore est conduit a sa mise en place, et rien d'autre.
   */
  codeApplicationActif?: boolean;
  /**
   * Le compte doit-il passer par le code d'application ? Toujours pour super
   * admin, admin national et regional ; pour l'admin de structure, quand le
   * super admin l'exige (Parametres > Securite). Absent : on suit le role.
   */
  codeApplicationExige?: boolean;
  /** 2026-12-28 : admin de structure ; la carte « Sécurité de connexion » existe. */
  codeApplicationPersonnelDisponible?: boolean;
  /** 2026-12-30 : patient, son compte Google est lie (jamais l identifiant Google). */
  googleLie?: boolean;
  /** 2026-12-30 : faux pour un patient cree par Google, tant qu il n a pas choisi de mot de passe. */
  motDePasseChoisi?: boolean;
  /** EF-01-08 : une fois l ordre verifie, le professionnel ne change plus son nom seul. */
  ordreVerifieLe?: string | null;
  /**
   * Les couleurs choisies par sa structure : toute son interface les prend.
   * `null` pour qui n'appartient a aucune structure (patient, administration
   * nationale, livreur) ou dont la structure garde la palette par defaut.
   */
  paletteStructure?: PaletteStructure | null;
  /**
   * La structure dont l'interface porte le nom : celle du professionnel, ou
   * pour un patient sa structure par defaut (ou partent ses demandes de
   * rendez-vous). `null` pour l'administration de la plateforme, un livreur,
   * ou un patient sans structure.
   */
  structure?: StructureEspaceView | null;
  creeLe: string;
  modifieLe: string;
}

// ─── Patient DTOs ──────────────────────────────────────────────────────────────
export interface CreatePatientDto {
  telephone: string;
  motDePasse: string;
  prenom: string;
  nom: string;
  dateNaissance: string;
  sexe: string;
  prefecture: string;
  sousPrefecture?: string;
  village?: string;
  groupeSanguin?: string;
  allergies?: string[];
  maladiesChroniques?: string[];
  urgenceNom?: string;
  urgenceTelephone?: string;
}

export interface UpdatePatientDto {
  prenom?: string;
  nom?: string;
  email?: string;
  langue?: string;
  photoUrl?: string;
  groupeSanguin?: string;
  allergies?: string[];
  maladiesChroniques?: string[];
  sousPrefecture?: string;
  village?: string;
  urgenceNom?: string;
  urgenceTelephone?: string;
}

export interface PatientFilters {
  prefecture?: string;
  page?: number;
  limit?: number;
  search?: string;
}

// ─── Consultation DTOs ─────────────────────────────────────────────────────────
export interface CreateConsultationDto {
  idPatient: string;
  motifPrincipal: string;
  symptomes?: string[];
}

export interface VitalsDto {
  temperature?: number;
  poidsKg?: number;
  tailleCm?: number;
  perimetreBrachial?: number;
  tensionSystolique?: number;
  tensionDiastolique?: number;
  frequenceCardiaque?: number;
  frequenceRespiratoire?: number;
  spo2?: number;
  glycemie?: number;
}

/**
 * La severite d'un diagnostic.
 *
 * **Nommee parce que le front l'avait recopiee de travers** : son selecteur
 * proposait `LEGERE` et `MODEREE`, et le serveur rejetait le diagnostic en
 * 400. Un type nomme fait echouer la compilation au lieu de laisser la faute
 * se decouvrir a l'usage.
 */
export type SeveriteDiagnostic = 'LEGER' | 'MODERE' | 'SEVERE' | 'CRITIQUE';

export type TypeDiagnostic = 'PRINCIPAL' | 'DIFFERENTIEL' | 'SECONDAIRE';

export type SourceDiagnostic = 'IA_LOCALE' | 'IA_CLAUDE' | 'MEDECIN' | 'ASC';

export interface DiagnosticDto {
  libelle: string;
  codeIcd11?: string;
  typeDiagnostic?: TypeDiagnostic;
  severite?: SeveriteDiagnostic;
  source: SourceDiagnostic;
}

export interface OrdonnanceDto {
  idMedicament: string;
  posologie: string;
  frequence: string;
  dureeJours: number;
  quantite?: number;
  instructions?: string;
  /**
   * EF-05-06 : pourquoi le prescripteur passe outre une alerte. L'API
   * recalcule les alertes de son cote — ce champ ne les declare pas, il les
   * justifie.
   */
  motifDepassement?: string;

  /**
   * EF-05-09 : renouvellements accordes, portes par l'ordonnance entiere. La
   * derniere valeur transmise fait foi pour le document en cours de redaction.
   * Refuse des qu'un produit reglemente y figure.
   */
  renouvellementsAutorises?: number;
}

export interface ReferralDto {
  idStructureCible: string;
  urgence: Urgence;
  resumeClinique: string;
}

export interface ConsultationFilters {
  idPatient?: string;
  idAsc?: string;
  statut?: EncounterStatus;
  page?: number;
  limit?: number;
}

// ─── Vaccination DTOs ──────────────────────────────────────────────────────────
export interface CreateVaccinationDto {
  idPatient: string;
  vaccinNom: string;
  codeEpi?: string;
  numeroLot?: string;
  siteInjection?: string;
  reaction?: string;
  dateProchaineD?: string;
}

export interface UpdateVaccinationDto {
  reaction?: string;
  urlCertificat?: string;
  dateProchaineD?: string;
}

export interface VaccinationFilters {
  idPatient?: string;
  vaccinNom?: string;
  page?: number;
  limit?: number;
}

// ─── Paiement DTOs ────────────────────────────────────────────────────────────
export interface InitierPaiementDto {
  idConsultation: string;
  montantGnf: number;
  modePaiement: ModePaiement;
  numeroOperateur?: string;
}

/**
 * Payer le panier d'une commande de pharmacie.
 *
 * **Aucun montant.** Il est fige en base au chiffrage par l'officine, et le
 * client n'a pas a le proposer : un montant qui vient du navigateur est un
 * montant qu'on peut baisser. Le paiement d'une consultation, lui, accepte
 * encore un montant propose — plafonne — pour les cas ou aucun tarif n'est
 * enregistre.
 */
export interface PayerCommandeDto {
  modePaiement: ModePaiement;
  numeroOperateur?: string;
}

export interface ConfirmerPaiementDto {
  referenceOperateur: string;
}

/**
 * Une facture telle que le patient la voit (EF-08).
 *
 * **Le front la typait jusqu'ici avec `montant`, `devise` et `methode`, qui
 * n'existent nulle part cote API** : il lisait des champs absents et affichait
 * du vide. Cette vue est le contrat, et elle porte les noms reels.
 */
export interface FactureView {
  id: string;
  /** La consultation reglee : c'est par elle qu'on rouvre un paiement. */
  idConsultation?: string | null;
  montantGnf: number;
  statut: InvoiceStatus;
  modePaiement?: ModePaiement | null;
  numeroOperateur?: string | null;
  /** La reference rendue par la passerelle : c'est la preuve du paiement. */
  referenceOperateur?: string | null;
  /**
   * Le lien de paiement de la passerelle. Present tant que la facture n'est
   * pas reglee : le patient peut y revenir sans qu'on recree une operation.
   */
  urlPaiement?: string | null;
  /**
   * Le dernier etat connu cote passerelle : `new`, `pending`, `success`,
   * `canceled`, `failed`, `error`, `expired`.
   *
   * Il existe pour que l'ecran dise ce qui s'est passe — « votre dernier
   * paiement a echoue » — sans rappeler la passerelle a chaque affichage.
   */
  statutOperateur?: string | null;
  payeeLe?: HorodatageApi | null;
  creeLe: HorodatageApi;
  consultation?: {
    motifPrincipal?: string | null;
    consulteeLE?: HorodatageApi | null;
  } | null;
}

/**
 * GET /paiements/a-regler — ce que le patient doit encore.
 *
 * **Une consultation tarifee n'a pas forcement de facture.** Rien ne facture
 * automatiquement : la facture naît au moment ou le paiement s'ouvre. Une
 * liste batie sur les seules factures laisserait donc invisible tout ce qui
 * n'a jamais ete paye — c'est-a-dire precisement ce qu'on vient regarder.
 */
export interface ADeReglerView {
  idConsultation: string;
  motif?: string | null;
  consulteeLE?: HorodatageApi | null;
  montantGnf: number;
  /** Absente tant que le paiement n'a jamais ete ouvert. */
  facture?: FactureView | null;
}

/** GET /paiements/historique */
export interface PageFacturesView {
  data: FactureView[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface PaiementFilters {
  statut?: InvoiceStatus;
  modePaiement?: ModePaiement;
  page?: number;
  limit?: number;
}

// ─── Notification DTOs ─────────────────────────────────────────────────────────
export interface SendNotificationDto {
  idDestinataire: string;
  type: TypeNotification;
  titre: string;
  contenu: string;
  canal: CanalNotification;
  metadata?: Record<string, unknown>;
}

export interface NotificationFilters {
  lu?: boolean;
  type?: TypeNotification;
  page?: number;
  limit?: number;
}

// ─── Structure DTOs ───────────────────────────────────────────────────────────
export interface CreateStructureDto {
  nom: string;
  type: TypeStructure;
  prefecture: string;
  commune?: string;
  quartier?: string;
  adresse?: string;
  telephone?: string;
  latitude?: number;
  longitude?: number;
  admin: {
    prenom: string;
    nom: string;
    telephone: string;
    email?: string;
  };
}

export interface CreatePharmacieDto {
  nom: string;
  prefecture: string;
  commune?: string;
  quartier?: string;
  adresse?: string;
  telephone?: string;
  latitude?: number;
  longitude?: number;
  pharmacien: {
    prenom: string;
    nom: string;
    telephone: string;
    email?: string;
  };
}

// ─── Triage DTOs ──────────────────────────────────────────────────────────────
export interface TriagePayload {
  ageAnnees?: number;
  symptomes: string[];
  constantes?: {
    temperature?: number;
    spo2?: number;
    frequenceRespiratoire?: number;
    frequenceCardiaque?: number;
    tensionSystolique?: number;
    glycemie?: number;
  };
}

export interface TriageHypothese {
  pathologie: string;
  score: number;
  signes: string[];
  conduite: string;
  urgence: Urgence;
}

export interface TriageResult {
  moteur: string;
  urgence: Urgence;
  alertes: string[];
  hypotheses: TriageHypothese[];
  recommandation: string;
  avertissement: string;
}

// ─── ASC DTOs ─────────────────────────────────────────────────────────────────
export interface CreateStockDto {
  idMedicament: string;
  quantite: number;
  unite: string;
  seuilAlerte?: number;
  datePeremption?: string;
}

export interface UpdateStockDto {
  quantite: number;
  unite: string;
  seuilAlerte?: number;
  datePeremption?: string;
}

export interface StockFilters {
  seuilAlerte?: boolean;
  page?: number;
  limit?: number;
}

export interface RapportFilters {
  mois: number;
  annee: number;
}

// ─── Médecin DTOs ─────────────────────────────────────────────────────────────
export interface SignerOrdonnanceDto {
  idOrdonnance: string;
}

/**
 * POST /pharmacien/ordonnances/verifier (EF-07-01). Le numero seul ne suffit
 * pas : il est sequentiel, donc devinable. Le code prouve que le porteur a
 * l'ordonnance en main.
 */
export interface VerifierOrdonnanceDto {
  numero: string;
  codeVerification: string;
}

export interface ValiderConsultationDto {
  /** Facultatif : le serveur ne l'a jamais exige. */
  notesMedecin?: string;
  idOrdonnances?: string[];
  tarifGnf?: number;
}

export interface RepondreReferencementDto {
  statut: 'ACCEPTE' | 'REFUSE';
  motifRefus?: string;
}

export interface MedecinFilters {
  statut?: ReferralStatus;
  prefecture?: string;
  page?: number;
  limit?: number;
}

// ─── Pharmacien DTOs ──────────────────────────────────────────────────────────
export interface DelivrancePayload {
  lignesDelivrees: {
    idLigneOrdonnance: string;
    quantiteDelivree: number;
    substitutId?: string;
  }[];
}

// ─── Canonical view models (API response shapes) ──────────────────────────────

// Les colonnes nullables de Prisma arrivent en `null`, pas en `undefined`.
export interface DiagnosticView {
  id: string;
  libelle: string;
  codeIcd11?: string | null;
  typeDiagnostic?: string;
  severite?: string | null;
  source: string;
}

/**
 * Gravite d'une alerte de prescription (EF-05-05). L'ordre compte :
 * `PRECAUTION` informe, les deux autres appellent un motif de depassement.
 */
export type NiveauInteraction =
  | 'PRECAUTION'
  | 'ASSOCIATION_DECONSEILLEE'
  | 'CONTRE_INDICATION';

/**
 * `RESULTATS_EN_ATTENTE` : des analyses ont ete demandees et ne sont pas
 * revenues. **C'est un avertissement, pas un verrou** — on prescrit parfois
 * un antipyretique tout de suite et on ajuste quand les resultats arrivent.
 * Son niveau reste `PRECAUTION`, donc il n'exige aucun motif.
 */
export type TypeAlertePrescription =
  | 'ALLERGIE'
  | 'INTERACTION'
  | 'CONTRE_INDICATION'
  | 'RESULTATS_EN_ATTENTE';

/**
 * Une raison de ne pas prescrire ce medicament a ce patient. L'alerte ne
 * bloque jamais : elle informe le prescripteur, qui reste seul juge et motive
 * son choix s'il passe outre (EF-05-06).
 */
export interface AlertePrescriptionView {
  type: TypeAlertePrescription;
  niveau: NiveauInteraction;
  /** Titre court, affichable tel quel. */
  libelle: string;
  detail: string;
  /** Conduite a tenir, quand le referentiel en propose une. */
  conduite?: string | null;
  /** Le medicament deja prescrit qui entre en interaction, le cas echeant. */
  medicamentEnCause?: string | null;
  /** Referentiel d'origine, pour pouvoir reexaminer une regle contestee. */
  source?: string | null;
}

/** Reponse de POST /consultations/:id/ordonnances/alertes. */
export interface AlertesPrescriptionView {
  alertes: AlertePrescriptionView[];
  /**
   * Calcule par l'API : au moins une alerte depasse la simple precaution, un
   * motif est donc attendu. Le client ne recalcule pas ce seuil.
   */
  motifRequis: boolean;
  /**
   * Lot T5 : sur une fiche en ligne, ce produit ne se prescrit pas (produit
   * reglemente, ou liste nationale). Nul ou absent sinon. L'API refuse de
   * toute facon l'ajout.
   */
  interditADistance?: RaisonInterditADistance | null;
}

// ── Lot T5 (2026-12-12) : l'ordonnance a distance ─────────────────────

/** Pourquoi un produit ne se prescrit pas en consultation en ligne. */
export type RaisonInterditADistance = 'REGLEMENTE' | 'LISTE';

/** Le message montre au medecin, a l'ecran comme dans l'erreur de l'API. */
export const MESSAGE_INTERDIT_A_DISTANCE = 'Ce medicament ne se prescrit pas en ligne : a prescrire en consultation au cabinet.';

/** Qui a change la case « reglemente » d'un produit, pour le journal d'audit. */
export type SourceReglemente = 'IMPORT' | 'ACCEPTATION' | 'ADMIN';

/** Un produit du catalogue national, vu de l'ecran « Prescription a distance ». */
export interface ProduitPrescriptionDistanceView {
  id: string;
  libelle: string;
  dci: string | null;
  forme: string | null;
  dosage: string | null;
  numeroAmm: string | null;
  estReglemente: boolean;
  interditADistance: {
    motif: string;
    ajouteLe: HorodatageApi;
    ajoutePar: { prenom: string; nom: string } | null;
  } | null;
}

/** POST /referentiels/medicaments/:id/interdit-distance (et /retirer). */
export interface MotifAdministrationDto {
  motif: string;
}

/** PUT /referentiels/medicaments/:id/reglemente : decocher exige un motif. */
export interface DefinirReglementeDto {
  reglemente: boolean;
  motif: string;
}

/** POST /consultations/:id/ordonnances/alertes */
export interface VerifierPrescriptionDto {
  idMedicament: string;
}

/** Un medicament prescrit. La delivrance se fait a ce niveau. */
export interface LigneOrdonnanceView {
  id: string;
  statut: StatutOrdonnance;
  posologie: string;
  frequence: string;
  dureeJours: number;
  quantite?: number | null;
  instructions?: string | null;
  medicament?: { id: string; libelle: string; dci?: string | null; nomCommercial?: string | null; forme?: string | null; dosage?: string | null; estReglemente?: boolean };
  /** Ce qui a ete montre au prescripteur au moment de la prescription. */
  alertes?: AlertePrescriptionView[] | null;
  motifDepassement?: string | null;
}

/**
 * L'ordonnance est un document, pas un medicament : c'est lui qui porte le
 * numero et le code que la pharmacie controle avant de delivrer (EF-05-07/08).
 * `codeVerification` n'est expose qu'au patient et au prescripteur — jamais
 * dans une liste destinee a un tiers.
 */
export interface OrdonnanceView {
  id: string;
  numero: string;
  statut: StatutOrdonnance;
  codeVerification?: string;
  valideJusquau: HorodatageApi;
  /** Calcule par l'API : `valideJusquau` depasse. */
  expiree: boolean;
  signeLe?: HorodatageApi | null;
  signataire?: { prenom: string; nom: string } | null;
  creeLe: HorodatageApi;
  lignes: LigneOrdonnanceView[];

  /** EF-05-09. Le numero et le code ne changent pas d'un cycle a l'autre. */
  renouvellementsAutorises: number;
  renouvellementsUtilises: number;
  /** Calcule par l'API : renouvellements restants, une fois l'ordonnance servie. */
  renouvellementsRestants: number;
  /** Calcule par l'API : au moins un medicament est a circuit reglemente (EF-05-12). */
  contientProduitReglemente: boolean;
  /** Lot T5 : redigee pendant une consultation en ligne (mention « Teleconsultation »). */
  aDistance?: boolean;
}

// Une constante non saisie arrive en `null` (colonne nullable Prisma serialisee
// telle quelle), pas en `undefined` : le type le dit desormais, pour que le
// client traite le cas au lieu de le supposer absent.
export interface ConstantesVitalesView {
  id?: string;
  temperature?: number | null;
  poidsKg?: number | null;
  tailleCm?: number | null;
  perimetreBrachial?: number | null;
  tensionSystolique?: number | null;
  tensionDiastolique?: number | null;
  frequenceCardiaque?: number | null;
  frequenceRespiratoire?: number | null;
  spo2?: number | null;
  glycemie?: number | null;
  alertes?: string[];
  /** Lot T4 : en ligne, ce sont les chiffres que le patient donne. */
  declareesParPatient?: boolean;
}

export interface ConsultationView {
  id: string;
  statut: EncounterStatus;
  motifPrincipal: string;
  consulteeLE: string;
  notesAsc?: string;
  notesMedecin?: string;
  idPatient?: string;
  constantes?: ConstantesVitalesView;
  asc?: { utilisateur: { prenom: string; nom: string } };
  /** `role` : « Dr » pour le medecin seul, pas pour la sage-femme. */
  medecinValideur?: { prenom: string; nom: string; role?: Role };
  diagnostics?: DiagnosticView[];
  ordonnances?: OrdonnanceView[];
}

// ─── Analytics DTOs ───────────────────────────────────────────────────────────
export interface AnalyticsFilters {
  prefecture?: string;
  debut?: string;
  fin?: string;
  annee?: number;
  mois?: number;
}

export interface ExportFilters {
  format: 'JSON' | 'CSV' | 'DHIS2';
  debut?: string;
  fin?: string;
  prefecture?: string;
}

/**
 * Une ligne de l'export : **un chiffre agrege**, jamais un patient
 * (decision du 2026-11-22). Par mois (AAAAMM, la periode mensuelle de DHIS2)
 * et par prefecture du patient.
 */
export interface LigneExportAgregee {
  periode: string;
  prefecture: string;
  /** CONSULTATIONS, VACCINATIONS, REFERENCEMENTS ou DIAGNOSTIC:<code ou libelle>. */
  indicateur: string;
  valeur: number;
}

// ─── Analytics — vues renvoyees par l'API ─────────────────────────────────────
// Ces formes sont le contrat entre analytics.service.ts (qui les declare comme
// type de retour) et le tableau de bord admin. Les declarer ici plutot que de
// les redeclarer dans le composant evite la derive silencieuse : un champ
// renomme cote API casse desormais le build de l'API, au lieu de vider un
// onglet sans aucun signal.

export interface AnalyticsKpisView {
  totalPatients: number;
  totalConsultations: number;
  /** Doses administrees. */
  totalVaccinations: number;
  /** Patients ayant recu au moins une dose : base de la jauge de couverture. */
  patientsVaccines: number;
  totalReferencements: number;
  totalAsc: number;
}

export interface ConsultationsParStatutView {
  statut: string;
  count: number;
}

export interface TopPathologieView {
  pathologie: string;
  count: number;
}

export interface DashboardAnalyticsView {
  kpis: AnalyticsKpisView;
  consultationsParStatut: ConsultationsParStatutView[];
  topPathologies: TopPathologieView[];
}

/**
 * Une ligne de « La plateforme en chiffres » (decision du 2026-12-07).
 * Rien que des nombres : ni liste, ni nom.
 */
export interface ChiffrePlateformeView {
  /** Comptes actifs, ou structures agreees et ouvertes. */
  total: number;
  /** Arrives depuis le 1er du mois en cours. */
  ceMois: number;
  /** Demandes deposees, pas encore tranchees ; null quand il n'y en a pas pour ce genre. */
  enAttente: number | null;
}

export type PersonnesPlateforme = 'patients' | 'praticiens' | 'soignants' | 'livreurs' | 'agentsAssurance';
export type StructuresPlateforme = 'pharmacies' | 'cliniques' | 'hopitaux' | 'centres' | 'laboratoires' | 'assurances';

/** Ce que l'administration de la plateforme voit en haut de son accueil. */
export interface ChiffresPlateformeView {
  personnes: Record<PersonnesPlateforme, ChiffrePlateformeView>;
  structures: Record<StructuresPlateforme, ChiffrePlateformeView>;
}

/** Un compteur de visites sur trois periodes glissantes (jours UTC, l'heure de Conakry). */
export interface PeriodesAudienceView {
  aujourdHui: number;
  septJours: number;
  trenteJours: number;
}

/**
 * Les visites de la plateforme (decision du 2026-12-07). Sans cookie, sans
 * outil exterieur : le serveur ne garde que des nombres par jour.
 */
export interface AudienceView {
  /** false quand le serveur n'a pas de Redis : rien n'est compte. */
  disponible: boolean;
  /** Le premier jour compte (AAAA-MM-JJ) ; avant, il n'y a rien. */
  depuis: string | null;
  /** Appareils differents sans compte connecte (estimation). */
  visiteurs: PeriodesAudienceView;
  pagesVues: PeriodesAudienceView;
  /** Comptes differents qui ont utilise la plateforme. */
  comptes: PeriodesAudienceView;
}

/**
 * Un point de la carte epidemiologique : une prefecture, ses cas.
 * R4 : aucune coordonnee de patient ; la carte compte, elle ne localise personne.
 */
export interface HeatmapPointView {
  prefecture: string;
  count: number;
  pathologies: Record<string, number>;
}

export type NiveauAlerte = 'ATTENTION' | 'ALERTE' | 'URGENCE';

export interface AlerteEpidemiqueView {
  pathologie: string;
  prefecture: string;
  nombre: number;
  seuil: number;
  niveau: NiveauAlerte;
  /** Serialise en chaine ISO par la reponse JSON. */
  dateDetection: string;
}

export interface CouvertureVaccinView {
  vaccin: string;
  patientsVaccines: number;
  totalPatients: number;
  tauxCouverture: number;
}

/** GET /analytics/vaccinations/couverture renvoie un objet, pas un tableau. */
export interface CouvertureVaccinaleView {
  totalPatients: number;
  couverture: CouvertureVaccinView[];
  prefecture: string;
}

export interface TendanceView {
  mois: string;
  consultations: number;
  vaccinations: number;
  referencements: number;
}

// ─── Consultation — vue detaillee (GET /consultations/:id) ────────────────────
// ConsultationView ci-dessus decrit la vue liste. Le detail renvoie davantage :
// le patient, les constantes, les diagnostics, les ordonnances et le
// referencement avec sa structure cible.
//
// Les champs de date sont typees `HorodatageApi` : le fil transporte toujours
// une chaine ISO, mais le meme type annote aussi le controleur, ou Prisma
// fournit un Date. L'union laisse passer les deux. Ce qui est garanti — et
// c'est le point — ce sont les noms et la presence des champs.
export type HorodatageApi = string | Date;

export interface PatientResumeView {
  id: string;
  qrCode?: string;
  dateNaissance?: HorodatageApi;
  sexe?: string;
  groupeSanguin?: string | null;
  allergies?: string[];
  utilisateur?: {
    prenom: string;
    nom: string;
    telephone: string;
    photoUrl?: string | null;
  };
}

export interface DiagnosticDetailView extends DiagnosticView {
  statutClinique: string;
  creeLe: HorodatageApi;
}

export interface ReferencementView {
  id: string;
  urgence: string;
  statut: string;
  resumeClinique: string;
  structureCible?: {
    id: string;
    nom: string;
    type: string;
    prefecture: string;
  };
}

export interface ConsultationDetailView {
  id: string;
  statut: EncounterStatus;
  motifPrincipal: string;
  symptomes: string[];
  notesAsc?: string | null;
  protocoleUtilise?: string | null;
  confianceIa?: number | null;
  resumeIa?: string | null;
  consulteeLE: HorodatageApi;
  patient: PatientResumeView;
  constantes?: ConstantesVitalesView | null;
  diagnostics: DiagnosticDetailView[];
  ordonnances: OrdonnanceView[];
  referencement?: ReferencementView | null;
  /** Lot T4 : consultation faite en ligne (video ou audio seul). */
  enLigne?: boolean;
  /** Lot T4 : la seance en ligne de cette fiche, pour sa barre d'appel. */
  rendezVous?: SeanceDeLaFicheView | null;
}

/** Lot T4 : ce que la fiche sait de sa seance en ligne. */
export interface SeanceDeLaFicheView {
  id: string;
  mode: ModeConsultation;
  statut: StatutRendezVous;
  prevuLe: HorodatageApi;
  dureeMinutes: number | null;
  seanceDebutLe: HorodatageApi | null;
  seanceFinLe: HorodatageApi | null;
}

// ─── Catalogues (listes deroulantes) ──────────────────────────────────────────

/**
 * Ce que le catalogue peut contenir, en liste fermee (decision du 2026-10-01).
 * Porte les exclusions d'assurance. Seul `MEDICAMENT` se prescrit.
 */
export type CategorieProduit =
  | 'MEDICAMENT'
  | 'LAIT_INFANTILE'
  | 'COMPLEMENT_ALIMENTAIRE'
  | 'COSMETIQUE'
  | 'HYGIENE'
  | 'PARAPHARMACIE'
  | 'DISPOSITIF_MEDICAL'
  | 'AUTRE';

export interface MedicamentView {
  id: string;
  /** Le nom a afficher, quelle que soit la categorie. Toujours present. */
  libelle: string;
  categorie: CategorieProduit;
  /**
   * DCI, forme et dosage n'existent que pour un medicament : un lait infantile
   * n'en a pas. La contrainte SQL `medicaments_medicament_complet` garantit
   * qu'un `MEDICAMENT` les porte toutes les trois.
   */
  dci?: string | null;
  nomCommercial?: string | null;
  forme?: string | null;
  dosage?: string | null;
  /**
   * EF-05-12 : circuit reglemente (stupefiant, psychotrope). L'ecran de
   * prescription le signale avant la saisie ; l'API applique la regle de toute
   * facon.
   */
  estReglemente?: boolean;
}

/**
 * Ce qu'il faut d'un produit du catalogue pour l'afficher dans une liste.
 * Remplace deux formes en ligne identiques, qui annonçaient `dci` et `dosage`
 * obligatoires alors qu'un article non medicamenteux n'en a pas.
 */
export interface ProduitResumeView {
  id: string;
  libelle: string;
  categorie: CategorieProduit;
  dci?: string | null;
  nomCommercial?: string | null;
  dosage?: string | null;
  forme?: string | null;
}

export interface StructureView {
  id: string;
  nom: string;
  type: string;
  prefecture: string;
}

// ─── Stocks (poste ASC) ───────────────────────────────────────────────────────
// GET /asc/stocks renvoie la ligne de stock avec son medicament, plus un
// indicateur `enAlerte` calcule par le service.
export interface StockAscView {
  id: string;
  quantite: number;
  seuilAlerte: number;
  unite: string;
  /**
   * La peremption la plus proche parmi les lots encore en stock, puisque la
   * sortie se fait au plus proche de la date. `Stock.datePeremption` a disparu
   * le 2026-09-30 ; ce contrat l'annoncait encore, et les deux ecrans de stock
   * affichaient donc une date que l'API n'envoyait plus.
   */
  peremptionLaPlusProche?: HorodatageApi | null;
  enAlerte: boolean;
  medicament: MedicamentView & { classeTherapeutique?: string | null };
}

// ─── Planning (rendez-vous d'un agent) ────────────────────────────────────────
// GET /asc/planning renvoie les rendez-vous a venir avec leur patient.
// L'horodatage s'appelle `prevuLe` : il n'y a ni `date` ni `heure` separes.
export interface RendezVousAscView {
  id: string;
  statut: string;
  motif?: string | null;
  prevuLe: HorodatageApi;
  patient?: {
    utilisateur?: { prenom: string; nom: string; telephone: string };
  };
}

// ─── Espace medecin ───────────────────────────────────────────────────────────

/** GET /medecin/consultations — consultations terminees en attente de validation. */
export interface ConsultationAValiderView {
  id: string;
  statut: EncounterStatus;
  motifPrincipal: string;
  consulteeLE: HorodatageApi;
  notesMedecin?: string | null;
  idMedecinValideur?: string | null;
  patient?: PatientResumeView;
  // La relation ASC est optionnelle en base : une consultation saisie hors
  // parcours agent arrive avec `asc: null`.
  asc?: { utilisateur: { prenom: string; nom: string } } | null;
  constantes?: ConstantesVitalesView | null;
  diagnostics: DiagnosticDetailView[];
  ordonnances: OrdonnanceView[];
}

/** GET /medecin/dashboard. `structure` est la structure de rattachement. */
export interface MedecinDashboardView {
  consultationsValidees: number;
  consultationsEnAttente: number;
  referencementsEnAttente: number;
  messagesNonLus: number;
  structure: { nom: string; type: string; prefecture: string } | null;
}

/**
 * Interlocuteur d'un message. `id` est absent du select cote API : le client
 * le reconstruit depuis idExpediteur / idDestinataire du message porteur.
 */
export interface UtilisateurResumeView {
  id?: string;
  prenom: string;
  nom: string;
  photoUrl?: string | null;
  role?: string;
}

// ─── Espace pharmacien ────────────────────────────────────────────────────────
// Medicament + tarif : le catalogue porte un prix national de reference.
export interface MedicamentTarifeView extends MedicamentView {
  /** Classe therapeutique en texte libre (« Antalgique »). Autre axe que `categorie`. */
  classeTherapeutique?: string | null;
  prixUnitaireGnf: number;
  /** Indique un produit cree et gere par l'officine connectee. */
  estPropreOfficine?: boolean;
}

export interface CreateProduitOfficineDto {
  libelle: string;
  categorie: Exclude<CategorieProduit, 'MEDICAMENT'>;
  prixUnitaireGnf: number;
  seuilAlerte?: number;
  unite?: string;
  /** Le code-barres de la boite, quand on cree le produit en la scannant. */
  codeBarres?: string;
}

export type UpdateProduitOfficineDto = Partial<Omit<CreateProduitOfficineDto, 'codeBarres'>>;

/** Une ligne de l'ordonnance au comptoir : c'est l'unite de delivrance. */
export interface LigneDelivranceView {
  id: string;
  posologie: string;
  frequence: string;
  dureeJours: number;
  quantite: number;
  statut: StatutOrdonnance;
  instructions?: string | null;
  medicament: MedicamentTarifeView;
  /** EF-05-12 : circuit reglemente, signale ligne par ligne au comptoir. */
  estReglemente: boolean;

  /**
   * Ce qui a deja ete remis sur cette ligne, substitutions comprises (P6-b).
   *
   * Une ligne peut avoir ete entamee dans une autre officine : la quantite
   * prescrite ne dit pas ce qu'il reste a servir.
   */
  quantiteServie: number;
  /** `quantite - quantiteServie`, jamais negatif. */
  resteAServir: number;

  /**
   * Calcule par l'API : **ce qui reste a servir** x prix unitaire.
   *
   * Et non la quantite prescrite : une ligne entamee ailleurs se facturait en
   * entier, et le comptoir annoncait le prix des dix boites alors que trois
   * etaient deja parties.
   */
  prixTotalGnf: number;
  /** Calcule par l'API : le principe actif figure dans les allergies du patient. */
  alerteAllergie: boolean;
}

/** Ordonnance telle que presentee au comptoir (GET /pharmacien/scan/:qrCode). */
export interface OrdonnanceDelivranceView {
  id: string;
  numero: string;
  statut: StatutOrdonnance;
  valideJusquau: HorodatageApi;
  /** Calcule par l'API : `valideJusquau` depasse au moment de la lecture. */
  expiree: boolean;
  signeLe: HorodatageApi | null;
  /** Calcule par l'API : signataire de l'ordonnance, ou l'agent a defaut. */
  medecinNom: string;
  lignes: LigneDelivranceView[];
  /** Calcule par l'API : somme des lignes restant a delivrer. */
  totalGnf: number;

  /** EF-05-09 : ce qu'il reste apres la delivrance en cours. */
  renouvellementsRestants: number;
  /** EF-05-12 : impose le controle d'identite au comptoir. */
  contientProduitReglemente: boolean;
}

/**
 * Reponse de POST /pharmacien/ordonnances/verifier (EF-07-01). Une ordonnance
 * refusee renvoie toujours un motif lisible au comptoir : le pharmacien doit
 * pouvoir l'expliquer au patient.
 */
export interface VerificationOrdonnanceView {
  valide: boolean;
  motif?: string;
  ordonnance?: OrdonnanceDelivranceView;
  patient?: PatientScanView;
}

/**
 * GET /pharmacien/ordonnances — ordonnances en attente des patients de la
 * prefecture de la pharmacie. `qrCode` permet d'ouvrir directement la
 * delivrance (meme parcours que le scan).
 */
export interface OrdonnanceEnAttenteView {
  id: string;
  numero: string;
  statut: StatutOrdonnance;
  valideJusquau: HorodatageApi;
  expiree: boolean;
  creeLe: HorodatageApi;
  signeLe: HorodatageApi | null;
  /** Les medicaments restant a delivrer, pour situer l'ordonnance en un coup d'oeil. */
  medicaments: MedicamentView[];
  patient: { prenom: string; nom: string; qrCode: string };
}

export interface PatientScanView {
  /**
   * L'identifiant du dossier. Necessaire au comptoir pour le tiers payant :
   * sans lui, un pharmacien pouvait scanner un patient sans pouvoir ensuite
   * controler son eligibilite.
   */
  id: string;
  prenom: string;
  nom: string;
  dateNaissance: string;
  sexe: string;
  groupeSanguin?: string;
  allergiesCritiques: string[];
}

export interface ScanPatientView {
  patient: PatientScanView;
  ordonnances: OrdonnanceDelivranceView[];
  totalOrdonnances: number;
}

/** GET /pharmacien/stocks — ligne de stock d'une officine. */
export interface StockPharmacieView {
  id: string;
  quantite: number;
  seuilAlerte: number;
  unite: string;
  /**
   * La peremption la plus proche parmi les lots encore en stock, puisque la
   * sortie se fait au plus proche de la date. `Stock.datePeremption` a disparu
   * le 2026-09-30 ; ce contrat l'annoncait encore, et les deux ecrans de stock
   * affichaient donc une date que l'API n'envoyait plus.
   */
  peremptionLaPlusProche?: HorodatageApi | null;
  margeGnf: number;
  medicament: MedicamentTarifeView;
  /**
   * Ce qui est sorti du rayon sur 30 et 90 jours : ventes au comptoir et
   * delivrances d'ordonnances, ventes annulees deduites. Dit quoi commander,
   * et ce qui dort.
   */
  vendus30j: number;
  vendus90j: number;
  /**
   * Le rangement, comme dans une vraie officine (2026-11-23) : le rayon,
   * l'endroit exact (« Rayon 3, etagere B »), et le froid, signale a la vente.
   */
  rayon?: { id: string; nom: string } | null;
  emplacement?: string | null;
  conserverAuFroid?: boolean;
  /** Le code-barres de la boite, lu a la douchette (2026-11-28). */
  codeBarres?: string | null;
}

/** Un produit dans le palmares des ventes (2026-11-28). */
export interface LignePalmaresView {
  idMedicament: string;
  libelle: string;
  categorie: CategorieProduit;
  /** Forme et dosage, s'il y en a : « comprime · 500 mg ». */
  detail: string | null;
  rayon: string | null;
  /** Sur la periode : comptoir paye et ordonnances delivrees. */
  quantiteVendue: number;
  /** L'argent entre, au prix paye : pas un calcul au prix du jour. */
  chiffreGnf: number;
  quantiteEnStock: number;
  unite: string;
  /** Ce que vaut le stock au prix de vente : l'argent qui dort en rayon. */
  valeurStockGnf: number;
}

/** GET /pharmacien/palmares — le palmares des ventes de l'officine. */
export interface PalmaresVentesView {
  /** 7, 30 ou 90 : la semaine, le mois, le trimestre. */
  jours: number;
  depuis: HorodatageApi;
  totaux: {
    chiffreGnf: number;
    quantiteVendue: number;
    /** Combien de produits differents se sont vendus. */
    produitsVendus: number;
    /** Combien de produits du stock entrent dans le calcul (filtres appliques). */
    produitsSuivis: number;
  };
  plusVendus: LignePalmaresView[];
  plusRentables: LignePalmaresView[];
  /** Les moins vendus parmi ceux qui se sont vendus. */
  moinsVendus: LignePalmaresView[];
  /** En rayon, et pas une vente sur la periode : les plus couteux d'abord. */
  dormants: LignePalmaresView[];
  nombreDormants: number;
  valeurDormanteGnf: number;
}

/** Un rayon de l'officine, dans une famille de produits. */
export interface RayonOfficineView {
  id: string;
  nom: string;
  categorie: CategorieProduit;
  ordre: number;
  /** Combien de produits du stock y sont ranges. */
  produits: number;
}

/** Ranger un produit : chaque champ absent reste tel quel, `null` efface. */
export interface RangementStockDto {
  idRayon?: string | null;
  emplacement?: string | null;
  conserverAuFroid?: boolean;
  codeBarres?: string | null;
}

export type MouvementStockType = 'ENTREE' | 'SORTIE' | 'AJUSTEMENT' | 'CORRECTION';

/** Mouvement signe dans le registre immuable de l'officine. */
export interface MouvementStockView {
  id: string;
  type: MouvementStockType;
  quantite: number;
  reference: string | null;
  motif: string | null;
  creeLe: HorodatageApi;
  medicament: { id: string; libelle: string } | null;
  lot: { id: string; numeroLot: string | null } | null;
  utilisateur: { id: string; prenom: string; nom: string };
  /** L'unite du stock (« boite », « flacon ») : la quantite se lit en clair. */
  unite?: string | null;
}

export interface AjusterLotStockDto {
  quantiteComptee: number;
  motif: string;
}

export interface AjustementLotStockView {
  idLot: string;
  quantiteAvant: number;
  quantiteComptee: number;
  variation: number;
  idMouvement: string | null;
}

// ─── Vaccinations ─────────────────────────────────────────────────────────────
// GET /vaccinations/me renvoie les lignes Prisma avec l'agent administrant.
// Les noms sont ceux du schema : `vaccinNom` et `administreLe`. Le front a
// longtemps tente `nomVaccin` et `dateAdministration`, qui n'existent pas.
export interface VaccinationView {
  id: string;
  vaccinNom: string;
  codeEpi?: string | null;
  numeroLot?: string | null;
  siteInjection?: string | null;
  reaction?: string | null;
  urlCertificat?: string | null;
  dateProchaineD?: HorodatageApi | null;
  administreLe: HorodatageApi;
  administrePar?: { prenom: string; nom: string; role?: string };
}

// ─── Structures de sante ──────────────────────────────────────────────────────

/**
 * GET /admin-structure/structures/publiques — liste ouverte, servie sans
 * authentification, qui alimente le choix de structure preferee du patient.
 * Le select est volontairement etroit : ni `estActive` (seules les actives
 * sortent), ni compteurs, ni utilisateurs rattaches.
 */
export interface StructurePubliqueView {
  id: string;
  nom: string;
  type: string;
  prefecture: string;
  adresse?: string | null;
  telephone?: string | null;
}

/**
 * GET /admin-structure/structures — vue super-admin : metadonnees des
 * structures, desactivees comprises. Les comptes rattaches restent prives.
 */
export interface StructureAdminView {
  id: string;
  nom: string;
  type: string;
  idStructureParente?: string | null;
  prefecture: string;
  adresse?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  telephone?: string | null;
  telephone2?: string | null;
  email?: string | null;
  photoUrl?: string | null;
  estActive: boolean;
  /**
   * Partenaire conventionne : seules ces structures sont sollicitees quand un
   * patient cherche a faire servir son ordonnance. Distinct de `estActive`,
   * qui dit seulement si la structure existe encore sur la plateforme.
   */
  estPartenaire: boolean;
  creeLe: HorodatageApi;
  /**
   * Supprimee : definitif, contrairement a `estActive = false`. Elle ne se
   * reactive plus, et ses comptes sont supprimes avec elle.
   */
  supprimeeLe?: HorodatageApi | null;
  motifSuppression?: string | null;
  /** Null si l auteur a depuis ete supprime. */
  supprimeePar?: { prenom: string; nom: string } | null;
}

/** Compte cree en meme temps qu'une structure ou une pharmacie. */
export interface CompteCreeView {
  id: string;
  prenom: string;
  nom: string;
  telephone: string;
  email?: string | null;
  role: Role;
}

/**
 * POST /admin-structure/structures et /pharmacies.
 *
 * Les deux renvoient la structure sous la cle `structure` — il n'existe pas de
 * cle `pharmacie`. Seul le compte cree change de nom : `admin` d'un cote,
 * `pharmacien` de l'autre.
 *
 * `motDePasseTemporaire` n'est present que si l'API a genere le mot de passe,
 * c'est-a-dire quand l'appelant n'en a pas fourni.
 */
// ─── Le dossier reglementaire d'une structure privee ──────────────────────────
//
// **La creation n'exigeait aucune preuve.** Une pharmacie sans agrement, une
// clinique sans autorisation d'exploitation entraient sur la plateforme comme
// les autres. Depuis le 2026-10-28, les quatre types prives ne se creent plus
// sans leur dossier : il bloque.

/**
 * Les pieces retenues.
 *
 * On ne garde que ce que les controles exigent reellement (campagne du
 * 27 juillet 2026) : aucun arrete d'application ne publie de liste
 * exhaustive, et inventer les autres aurait pose des obstacles que
 * l'administration elle-meme ne pose pas. `AUTRE` est la soupape — le jour ou
 * une direction exige le plan architectural, la piece se depose sans
 * migration.
 */
export type TypePieceAgrement =
  | 'AGREMENT_CREATION'
  | 'AGREMENT_EXPLOITATION'
  | 'DIPLOME_RESPONSABLE'
  | 'INSCRIPTION_ORDRE'
  /** L'assureur releve de la Banque Centrale, pas du ministere de la Sante. */
  | 'AGREMENT_ASSURANCE'
  | 'EXTRAIT_RCCM'
  /** La carte nationale d'identite du responsable. */
  | 'PIECE_IDENTITE_RESPONSABLE'
  | 'CERTIFICAT_RESIDENCE_RESPONSABLE'
  /** Assurance (2026-11-21) : statuts, passeport, casier, mandat, photo. */
  | 'STATUTS_SOCIETE'
  | 'PASSEPORT_RESPONSABLE'
  | 'CASIER_JUDICIAIRE_RESPONSABLE'
  | 'MANDAT_RESPONSABLE'
  /** La seule piece qui soit une image (JPEG ou PNG). */
  | 'PHOTO_RESPONSABLE'
  | 'AUTRE';

/** Une piece deposee. Le contenu ne passe jamais par le JSON : voir `GET /pieces/:id`. */
export interface PieceAgrementView {
  id: string;
  type: TypePieceAgrement;
  /** En octets, pour l'afficher sans toucher au disque. */
  taille: number;
  /** Renseigne pour `AUTRE`, qui ne dit rien de lui-meme. */
  libelle: string | null;
  deposeLe: HorodatageApi;
}

/** GET /admin-structure/structures/:id/dossier */
export interface DossierAgrementView {
  idStructure: string;
  nom: string;
  type: string;
  rccm: string | null;
  numeroAgrementCreation: string | null;
  numeroAgrementExploitation: string | null;
  lieuAutorise: string | null;
  /** Faux pour une structure publique : elle n'a rien a produire. */
  exigeDesPieces: boolean;
  /** Vrai aussi quand rien n'est exige — une structure publique est complete. */
  complet: boolean;
  manquantes: TypePieceAgrement[];
  pieces: PieceAgrementView[];
}

/** L'etat d'une demande d'agrement, du depot a la decision. */
export type StatutDemandeAgrement = 'RECUE' | 'EN_ANALYSE' | 'VALIDEE' | 'REFUSEE';

/** Une piece exigee, et le nom sous lequel le candidat la connait. */
export interface PieceExigeeView {
  type: TypePieceAgrement;
  /**
   * Le libelle vient du serveur et non de l'ecran : la meme piece s'appelle
   * « agrément de création » pour une officine et « acte de création » pour un
   * CHU. Un directeur d'hopital cherchant un « agrément » dans ses archives ne
   * trouverait rien.
   */
  libelle: string;
}

/**
 * GET /demandes-agrement/pieces-attendues
 *
 * Une entree par type qui produit un dossier. **Les deux ecrans lisent cette
 * liste au lieu de la recopier** - le formulaire public et la creation par
 * l'administration : une liste recopiee finit par mentir le jour ou
 * l'administration exige une piece de plus.
 */
export interface PiecesAttenduesView {
  type: string;
  /**
   * Faux pour un poste et un centre : l'administration les cree elle-meme, ils
   * ne se demandent pas par le formulaire public. Une compagnie d'assurance se
   * demande depuis le 2026-11-20.
   */
  demandable: boolean;
  /**
   * Nee d'un acte de l'Etat : **ni RCCM ni arrete d'exploitation**. L'ecran
   * masque ces deux champs, le serveur les efface s'ils arrivent quand meme.
   */
  estPublique: boolean;
  pieces: PieceExigeeView[];
}

/**
 * POST /demandes-agrement
 *
 * Le numero de dossier est la seule reference que possede un candidat sans
 * compte : il est genere par l'API, jamais par l'ecran.
 */
export interface DepotDemandeView {
  numero: string;
  statut: StatutDemandeAgrement;
  deposeLe: HorodatageApi;
}

/** GET /demandes-agrement — de quoi trier, pas de quoi instruire. */
export interface DemandeAgrementListeView {
  id: string;
  numero: string;
  statut: StatutDemandeAgrement;
  type: string;
  nom: string;
  prefecture: string;
  commune: string | null;
  quartier: string | null;
  telephone: string;
  deposeLe: HorodatageApi;
  /** Prenom et nom reunis : la liste n'a pas de colonne pour les separer. */
  responsable: string;
  nombrePieces: number;
  /** Pharmacie hospitaliere : le nom de l'hopital qui la demande. */
  structureParente: string | null;
}

/** Une piece du dossier, telle que l'ecran d'examen l'affiche. */
export interface PieceDemandeView {
  id: string;
  type: TypePieceAgrement;
  /** Jamais nul ici : a defaut de libelle saisi, le serveur replie sur le sien. */
  libelle: string;
  taille: number;
  deposeLe: HorodatageApi;
}

/** Ce que l'administration peut faire d'une demande, toujours avec un motif. */
export type ActionDemandeAgrement = 'MISE_EN_VERIFICATION' | 'VALIDATION' | 'REFUS';

/** Une ligne de l'historique d'une demande. */
export interface EvenementDemandeView {
  id: string;
  action: ActionDemandeAgrement;
  /** Le motif, tel qu'il est parti au candidat. */
  motif: string;
  /**
   * Vrai seulement si le courriel est **parti**. Faux sur une validation : le
   * responsable n'a pas ses identifiants, il faut le rappeler.
   */
  emailEnvoye: boolean;
  auteur: string | null;
  creeLe: HorodatageApi;
}

/** GET /demandes-agrement/:id — le dossier complet, pour decider. */
export interface DemandeAgrementView {
  id: string;
  numero: string;
  statut: StatutDemandeAgrement;
  type: string;
  nom: string;
  prefecture: string;
  commune: string | null;
  quartier: string | null;
  adresse: string | null;
  telephone: string;
  rccm: string | null;
  numeroAgrementCreation: string | null;
  numeroAgrementExploitation: string | null;
  lieuAutorise: string | null;
  estHopitalPublic: boolean;
  responsable: {
    prenom: string;
    nom: string;
    telephone: string;
    email: string;
  };
  pieces: PieceDemandeView[];
  /** Recalcule a chaque lecture : un dossier ancien doit se montrer incomplet. */
  manquantes: PieceExigeeView[];
  complet: boolean;
  motifRefus: string | null;
  examineLe: HorodatageApi | null;
  examinePar: string | null;
  idStructureCreee: string | null;
  /** Assurance seulement : le code propose, ou celui retenu une fois validee. */
  codeAssureur: string | null;
  modeEchange: ModeEchangeAssureur | null;
  /**
   * Pharmacie hospitaliere : l'hopital qui l'ouvre en son sein. Elle n'a pas
   * de pieces, elle opere sous l'autorisation de son hopital.
   */
  structureParente: { id: string; nom: string } | null;
  /** L'administrateur de l'hopital qui l'a demandee. */
  deposePar: string | null;
  /** Chaque action, de la plus ancienne a la plus recente. */
  historique: EvenementDemandeView[];
  deposeLe: HorodatageApi;
}

/**
 * Les identifiants reglementaires, a la creation.
 *
 * Tous optionnels dans le type : l'exigence depend du type de structure, et
 * c'est le serveur qui tranche. Une structure publique n'en fournit aucun.
 *
 * Le RCCM identifie l'entite juridique ; il **n'autorise aucune activite
 * sanitaire**. Deux formes circulent en Guinee et aucun texte officiel n'en
 * fixe le format : le serveur normalise plutot que de refuser.
 */
export interface IdentifiantsReglementairesDto {
  rccm?: string;
  /** Pour un assureur, la reference de la decision de la Banque Centrale. */
  numeroAgrementCreation?: string;
  /** Sans objet pour un assureur : pas d'arrete d'exploitation distinct. */
  numeroAgrementExploitation?: string;
  /** Le lieu que l'agrement autorise. Il peut differer de l'adresse. */
  lieuAutorise?: string;
}

export interface CreationStructureView {
  structure: StructureAdminView;
  admin: CompteCreeView;
  motDePasseTemporaire?: string;
  /** Vrai seulement si le courriel des identifiants est **parti**. */
  emailEnvoye: boolean;
}

/**
 * POST /admin-structure/pharmacies/demandes
 *
 * La pharmacie qu'un hopital demande d'ouvrir. L'adresse du titulaire est
 * obligatoire : ses identifiants y partiront a la validation.
 */
export interface DemandePharmacieHospitaliereDto {
  nom: string;
  prefecture: string;
  commune?: string;
  quartier?: string;
  adresse?: string;
  telephone?: string;
  pharmacien: { prenom: string; nom: string; telephone: string; email: string };
}

/** GET /admin-structure/pharmacies/demandes — le suivi, cote hopital. */
export interface DemandePharmacieView {
  id: string;
  numero: string;
  statut: StatutDemandeAgrement;
  nom: string;
  /** Prenom et nom du pharmacien titulaire propose. */
  titulaire: string;
  /** Le dernier motif de l'administration, tel qu'il est parti par courriel. */
  dernierMotif: string | null;
  deposeLe: HorodatageApi;
  examineLe: HorodatageApi | null;
}

export interface CreationPharmacieView {
  structure: StructureAdminView;
  pharmacien: CompteCreeView;
  motDePasseTemporaire?: string;
  /** Vrai seulement si le courriel des identifiants est **parti**. */
  emailEnvoye: boolean;
}

// ─── Espace admin de structure ────────────────────────────────────────────────

/** GET /admin-structure/agents — agents actifs rattaches a la structure. */
export interface AgentStructureView {
  id: string;
  /** 2026-12-28 : l'application d'authentification est en place ; l'administrateur peut la reinitialiser. */
  codeApplicationActif?: boolean;
  /** Lot metiers (2026-12-04) : le metier propre a la structure, s'il en a un. */
  metier?: { id: string; nom: string } | null;
  telephone: string;
  email?: string | null;
  prenom: string;
  nom: string;
  role: Role;
  creeLe: HorodatageApi;
  derniereConnexion?: HorodatageApi | null;
  /**
   * Ou le patient doit se rendre, pour un medecin : « Batiment B, bureau 12 ».
   *
   * **Facultatif** : beaucoup d hopitaux ne numerotent pas leurs bureaux et
   * l agent accompagne le patient a pied. `null` ne s affiche pas.
   */
  bureau?: string | null;
  /** Pour un medecin : sa specialite (`MEDECINE_GENERALE`, `DENTAIRE`...). */
  specialite?: SpecialiteMedicale | null;
  /** Numero d'inscription a l'ordre, et s'il a ete confronte au registre. */
  numeroOrdre?: string | null;
  ordreVerifie?: boolean;
  /** Un compte desactive reste dans la liste : on peut le reactiver. */
  estActif?: boolean;
  /** Pour un medecin : le service ou il exerce, s'il est rattache. */
  service?: { id: string; nom: string } | null;
  /**
   * 2026-12-15 : son equipe, jour ou nuit ; `null` = les deux. Elle range le
   * personnel ; l'argent d'une equipe se compte a l'heure du paiement.
   */
  equipe?: EquipeSoins | null;
}

/** PUT /admin-structure/agents/:id/bureau — un bureau change, un medecin demenage. */
export interface DefinirBureauDto {
  bureau: string | null;
}

/**
 * POST /admin-structure/agents.
 *
 * `agent` ne porte pas l'email : l'ecran affiche l'adresse saisie, pas une
 * valeur renvoyee par l'API. `motDePasseTemporaire` n'est present que si
 * l'API a genere le mot de passe.
 */
export interface CreationAgentView {
  agent: {
    id: string;
    telephone: string;
    prenom: string;
    nom: string;
    role: Role;
  };
  motDePasseTemporaire?: string;
}

/** POST /comptes/livreurs. La piece QR reste privee de l'administration. */
/**
 * POST /comptes/administrateurs — le super administrateur recrute l'encadrement.
 *
 * **Ces deux roles n'etaient creables par personne.** Ils figuraient dans
 * l'enumeration et dans les gardes de routes, mais aucun schema ne les
 * acceptait : le seul moyen d'en obtenir un etait le seed ou une insertion
 * SQL. En pratique, un unique super administrateur portait toute la
 * plateforme.
 *
 * **Aucune region n'est demandee, et ce n'est pas un oubli.** `Utilisateur`
 * ne porte aucun champ geographique, et `ADMIN_REGIONAL` figure dans les roles
 * que le controle d'acces laisse passer sans filtre : son perimetre est
 * aujourd'hui celui du national. Demander une prefecture ici afficherait un
 * cloisonnement qui n'existe pas. Le jour ou il sera pose, le champ viendra
 * avec lui.
 */
export interface CreerAdministrateurDto {
  prenom: string;
  nom: string;
  telephone: string;
  /** Son identifiant de connexion : tout non-patient se connecte par email. */
  email: string;
  role: 'ADMIN_REGIONAL' | 'ADMIN_NATIONAL';
}

/** GET /comptes/administrateurs. Sans mot de passe. */
export interface AdministrateurView {
  id: string;
  prenom: string;
  nom: string;
  telephone: string;
  email: string;
  role: 'ADMIN_REGIONAL' | 'ADMIN_NATIONAL';
  estActif: boolean;
  creeLe: HorodatageApi;
}

export interface CreationAdministrateurView {
  administrateur: AdministrateurView;
  motDePasseTemporaire: string;
}

// ═══════════════════════════════════════════════════════════════════
// EF-04 — Le plateau technique des laboratoires
//
// **Le renvoi vers un laboratoire se faisait a l'aveugle.** La liste proposee
// au medecin rendait tous les laboratoires actifs du pays, sans filtre sur ce
// qu'ils savent faire ni sur la geographie : le laboratoire recevait la
// demande et decouvrait qu'il ne faisait pas l'examen. Le patient, lui,
// s'etait deplace.
// ═══════════════════════════════════════════════════════════════════

/** D'ou vient ce laboratoire dans la liste du medecin. L'ordre est le parcours. */
export type OrigineLaboratoire = 'INTERNE' | 'CONSEILLE' | 'AUTRE';

/** Un examen que le laboratoire choisi ne realise pas. */
export interface ExamenNonCouvertView {
  id: string;
  libelle: string;
  codeLoinc: string;
}

/**
 * Un laboratoire, tel que l'ecran de prescription le montre.
 *
 * `couverts` / `demandes` sont le compte exact, pas un booleen : le medecin
 * doit voir « 3 sur 5 » et lesquels manquent **avant** de choisir, pas
 * decouvrir le probleme une fois le patient parti.
 */
export interface LaboratoireChoixView {
  id: string;
  nom: string;
  type: string;
  prefecture: string;
  origine: OrigineLaboratoire;
  /** Nombre d'examens demandes que ce laboratoire realise. */
  couverts: number;
  /** Nombre d'examens demandes. Zero quand aucun n'est encore coche. */
  demandes: number;
  /** Nommes, pour que la confirmation puisse les dire. */
  nonCouverts: ExamenNonCouvertView[];
  /**
   * Aucun examen declare : le laboratoire est repute tout savoir faire. Sans
   * cette regle, toutes les structures existantes disparaitraient des listes
   * le jour du deploiement.
   */
  plateauNonDeclare: boolean;
}

/** GET /hopital/laboratoires. Les trois groupes, dans l'ordre du parcours. */
export interface ChoixLaboratoiresView {
  interne: LaboratoireChoixView[];
  conseilles: LaboratoireChoixView[];
  autres: LaboratoireChoixView[];
  /** La prefecture sur laquelle `autres` est filtre, sauf elargissement. */
  prefecture: string | null;
  /** Vrai quand l'appelant a demande tout le pays. */
  toutLePays: boolean;
}

/** Une ligne du plateau technique, vue par le laboratoire qui la declare. */
export interface LignePlateauView {
  idExamen: string;
  codeLoinc: string;
  libelle: string;
  categorie: string;
  realise: boolean;
  delaiHeures: number | null;
  /** Renseigne seulement s'il differe du prix du referentiel national. */
  prixGnf: number | null;
  prixReferenceGnf: number | null;
}

/** GET /laboratoire/plateau-technique. */
export interface PlateauTechniqueView {
  idStructure: string;
  nom: string;
  /** Rien de declare : tout est repute realisable. L'ecran doit le dire. */
  nonDeclare: boolean;
  lignes: LignePlateauView[];
}

/** PUT /laboratoire/plateau-technique — la declaration complete, en un geste. */
export interface DeclarerPlateauDto {
  examens: {
    idExamen: string;
    realise: boolean;
    delaiHeures?: number | null;
    prixGnf?: number | null;
  }[];
}

/** Une structure conseillee par l'etablissement. */
export interface StructureConseilleeView {
  id: string;
  idStructureConseillee: string;
  nom: string;
  type: string;
  prefecture: string;
  declareLe: HorodatageApi;
}

/** POST /admin-structure/conseillees. */
export interface ConseillerStructureDto {
  idStructureConseillee: string;
}

/**
 * POST /comptes/livreurs, en multipart : ces champs dans `donnees`, et les six
 * pieces du dossier sous leur type (`CNI_RECTO`...). Un livreur cree par
 * l'administration a un dossier comme celui qui candidate.
 */
export interface CreerLivreurDto {
  prenom: string;
  nom: string;
  /** `AAAA-MM-JJ`. Dix-huit ans au moins : le serveur refuse un mineur. */
  dateNaissance: string;
  sexe: 'M' | 'F';
  telephone: string;
  /** Facultatif. Present, les identifiants y partent au lieu de l'ecran. */
  email?: string;
  quartier: string;
  prefecture: string;
  /** Commune de travail : la zone des courses qu'il recoit. */
  commune?: string;
}

/** GET /comptes/livreurs. Ne contient ni QR ni mot de passe. */
export interface LivreurAdminView {
  id: string;
  prenom: string;
  nom: string;
  telephone: string;
  quartier: string;
  prefecture: string;
  commune: string | null;
  estActif: boolean;
  creeLe: HorodatageApi;
}

export interface CreationLivreurView {
  livreur: LivreurAdminView;
  /** Le dossier enregistre avec le compte, deja valide. */
  numeroDossier: string;
  /**
   * Nul quand les identifiants sont partis par courriel : l'agent n'a alors
   * aucune raison de connaitre ce mot de passe. Renseigne seulement si le
   * livreur n'a pas d'email ou si l'envoi a echoue - a lui communiquer.
   */
  motDePasseTemporaire: string | null;
}

// ── Candidatures de motards livreurs ────────────────────────────────

export type StatutCandidatureLivreur = 'RECUE' | 'EN_ANALYSE' | 'VALIDEE' | 'REFUSEE';

export type TypePieceLivreur =
  | 'CNI_RECTO'
  | 'CNI_VERSO'
  | 'PERMIS_CONDUIRE'
  | 'CARTE_GRISE'
  | 'ASSURANCE'
  | 'CERTIFICAT_RESIDENCE';

/** POST /livreurs/candidatures — le numero est la seule reference du motard. */
export interface DepotCandidatureLivreurView {
  numero: string;
  statut: StatutCandidatureLivreur;
  deposeLe: HorodatageApi;
}

/** GET /livreurs/candidatures — de quoi trier, pas de quoi instruire. */
export interface CandidatureLivreurListeView {
  id: string;
  numero: string;
  statut: StatutCandidatureLivreur;
  prenom: string;
  nom: string;
  telephone: string;
  prefecture: string;
  commune: string | null;
  quartier: string;
  deposeParAdministration: boolean;
  nombrePieces: number;
  deposeLe: HorodatageApi;
}

/** Une piece du dossier. Son contenu se lit par une route gardee. */
export interface PieceCandidatureLivreurView {
  id: string;
  type: TypePieceLivreur;
  /** Lu dans les octets au depot : decide d'un apercu image ou PDF. */
  typeMime: 'application/pdf' | 'image/jpeg' | 'image/png';
  taille: number;
  deposeLe: HorodatageApi;
}

/** GET /livreurs/candidatures/:id — le dossier complet, pour decider. */
export interface CandidatureLivreurView {
  id: string;
  numero: string;
  statut: StatutCandidatureLivreur;
  deposeParAdministration: boolean;
  prenom: string;
  nom: string;
  /** `AAAA-MM-JJ`. */
  dateNaissance: string;
  /** Calcule a la lecture : un dossier ancien montre l'age d'aujourd'hui. */
  age: number;
  sexe: 'M' | 'F';
  telephone: string;
  email: string | null;
  prefecture: string;
  commune: string | null;
  quartier: string;
  pieces: PieceCandidatureLivreurView[];
  /** Recalcule a chaque lecture, comme pour l'agrement. */
  manquantes: TypePieceLivreur[];
  complet: boolean;
  motifRefus: string | null;
  examineLe: HorodatageApi | null;
  examinePar: string | null;
  idLivreurCree: string | null;
  deposeLe: HorodatageApi;
}

/** POST /livreurs/candidatures/:id/validation */
export interface ValidationCandidatureLivreurView {
  candidature: CandidatureLivreurView;
  /** Meme regle que `CreationLivreurView` : nul si parti par courriel. */
  motDePasseTemporaire: string | null;
}

/**
 * GET /admin-structure/stats.
 * `structure` provient d'un findUnique : le type garde la nullabilite.
 */
/** `GET /admin-structure/ma-structure` : ce que le menu doit savoir. */
export interface MaStructureView {
  id: string;
  nom: string;
  type: TypeStructure;
  hospitaliere: boolean;
}

export interface StatsStructureView {
  structure: StructureAdminView | null;
  totalAgents: number;
  totalConsultations: number;
  totalPatients: number;
}

// ─── Referencements (espace medecin) ─────────────────────────────────────────

/**
 * GET /medecin/referencements — referencement dirige vers la structure du
 * medecin, avec le contexte clinique de la consultation d'origine.
 * PUT /medecin/referencements/:id/repondre renvoie la meme forme.
 */
export interface ReferencementATraiterView {
  id: string;
  urgence: Urgence;
  statut: ReferralStatus;
  resumeClinique: string;
  motifRefus: string | null;
  urlDocument: string | null;
  creeLe: HorodatageApi;
  reponduLe: HorodatageApi | null;
  consultation: {
    id: string;
    motifPrincipal: string;
    symptomes: string[];
    consulteeLE: HorodatageApi;
    patient: PatientResumeView & { prefecture: string };
    constantes: ConstantesVitalesView | null;
    diagnostics: DiagnosticView[];
  };
  structureSource: StructureView | null;
  structureCible: StructureView;
}

// ─── Confidentialite patient ─────────────────────────────────────────────────

// `ConsentementView` vivait ici : c etait la ligne brute de la table. Elle est
// remplacee par la vue versionnee plus bas (EF-02-01), qui porte en plus le
// texte reellement presente et dit si l accord a seulement ete presume. Garder
// les deux aurait fait coexister deux notions de « consentement », dont une
// qui ne sait pas a quoi la personne a dit oui.

/** PUT /privacy/me/consents */
export interface SetConsentementDto {
  scope: ConsentScope;
  actif: boolean;
  source?: string;
  commentaire?: string;
}

/** GET /privacy/me/audit-logs — acces journalises au dossier du patient. */
/**
 * Une ligne du journal des acces au dossier, telle que le patient la lit
 * (EF-02-08).
 */
export interface AccesDossierView {
  id: string;
  /**
   * Le motif de route enregistre (`GET /:id`). Conserve pour une enquete ou
   * un signalement : c'est la trace technique. **Ne pas l'afficher seul** —
   * un patient ne lit pas « GET /:id ». Voir `libelle`.
   */
  action: string;
  ressource: string;
  idRessource: string | null;
  /**
   * La meme chose en mots de patient, sous forme de **cles de traduction** :
   * la phrase, et l'objet qu'elle designe.
   *
   * L'API ne rend pas de texte. L'application est bilingue — le selecteur de
   * langue est a l'ecran — et une phrase francaise figee s'afficherait telle
   * quelle a un patient ayant choisi l'anglais. La formulation vit donc dans
   * `apps/web/src/app/shared/i18n/{fr,en}.json`, comme tout le reste de
   * l'interface.
   *
   * La phrase attend un parametre `objet`, a remplacer par la traduction de
   * `libelleObjet`. Ce dernier est vide pour les phrases qui se suffisent a
   * elles-memes, comme le scan d'un code au comptoir.
   */
  libelle: string;
  libelleObjet: string;
  /**
   * `true` quand c'est le patient lui-meme qui a agi.
   *
   * Sans cette distinction, ses propres consultations noient celles des
   * tiers : dans la base de demonstration, elles representaient 273 lignes
   * sur 850.
   */
  parMoi: boolean;
  /** Le code HTTP rendu. Un refus (>= 400) est une tentative, pas un acces. */
  statutHttp: number | null;
  creeLe: HorodatageApi;
  utilisateur: {
    id: string;
    prenom: string;
    nom: string;
    role: Role;
  };
}

// ─── Notifications in-app ────────────────────────────────────────────────────

/** GET /notifications/me — une notification destinee a l'utilisateur connecte. */
export interface NotificationView {
  id: string;
  type: TypeNotification;
  titre: string;
  contenu: string;
  lienAction: string | null;
  metadonnees: Record<string, unknown> | null;
  luLe: HorodatageApi | null;
  creeLe: HorodatageApi;
}

/** GET /notifications/me/non-lues */
export interface NotificationsNonLuesView {
  nonLues: number;
}

/** Evenement Socket.IO `notification:new` — meme forme que la vue REST. */
export type NotificationTempsReel = NotificationView;

// ─── Parametres systeme (super-admin) ────────────────────────────────────────

/**
 * Les passerelles de paiement en ligne, que la plateforme peut couper (panne).
 * 2026-12-26 : les especes et la marge par defaut n'y sont plus ; chaque
 * structure decide des siennes.
 */
export interface ParametresFacturationView {
  paiementOrangeMoney: boolean;
  paiementMomo: boolean;
  /**
   * Paiements en mode demo (2026-12-30) : allume, aucun paiement mobile ne
   * passe par la passerelle ; il est confirme tout de suite, sans debit, avec
   * une reference `DEMO-`. Pour les tests seulement.
   */
  modeDemo: boolean;
}

export interface ParametresSecuriteView {
  /**
   * A la creation d'un dossier, accorder d'office les consentements
   * necessaires aux soins (DOSSIER_MEDICAL, RAPPELS_SMS). FHIR_EXPORT et
   * RECHERCHE_ANONYMISEE restent toujours au choix du patient.
   */
  consentementDefaut: boolean;
}

export interface ParametresAlertesView {
  /** Cas de paludisme par prefecture sur 30 jours avant alerte. */
  seuilPaludisme: number;
  /** Cas d'Ebola par prefecture sur 30 jours avant alerte. */
  seuilEbola: number;
  activerIA: boolean;
}

export interface ParametresSyncView {
  offlineMode: boolean;
  frequenceMinutes: number;
  ussdTimeoutSecondes: number;
}

/** GET /sync/config — sous-ensemble des parametres lu par le client web (file hors-ligne). */
export interface ConfigSyncView {
  offlineMode: boolean;
  frequenceMinutes: number;
}

/**
 * Identite de la plateforme (nom, logo, coordonnees). Editee par le
 * super-admin ; consommee par le web (landing, auth, footer, onglet), les
 * e-mails, les SMS/USSD et la documentation API. Aucune de ces valeurs ne
 * doit exister en dur dans le code.
 */
export interface ParametresIdentiteView {
  /** Nom affiche partout (ex. « KÈNÈYA »). */
  nom: string;
  /** Nom sans accent ni caracteres speciaux, pour les SMS et l'USSD (alphabet GSM). Derive du nom si vide. */
  nomCourt: string;
  slogan: string;
  /** URL absolue du logo televerse (vide = pas de logo, le nom est affiche seul). */
  logoUrl: string;
  adresse: string;
  ville: string;
  pays: string;
  telephone: string;
  telephoneSupport: string;
  emailContact: string;
  emailSupport: string;
  /** Nom d'expediteur des e-mails ; l'adresse reste celle du compte SMTP. */
  emailExpediteur: string;
  siteWeb: string;
  facebook: string;
  whatsapp: string;
  /** Mention de pied de page ; vide = « © <annee> <nom> — Tous droits reserves ». */
  copyright: string;
  /** Code ISO 4217 de la devise affichee (ex. GNF). */
  devise: string;
}

/**
 * GET /parametres/publics — sous-ensemble sans authentification, lu par le
 * web au demarrage (landing, pages d'auth, footer, titre d'onglet).
 */
export type IdentitePlateformeView = ParametresIdentiteView;

/** Valeurs persistees, toujours completes (defauts fusionnes cote serveur). */
/**
 * Duree de validite d'une ordonnance. Le cahier des charges en fait un
 * parametre administrable (decision D2 en attente) : jamais une constante.
 */
export interface ParametresPrescriptionView {
  /** Jours de validite a compter de la signature. */
  dureeValiditeJours: number;
  /** Longueur du code de verification remis au patient. */
  longueurCodeVerification: number;
  /**
   * Decision D2, non tranchee : faut-il la signature d'un medecin pour qu'une
   * ordonnance soit delivrable ? Tant qu'elle ne l'est pas, une ordonnance
   * redigee par un ASC et cloturee reste delivrable (`false`), ce qui est le
   * fonctionnement actuel sur le terrain. Passer a `true` impose la validation
   * medecin avant tout passage en pharmacie.
   */
  signatureObligatoire: boolean;

  /**
   * EF-05-12 : validite d'une ordonnance portant un produit a circuit
   * reglemente (stupefiant, psychotrope). Toujours plus courte que la duree
   * ordinaire ; la signature d'un medecin y est exigee quoi qu'il arrive.
   */
  dureeValiditeReglementeJours: number;

  /** EF-05-09 : plafond de renouvellements qu'un prescripteur peut accorder. */
  renouvellementsMax: number;
}

/** Regles du comptoir d'officine (addendum du 2026-09-28, point 1.1). */
export interface ParametresPharmacieView {
  /**
   * Categories soumises a ordonnance **en plus** des produits reglementes,
   * qui le sont toujours (EF-05-12).
   *
   * La question E de l'addendum — « la vente sans ordonnance est-elle
   * autorisee pour tous les produits ? » — n'est pas tranchee. La reponse
   * s'administre donc ici, comme les decisions D1 a D10, plutot que de vivre
   * en constante dans le code.
   */
  categoriesExigeantOrdonnance: CategorieProduit[];
}

/**
 * Elargissement des appels (M5) : sans preneur dans sa commune au bout de ce
 * delai, une ordonnance ou une course s'ouvre a toute la prefecture.
 */
export interface ParametresZonesView {
  delaiElargissementCommandeMinutes: number;
  delaiElargissementCourseMinutes: number;
  /** R1 : au-dela, depuis l'ouverture, l'appel s'arrete (sans pharmacie / sans motard). */
  delaiFinalCommandeMinutes: number;
  delaiFinalCourseMinutes: number;
}

/** Langues dans lesquelles un niveau administratif peut etre nomme. */
export type LangueLibelle = 'fr' | 'en' | 'pt';

/**
 * Un niveau administratif du pays (M1) : « Prefecture » en Guinee, « LGA » au
 * Nigeria, « Distrito » au Mozambique. Du plus large au plus fin.
 */
export interface NiveauAdministratifView {
  /** Identifiant stable, en minuscules : `prefecture`, `lga`, `distrito`... */
  code: string;
  libelles: { fr: string; en?: string; pt?: string };
}

/**
 * Le pays de l'installation (M1). Une installation sert un seul pays : ses
 * donnees de sante y restent, et son decoupage administratif y est declare.
 *
 * Les champs `commune` et `prefecture` des patients, structures et motards
 * portent respectivement le lieu du **niveau de base** (ou l'on cherche
 * d'abord une pharmacie ou un motard) et celui du **niveau d'elargissement**
 * (ou l'appel s'etend ensuite). Leurs noms techniques datent de la Guinee ;
 * leur sens vient d'ici.
 */
export interface ParametresPaysView {
  /** ISO 3166-1 alpha-2 : GN, SN, NG, MZ... */
  code: string;
  nom: string;
  /** Indicatif international : +224, +221, +234... */
  indicatifTelephone: string;
  /**
   * R14 : chiffres du numero national, sans indicatif (9 en Guinee, 10 au
   * Nigeria). Un numero d'une autre longueur est refuse la ou il identifie
   * une personne.
   */
  longueurNumero: number;
  niveaux: NiveauAdministratifView[];
  /** Code du niveau ou l'on cherche d'abord (la commune en Guinee). */
  niveauBase: string;
  /** Code du niveau ou l'appel s'etend ensuite (la prefecture en Guinee). */
  niveauElargissement: string;
}

export interface ParametresSystemeValeurs {
  identite: ParametresIdentiteView;
  facturation: ParametresFacturationView;
  securite: ParametresSecuriteView;
  alertes: ParametresAlertesView;
  sync: ParametresSyncView;
  prescription: ParametresPrescriptionView;
  pharmacie: ParametresPharmacieView;
  zones: ParametresZonesView;
  pays: ParametresPaysView;
  visuels: ParametresVisuelsView;
  teleconsultation: ParametresTeleconsultationView;
}

/** GET/PUT /admin-structure/parametres */
export interface ParametresSystemeView extends ParametresSystemeValeurs {
  modifieLe: HorodatageApi | null;
  idModifiePar: string | null;
  /**
   * R6 : des adresses sont enregistrees selon le decoupage du pays. Les codes
   * des niveaux, leur ordre, le niveau de base et le niveau d'elargissement ne
   * se modifient plus ; le nom, l'indicatif et les libelles, si.
   */
  decoupageFige: boolean;
  /**
   * R12 : des prix ou des montants sont enregistres. Ils n'ont pas de devise
   * propre : la changer les reetiquetterait sans les convertir. Elle ne se
   * modifie plus.
   */
  deviseFigee: boolean;
}

/** PUT /admin-structure/parametres — chaque section et chaque champ est optionnel. */
export interface UpdateParametresSystemeDto {
  identite?: Partial<ParametresIdentiteView>;
  facturation?: Partial<ParametresFacturationView>;
  securite?: Partial<ParametresSecuriteView>;
  alertes?: Partial<ParametresAlertesView>;
  sync?: Partial<ParametresSyncView>;
  prescription?: Partial<ParametresPrescriptionView>;
  pharmacie?: Partial<ParametresPharmacieView>;
  zones?: Partial<ParametresZonesView>;
  pays?: Partial<ParametresPaysView>;
  teleconsultation?: Partial<ParametresTeleconsultationView>;
}

/** POST /admin-structure/parametres/logo — reponse. */
export interface LogoPlateformeView {
  logoUrl: string;
}

// ═══════════════════════════════════════════════════════════════════
// P1 — Hopital : episode de soins et demande d'analyse (EF-03)
// Routes /hopital/* (AGENT_ACCUEIL, MEDECIN, ADMIN_STRUCTURE) et /patients/me/episodes.
// ═══════════════════════════════════════════════════════════════════

/**
 * GET /medecin/orientations — un patient que l'accueil a oriente vers ce
 * medecin (EF-03-05).
 *
 * L'orientation posait `EpisodeSoins.idResponsable` et creait un rendez-vous,
 * mais rien dans l'espace medecin ne lisait l'un ni l'autre : le patient
 * etait oriente vers quelqu'un qui ne le voyait jamais arriver.
 */
export interface OrientationMedecinView {
  idEpisode: string;
  numeroEpisode: string;
  statutEpisode: StatutEpisode;
  motif: string;
  service?: string | null;
  ouvertLe: HorodatageApi;
  /** Moment ou l'orientation a ete posee. */
  orienteLe: HorodatageApi;
  patient: {
    id: string;
    prenom: string;
    nom: string;
    dateNaissance: HorodatageApi;
    sexe: string;
    telephone: string;
  };
  structure: { id: string; nom: string };
  /** Present seulement si l'accueil a propose une date. */
  rendezVous?: {
    id: string;
    prevuLe: HorodatageApi;
    statut: string;
    motif?: string | null;
  } | null;
}

/**
 * POST /medecin/resultats/:idDemande/liberer — le medecin rend les resultats
 * visibles au patient (addendum du 2026-09-28).
 *
 * Le commentaire est la « traduction » : un resultat est ecrit pour un soignant,
 * et le patient qui le lit seul ne sait pas s'il doit s'inquieter.
 */
export interface LibererResultatsDto {
  commentaire?: string;
}

/**
 * GET /laboratoire/scan/:qrCode — ce que voit le laborantin qui scanne un
 * patient au comptoir.
 *
 * Volontairement etroit : l'identite minimale et les demandes encore a traiter
 * dans SON laboratoire. Un QR est un identifiant, pas une cle du dossier
 * medical — le pharmacien qui scanne le meme code voit des ordonnances et
 * aucune analyse.
 */
export interface ScanLaboratoireView {
  patient: {
    id: string;
    prenom: string;
    nom: string;
    dateNaissance: HorodatageApi;
    sexe: string;
    telephone: string;
  };
  demandes: {
    id: string;
    numero: string;
    statut: StatutDemandeAnalyse;
    urgence: Urgence;
    creeLe: HorodatageApi;
    consignesPatient?: string | null;
    examens: string[];
    /** Au moins un examen exige d'etre a jeun : a savoir avant de prelever. */
    aJeun: boolean;
  }[];
  totalDemandes: number;
}

/** Un lot recu : une quantite, une date de peremption, une origine. */
export interface LotStockView {
  id: string;
  numeroLot?: string | null;
  /** Ce qui reste de ce lot. */
  quantite: number;
  quantiteRecue: number;
  datePeremption?: HorodatageApi | null;
  prixAchatGnf: number;
  medicament: ProduitResumeView;
  /** PH1 : en quarantaine, le lot reste compte mais ne se vend plus. */
  quarantaine?: { depuis: string; motif: string } | null;
  /** PH1 : le lot a ete rappele (les patients ont ete prevenus). */
  rappeleLe?: string | null;
}

/** POST /pharmacien/approvisionnements — une ligne de la facture. */
export interface LigneApprovisionnementDto {
  idMedicament: string;
  quantite: number;
  numeroLot?: string;
  datePeremption?: HorodatageApi;
  prixAchatGnf?: number;
  unite?: string;
}

export interface CreerApprovisionnementDto {
  fournisseur: string;
  /** PH4 : la fiche du fournisseur ; son nom remplace alors le texte libre. */
  idFournisseur?: string;
  dateFacture: HorodatageApi;
  numeroFacture?: string;
  /** Photo ou scan de la facture : la piece qui justifie l'entree. */
  justificatifUrl?: string;
  lignes: LigneApprovisionnementDto[];
}

export interface ApprovisionnementView {
  id: string;
  numero: string;
  numeroFacture?: string | null;
  fournisseur: string;
  /** PH4 : la fiche et la commande, quand il y en a. */
  idFournisseur?: string | null;
  idCommande?: string | null;
  dateFacture: HorodatageApi;
  justificatifUrl?: string | null;
  montantTotalGnf: number;
  creeLe: HorodatageApi;
  saisiPar: { id: string; prenom: string; nom: string };
  lots: LotStockView[];
}

/** GET /pharmacien/peremptions — ce qui approche de sa date, ou l'a depassee. */
export interface PeremptionProcheView {
  idLot: string;
  numeroLot?: string | null;
  quantite: number;
  datePeremption: HorodatageApi;
  /** Negatif quand la date est passee. */
  joursRestants: number;
  perime: boolean;
  unite: string;
  medicament: ProduitResumeView;
}

/** Ou en est la demande qu'un patient a faite depuis chez lui. */
export type StatutDemandeRendezVous = 'EN_ATTENTE' | 'ACCEPTEE' | 'REFUSEE' | 'ANNULEE';

/** POST /patients/me/demandes-rendez-vous — le patient demande depuis chez lui. */
export interface CreerDemandeRendezVousDto {
  motif: string;
  /** A defaut, l'etablissement prefere du dossier. */
  idStructure?: string;
  /** S'il connait un medecin ; sinon l'accueil oriente la demande. */
  idMedecin?: string;
  /** Lot T1 : « Au cabinet » par defaut. */
  mode?: ModeConsultation;
  /** Lot T1, en ligne seulement : les reponses aux questions et le test. */
  preparation?: PreparationTeleconsultationDto;
  /** Lot T1, en ligne seulement : la version des conditions acceptee. */
  idTexteConsentement?: string;
  /** Lot T1, en ligne seulement : le patient a dit n'avoir aucun signe d'urgence. */
  aucunSigneUrgence?: true;
  /** Lot T7, en ligne seulement : la consultation choisie parmi celles de la clinique. */
  idActeEnLigne?: string;
}

// ── Lot T1 (2026-12-11) : la demande de teleconsultation ─────────────

/** Ou se passe la consultation demandee. */
export type ModeConsultation = 'CABINET' | 'EN_LIGNE';
export const MODES_CONSULTATION: readonly ModeConsultation[] = ['CABINET', 'EN_LIGNE'];

export type AppareilTeleconsultation = 'ANDROID' | 'IPHONE' | 'ORDINATEUR_CAMERA' | 'AUTRE';
export const APPAREILS_TELECONSULTATION: readonly AppareilTeleconsultation[] = ['ANDROID', 'IPHONE', 'ORDINATEUR_CAMERA', 'AUTRE'];

export type ConnexionTeleconsultation = 'WIFI' | 'RESEAU_4G' | 'FAIBLE_OU_INCONNUE';
export const CONNEXIONS_TELECONSULTATION: readonly ConnexionTeleconsultation[] = ['WIFI', 'RESEAU_4G', 'FAIBLE_OU_INCONNUE'];

/** Peut-il montrer la partie du corps concernee ? */
export type PeutMontrer = 'OUI' | 'NON' | 'SANS_OBJET';
export const REPONSES_PEUT_MONTRER: readonly PeutMontrer[] = ['OUI', 'NON', 'SANS_OBJET'];

/** Le resultat du test de l'appareil : le premier point en echec, ou OK. */
export type ResultatTestAppareil = 'OK' | 'CAMERA_KO' | 'MICRO_KO' | 'CONNEXION_FAIBLE' | 'NON_FAIT';
export const RESULTATS_TEST_APPAREIL: readonly ResultatTestAppareil[] = ['OK', 'CAMERA_KO', 'MICRO_KO', 'CONNEXION_FAIBLE', 'NON_FAIT'];

/**
 * Les signes d'urgence qui arretent une demande en ligne. Ils ne sont jamais
 * envoyes ni enregistres : la demande s'arrete sur l'appareil du patient.
 */
export const SIGNES_URGENCE = [
  'DOULEUR_POITRINE',
  'DIFFICULTE_RESPIRER',
  'SAIGNEMENT_IMPORTANT',
  'PERTE_CONNAISSANCE',
  'PARALYSIE_OU_PAROLE',
  'CONVULSIONS',
] as const;
export type SigneUrgence = (typeof SIGNES_URGENCE)[number];

export interface PreparationTeleconsultationDto {
  appareil: AppareilTeleconsultation;
  connexion: ConnexionTeleconsultation;
  /** Un endroit calme, ou il sera seul. */
  endroitCalme: boolean;
  peutMontrer: PeutMontrer;
  testAppareil: ResultatTestAppareil;
}

/** Pourquoi on conseille le cabinet. Un conseil, jamais un blocage. */
export type RaisonConseilCabinet =
  | 'APPAREIL_INADAPTE'
  | 'CONNEXION_FAIBLE'
  | 'PAS_D_ENDROIT_CALME'
  | 'NE_PEUT_PAS_MONTRER'
  | 'TEST_CAMERA_KO'
  | 'TEST_MICRO_KO'
  | 'TEST_NON_FAIT';

/**
 * Les raisons de conseiller le cabinet. Fonction pure, partagee : l'ecran
 * affiche exactement ce que le serveur enregistre.
 */
export function raisonsConseilCabinet(p: PreparationTeleconsultationDto): RaisonConseilCabinet[] {
  const r: RaisonConseilCabinet[] = [];
  if (p.appareil === 'AUTRE') r.push('APPAREIL_INADAPTE');
  if (p.connexion === 'FAIBLE_OU_INCONNUE' || p.testAppareil === 'CONNEXION_FAIBLE') r.push('CONNEXION_FAIBLE');
  if (!p.endroitCalme) r.push('PAS_D_ENDROIT_CALME');
  if (p.peutMontrer === 'NON') r.push('NE_PEUT_PAS_MONTRER');
  if (p.testAppareil === 'CAMERA_KO') r.push('TEST_CAMERA_KO');
  if (p.testAppareil === 'MICRO_KO') r.push('TEST_MICRO_KO');
  if (p.testAppareil === 'NON_FAIT') r.push('TEST_NON_FAIT');
  return r;
}

export interface PreparationTeleconsultationView extends PreparationTeleconsultationDto {
  conseilCabinet: boolean;
  raisonsConseil: RaisonConseilCabinet[];
  consentiLe: HorodatageApi;
  versionConsentement: number;
}

/** GET /patients/me/teleconsultation */
export interface TeleconsultationInfoView {
  /** Fermee tant que l'administration ne l'a pas ouverte. */
  ouverte: boolean;
  /**
   * Le numero d'urgence a afficher ; vide s'il n'y en a pas. D'abord celui de
   * la structure par defaut du patient (2026-12-12), sinon celui de la
   * plateforme.
   */
  numeroUrgence: string;
  /** Le nom de la structure dont c'est le numero ; `null` : celui de la plateforme. */
  structureUrgence: string | null;
  /** Les conditions en vigueur ; `null` sans texte publie (le mode en ligne reste alors ferme). */
  texteConsentement: TexteConsentementView | null;
  /**
   * Lot T2 : les etablissements qui proposent la consultation en ligne. Le
   * patient ne voit « En ligne » que pour eux.
   */
  etablissements: string[];
  /**
   * Lot T7 : les consultations en ligne de chaque etablissement, avec leur
   * prix. Le patient choisit la sienne a la derniere etape.
   */
  consultations: Record<string, ConsultationEnLigneView[]>;
  /** Lot T2 : sans adresse e-mail, le patient est invite a en ajouter une. */
  aUnEmail: boolean;
}

/** Lot T7 : une consultation proposee en ligne, au prix du cabinet. */
export interface ConsultationEnLigneView {
  id: string;
  libelle: string;
  prixGnf: number;
}

/** Lot T2 : les regles d'une clinique, posees par son responsable. */
export interface ReglesTeleconsultationView {
  /** La clinique propose la consultation en ligne. */
  proposee: boolean;
  /** La duree d'une seance, de 10 a 60 minutes. */
  dureeMinutes: number;
  /** L'ouverture nationale, posee par l'administration. */
  ouverteNationalement: boolean;
  /**
   * Les consultations actives de la clinique, au prix de ses tarifs. Lot T7 :
   * cochees, elles sont proposees en ligne et le patient choisit.
   */
  actes: { id: string; libelle: string; prixGnf: number; proposeEnLigne: boolean }[];
  /** Lot T6 : annulation sans frais jusqu'a ce delai avant l'heure (0 a 72 h). */
  delaiAnnulationHeures: number;
  /** Lot T6 : la part rendue apres ce delai ou en cas d'absence (0 a 100 %). */
  remboursementTardifPourcent: number;
}

export interface ReglesTeleconsultationDto {
  proposee: boolean;
  /** Lot T7 : les consultations proposees en ligne ; les autres ne le sont plus. */
  idsActesEnLigne: string[];
  dureeMinutes: number;
  delaiAnnulationHeures: number;
  remboursementTardifPourcent: number;
}

/** Lot T6 : la regle d'annulation par defaut d'une clinique. */
export const DELAI_ANNULATION_DEFAUT_HEURES = 2;
export const DELAI_ANNULATION_MAX_HEURES = 72;
export const REMBOURSEMENT_TARDIF_DEFAUT_POURCENT = 0;

/** Les bornes de la duree d'une seance en ligne, en minutes. */
export const DUREE_SEANCE_MIN = 10;
export const DUREE_SEANCE_MAX = 60;
export const DUREE_SEANCE_DEFAUT = 20;

/** Lot T2 : l'accueil accepte une demande en ligne en fixant medecin et heure. */
export interface AccepterTeleconsultationDto {
  idMedecin: string;
  prevuLe: HorodatageApi;
  /**
   * L'accueil peut baisser le prix vu par le patient, jamais l'augmenter.
   * Avec un motif, note au journal d'audit.
   */
  prixGnf?: number;
  motifPrix?: string;
}

/** Lot T2 : la seance fixee, vue par le patient et par l'accueil. */
export interface SeanceTeleconsultationView {
  idRendezVous: string;
  prevuLe: HorodatageApi;
  dureeMinutes: number;
  medecin: { id: string; prenom: string; nom: string; role?: Role };
  /** Le prix fige a l'acceptation. */
  montantGnf: number;
  /** Ce qui reste a payer ; 0 quand c'est paye. */
  resteGnf: number;
  idFacture: string | null;
  payee: boolean;
  /** Lot T3 : PRESENT des que le patient entre dans la salle (son clic note la presence). */
  statut: StatutRendezVous;
  /** Lot T3 : l'accueil a confirme la presence ; nul tant qu'il ne l'a pas fait. */
  presenceConfirmeeLe: HorodatageApi | null;
  /** Lot T3 : la premiere entree du patient dans la salle, gardee s'il sort et revient. */
  entreSalleLe: HorodatageApi | null;
  /** Lot T3 : le patient est dans la salle en ce moment. */
  dansLaSalle: boolean;
  /** Lot T3 : la salle s'ouvre 5 minutes avant et se ferme 15 minutes apres l'heure. */
  salleOuvreLe: HorodatageApi;
  salleFermeLe: HorodatageApi;
  /** Lot T4 : la premiere fois que le patient a decroche ; nul avant. */
  seanceDebutLe: HorodatageApi | null;
  /** Lot T4 : le « Terminer » du medecin. */
  seanceFinLe: HorodatageApi | null;
  /** Lot T4 : on peut relancer l'appel jusqu'a la fin prevue + 10 minutes. */
  relanceJusquA: HorodatageApi;
  interrompueLe: HorodatageApi | null;
  raisonInterruption: RaisonInterruption | null;
  /**
   * Lot T6 : la regle d'annulation de la clinique, figee sur la seance a
   * l'acceptation (comme le prix), montree au patient avant de payer.
   */
  regleAnnulation: RegleAnnulationSeance;
  /** Lot T6 : jusqu'a quand le patient annule sans frais, ou demande une autre heure. */
  limiteAnnulationLe: HorodatageApi;
  annuleeLe: HorodatageApi | null;
  origineAnnulation: OrigineAnnulationSeance | null;
  motifAnnulation: MotifAnnulationSeance | null;
  /** Lot T6 : apres une annulation par la clinique, le choix du patient ; nul tant qu'il n'a pas choisi. */
  choixPatient: ChoixApresAnnulation | null;
  /** Lot T6 : le patient a demande une autre heure ; l'accueil reprogramme. */
  autreHeureDemandeeLe: HorodatageApi | null;
  absentLe: HorodatageApi | null;
  /** Seconde chance (2026-12-31) : nulle tant qu'elle n'a jamais ete offerte. */
  secondeChance: SecondeChanceView | null;
  /**
   * Lot T6 : l'etat des remboursements, sans rien d'autre. Au plus un
   * d'annulation ou d'absence, plus un par paiement confirme trop tard.
   */
  remboursements: EtatRemboursementSeance[];
}

/** Lot T6 : la regle d'annulation d'une seance. */
export interface RegleAnnulationSeance {
  delaiHeures: number;
  remboursementTardifPourcent: number;
}

export type OrigineAnnulationSeance = 'PATIENT' | 'CLINIQUE';
export type MotifAnnulationSeance = 'MEDECIN_INDISPONIBLE' | 'PROBLEME_TECHNIQUE' | 'FERMETURE' | 'AUTRE';
export const MOTIFS_ANNULATION_SEANCE: readonly MotifAnnulationSeance[] = ['MEDECIN_INDISPONIBLE', 'PROBLEME_TECHNIQUE', 'FERMETURE', 'AUTRE'];
export type ChoixApresAnnulation = 'REMBOURSEMENT' | 'REPROGRAMMATION';
export type RaisonRemboursementSeance = 'ANNULATION_PATIENT' | 'ANNULATION_TARDIVE' | 'ABSENCE' | 'ANNULATION_CLINIQUE' | 'PAIEMENT_TARDIF';
export type StatutRemboursementSeance = 'A_FAIRE' | 'REMBOURSE';

export interface EtatRemboursementSeance {
  numero: string;
  raison: RaisonRemboursementSeance;
  montantGnf: number;
  statut: StatutRemboursementSeance;
  rembourseLe: HorodatageApi | null;
}

/** Lot T6 : la limite d'annulation sans frais d'une seance. */
export function limiteAnnulation(prevuLe: Date, delaiHeures: number): Date {
  return new Date(prevuLe.getTime() - delaiHeures * 3_600_000);
}

/**
 * Lot T6 : apres une annulation par la clinique, le patient qui avait paye a
 * 7 jours pour choisir. Sans choix, le remboursement entier est cree tout seul :
 * l'argent ne reste jamais bloque sur le compte de la plateforme.
 */
export const DELAI_CHOIX_APRES_ANNULATION_JOURS = 7;

/** Lot T6 : la date a laquelle le remboursement entier devient automatique. */
export function limiteChoixApresAnnulation(annuleeLe: Date): Date {
  return new Date(annuleeLe.getTime() + DELAI_CHOIX_APRES_ANNULATION_JOURS * 86_400_000);
}

/**
 * Seconde chance (2026-12-31) : une seance en ligne payee et manquee une
 * premiere fois se refait une fois, sans payer. Le patient a 7 jours pour
 * donner ses disponibilites ; l'accueil fixe l'heure. Sans reponse, ou
 * manquee une seconde fois, la regle d'absence de la clinique s'applique.
 */
export const DELAI_SECONDE_CHANCE_JOURS = 7;
/** Les creneaux proposes tombent dans les 30 jours qui suivent. */
export const HORIZON_CRENEAUX_SECONDE_CHANCE_JOURS = 30;
export const MAX_CRENEAUX_SECONDE_CHANCE = 3;

export type MomentCreneau = 'MATIN' | 'APRES_MIDI' | 'SOIR';
export const MOMENTS_CRENEAU: readonly MomentCreneau[] = ['MATIN', 'APRES_MIDI', 'SOIR'];

/** Un creneau propose par le patient : un jour et un moment, jamais de texte libre. */
export interface CreneauSecondeChance {
  /** AAAA-MM-JJ. */
  date: string;
  moment: MomentCreneau;
}

export interface SecondeChanceView {
  /** Jusqu'a quand le patient peut donner ses disponibilites. */
  jusquA: HorodatageApi;
  /** Le patient peut encore envoyer ses creneaux. */
  ouverte: boolean;
  demandeeLe: HorodatageApi | null;
  creneaux: CreneauSecondeChance[];
  /** La fenetre de l'espace patient a ete vue (elle ne s'ouvre qu'une fois). */
  vueLe: HorodatageApi | null;
  /** L'accueil a fixe la nouvelle heure. */
  utiliseeLe: HorodatageApi | null;
  /** Pas de disponibilites a temps. */
  expireeLe: HorodatageApi | null;
}

/** La date jusqu'a laquelle le patient absent peut donner ses disponibilites. */
export function limiteSecondeChance(absentLe: Date): Date {
  return new Date(absentLe.getTime() + DELAI_SECONDE_CHANCE_JOURS * 86_400_000);
}

/** POST /patients/me/teleconsultations/:id/seconde-chance. */
export interface SecondeChanceDto {
  creneaux: CreneauSecondeChance[];
}

/** Lot T6 : POST /hopital/teleconsultations/seances/:id/annuler. */
export interface AnnulerSeanceCliniqueDto {
  motif: MotifAnnulationSeance;
}

/** Lot T6 : POST /me/teleconsultations/:id/choix, apres une annulation par la clinique. */
export interface ChoixApresAnnulationDto {
  choix: ChoixApresAnnulation;
}

/** Lot T6 : POST /remboursements-seance/:id/fait (administration de la plateforme). */
export interface MarquerRembourseDto {
  referenceRemboursement: string;
}

/**
 * Lot T6 : un remboursement de seance, pour l'administration de la
 * plateforme. Montants, patient, clinique et paiement : aucun texte medical.
 */
export interface RemboursementSeanceView extends EtatRemboursementSeance {
  id: string;
  creeLe: HorodatageApi;
  payeGnf: number;
  pourcentage: number;
  raison: RaisonRemboursementSeance;
  referencePaiement: string | null;
  numeroPayeur: string | null;
  referenceRemboursement: string | null;
  patient: { prenom: string; nom: string; telephone: string | null };
  structure: { id: string; nom: string };
}

/**
 * Lot T4 : ce que le patient a declare lui-meme dans la salle. Des donnees
 * medicales : seuls le patient et le medecin de la seance les recoivent,
 * jamais l'accueil ni l'administrateur de la clinique.
 */
export interface DeclarationsPatientSeance {
  temperatureDeclaree: number | null;
  poidsDeclareKg: number | null;
}

/** Lot T4 : la seance vue par le patient (ou par le medecin de la seance). */
export interface SeancePatientView extends SeanceTeleconsultationView, DeclarationsPatientSeance {}

/** Lot T4 : pourquoi une seance en ligne s'est arretee avant d'etre faite. */
export type RaisonInterruption = 'VIDEO_REQUISE' | 'COUPURE' | 'NON_FAITE';

/** Lot T4 : apres la fin prevue, on peut encore relancer l'appel pendant 10 minutes. */
export const RELANCE_APRES_FIN_MINUTES = 10;

/** Lot T4 : jusqu'a quand on peut (re)lancer l'appel d'une seance. */
export function limiteRelance(prevuLe: Date, dureeMinutes: number): Date {
  return new Date(prevuLe.getTime() + (dureeMinutes + RELANCE_APRES_FIN_MINUTES) * 60_000);
}

/** Lot T4 : POST /me/teleconsultations/:id/constantes. Facultatif, pour le medecin. */
export interface DeclarerConstantesDto {
  temperature?: number | null;
  poidsKg?: number | null;
}

/** Lot T4 : POST /medecin/teleconsultations/:id/commencer. */
export interface CommencerSeanceView {
  idRendezVous: string;
  idConsultation: string;
  patient: { prenom: string; nom: string; photoUrl: string | null };
  relanceJusquA: HorodatageApi;
}

/** Lot T4 : POST /medecin/teleconsultations/:id/interrompre. */
export interface InterrompreSeanceDto {
  raison: 'VIDEO_REQUISE' | 'COUPURE';
}

/** Lot T4 : POST /hopital/teleconsultations/seances/:id/reprogrammer. */
export interface ReprogrammerSeanceDto {
  prevuLe: HorodatageApi;
}

/** Lot T3 : la salle d'attente s'ouvre avant l'heure et se ferme apres, en minutes. */
export const SALLE_AVANT_MINUTES = 5;
export const SALLE_APRES_MINUTES = 15;

/** Lot T3 : la fenetre de la salle d'attente d'une seance. */
export function fenetreSalle(prevuLe: Date): { ouvre: Date; ferme: Date } {
  return {
    ouvre: new Date(prevuLe.getTime() - SALLE_AVANT_MINUTES * 60_000),
    ferme: new Date(prevuLe.getTime() + SALLE_APRES_MINUTES * 60_000),
  };
}

/** Lot T3 : une seance a venir, dans l'onglet de l'accueil. */
export interface SeanceAccueilView extends SeanceTeleconsultationView {
  patient: { id: string; prenom: string; nom: string };
}

/** Reglages de la teleconsultation (Parametres du super-admin). */
export interface ParametresTeleconsultationView {
  ouverte: boolean;
  numeroUrgence: string;
}

/** POST /medecin/demandes/:id/accepter — accepter, c'est fixer l'heure. */
export interface AccepterDemandeRendezVousDto {
  prevuLe: HorodatageApi;
}

export interface DemandeRendezVousView {
  id: string;
  motif: string;
  statut: StatutDemandeRendezVous;
  creeLe: HorodatageApi;
  traiteeLe?: HorodatageApi | null;
  motifRefus?: string | null;
  patient: {
    id: string;
    prenom: string;
    nom: string;
    dateNaissance: HorodatageApi;
    sexe: string;
    telephone: string;
  };
  structure: { id: string; nom: string; prefecture: string };
  /**
   * `bureau` : ou le patient devra se rendre le jour du rendez-vous. Souvent
   * `null` — tous les hopitaux ne numerotent pas leurs bureaux, et l agent
   * d accueil accompagne a pied.
   */
  /** `role` : un « Dr » pour le medecin seul, pas pour la sage-femme. */
  medecin?: { id: string; prenom: string; nom: string; role?: Role; bureau?: string | null } | null;
  /** Rempli a l'acceptation : la demande est devenue une visite. */
  idEpisode?: string | null;
  numeroEpisode?: string | null;
  /** Lot T1 : au cabinet ou en ligne. */
  mode?: ModeConsultation;
  /** Lot T1 : pour une demande en ligne, les reponses et le conseil. */
  preparation?: PreparationTeleconsultationView | null;
  /** Lot T7 : la consultation choisie par le patient, au prix qu'il a vu. */
  consultationEnLigne?: { libelle: string; prixGnf: number } | null;
  /** Lot T2 : la seance fixee d'une demande en ligne acceptee. */
  /**
   * Lot T2 : la seance fixee. Les declarations du patient (lot T4) n'y sont
   * que dans les reponses faites au patient lui-meme.
   */
  seance?: (SeanceTeleconsultationView & Partial<DeclarationsPatientSeance>) | null;
}

/** Le cycle d'un rendez-vous, de la prise au depart du patient. */
export type StatutRendezVous =
  | 'PLANIFIE'
  | 'PRESENT'
  | 'EN_CONSULTATION'
  | 'TERMINE'
  | 'ABSENT'
  | 'ANNULE'
  /** Lot T4 : seance en ligne qui n'a pas pu se faire ; l'accueil la reprogramme sans nouvelle facture. */
  | 'INTERROMPU';

/** POST /medecin/orientations/:idEpisode/rendez-vous — le medecin pose le creneau. */
export interface FixerRendezVousDto {
  prevuLe: HorodatageApi;
  motif?: string;
}

/** GET /medecin/rendez-vous — l'agenda, par ordre chronologique. */
export interface RendezVousMedecinView {
  id: string;
  prevuLe: HorodatageApi;
  statut: StatutRendezVous;
  motif?: string | null;
  /** Moment ou l'assistante a pointe l'arrivee ; absent tant qu'il n'est pas la. */
  arriveeLe?: HorodatageApi | null;
  patient: {
    id: string;
    prenom: string;
    nom: string;
    dateNaissance: HorodatageApi;
    sexe: string;
    telephone: string;
  };
  idEpisode?: string | null;
  numeroEpisode?: string | null;
  /** Lot 3 : la visite est-elle payee ? Jamais de montant ; nul sans facture. */
  paiement?: 'PAYE' | 'A_PAYER' | null;
  /** Lot T3 : au cabinet ou en ligne ; en ligne, le patient est-il dans la salle ? */
  mode?: ModeConsultation;
  dansLaSalle?: boolean;
  /** Lot T4 : la fiche ouverte pour cette seance en ligne, s'il y en a une. */
  idConsultation?: string | null;
}

/** GET /hopital/presences — les patients attendus aujourd'hui, vus de l'accueil. */
export interface PresenceDuJourView {
  idRendezVous: string;
  prevuLe: HorodatageApi;
  statut: StatutRendezVous;
  arriveeLe?: HorodatageApi | null;
  patient: { id: string; prenom: string; nom: string; telephone: string };
  /**
   * `bureau` est ce que l agent lit au patient apres l avoir pointe. Souvent
   * `null` : beaucoup d hopitaux ne numerotent pas leurs bureaux, et l agent
   * accompagne a pied. Dans ce cas l ecran n affiche rien.
   */
  /** `role` : un « Dr » pour le medecin seul, pas pour la sage-femme. */
  medecin?: { id: string; prenom: string; nom: string; role?: Role; bureau?: string | null } | null;
  idEpisode?: string | null;
  /** Lot T3 : une seance en ligne se confirme depuis l'onglet Teleconsultations, pas ici. */
  mode?: ModeConsultation;
}

/** GET /medecin/resultats — la file des resultats qu'un medecin doit liberer. */
export interface ResultatALibererView {
  idDemande: string;
  numero: string;
  /** Validation par le laboratoire : c'est de ce moment que date l'attente du patient. */
  valideeLe: HorodatageApi;
  idEpisode: string;
  nbExamens: number;
  contientCritique: boolean;
  contientAnormal: boolean;
  patient: { id: string; prenom: string; nom: string };
  laboratoire: { id: string; nom: string };
}

/** GET /hopital/patients/recherche — identite minimale pour l'identito-vigilance (EF-03-01). */
export interface PatientRechercheView {
  id: string;
  prenom: string;
  nom: string;
  sexe: string;
  dateNaissance: HorodatageApi;
  prefecture: string;
  /** Masque sauf les 3 derniers chiffres. */
  telephoneMasque: string;
  /** Un episode ouvert existe deja dans la structure de l'agent. */
  episodeOuvert: { id: string; numero: string } | null;
}

export interface PersonneRefView {
  id: string;
  prenom: string;
  nom: string;
  role: Role;
}

export interface StructureRefView {
  id: string;
  nom: string;
  type: TypeStructure;
  prefecture: string;
}

/** Referentiel des examens (codes LOINC). */
export interface ExamenView {
  id: string;
  codeLoinc: string;
  libelle: string;
  categorie: string;
  specimen: string;
  unite: string | null;
  aJeun: boolean;
  consignes: string | null;
  prixGnf: number | null;
  /** Valeurs de reference et seuils critiques (EF-04-04, EF-04-07). */
  refMin: number | null;
  refMax: number | null;
  refTexte: string | null;
  critiqueMin: number | null;
  critiqueMax: number | null;
}

/** Resultat d'une ligne (EF-04-04). Absent tant que rien n'est saisi. */
export interface ResultatAnalyseView {
  id: string;
  valeur: string;
  valeurNumerique: number | null;
  unite: string | null;
  refMin: number | null;
  refMax: number | null;
  refTexte: string | null;
  interpretation: InterpretationResultat;
  commentaire: string | null;
  saisiLe: HorodatageApi;
  saisiPar: PersonneRefView;
  codeEchantillon: string | null;
}

export interface LigneDemandeAnalyseView {
  id: string;
  examen: ExamenView;
  commentaire: string | null;
  resultat: ResultatAnalyseView | null;
}

/** Echantillon code (EF-04-03). */
export interface EchantillonView {
  id: string;
  code: string;
  specimen: string;
  preleveLe: HorodatageApi;
  commentaire: string | null;
  preleveur: PersonneRefView;
}

export interface DemandeAnalyseView {
  id: string;
  numero: string;
  urgence: Urgence;
  statut: StatutDemandeAnalyse;
  indicationClinique: string | null;
  consignesPatient: string | null;
  creeLe: HorodatageApi;
  transmiseLe: HorodatageApi | null;
  annuleeLe: HorodatageApi | null;
  motifAnnulation: string | null;
  idEpisode: string;
  numeroEpisode: string;
  patient: { id: string; prenom: string; nom: string };
  prescripteur: PersonneRefView;
  laboratoire: StructureRefView;
  lignes: LigneDemandeAnalyseView[];
  /** Cycle laboratoire (EF-04). */
  lieuPrelevement: LieuPrelevement | null;
  creneauPrelevement: HorodatageApi | null;
  recueLe: HorodatageApi | null;
  preleveeLe: HorodatageApi | null;
  valideeLe: HorodatageApi | null;
  valideur: PersonneRefView | null;
  commentaireLaboratoire: string | null;
  /**
   * Traduction en langage clair, ecrite par le medecin quand il a libere les
   * resultats (addendum du 2026-09-28). C'est elle qui donne son sens au
   * chiffre : sans elle, le patient lit « Hemoglobine 6 g/dL » sans savoir
   * s'il doit s'inquieter.
   */
  commentaireMedecin: string | null;
  /** Renseigne des qu'un medecin a libere : le patient peut voir ses resultats. */
  libereePar?: { id: string; prenom: string; nom: string } | null;
  /** Null tant que les resultats ne sont pas diffuses au patient (EF-04-09). */
  diffuseePatientLe: HorodatageApi | null;
  echantillons: EchantillonView[];
  /** Au moins un resultat critique non accuse par le prescripteur. */
  alerteCritiqueEnAttente: boolean;
  /**
   * Les laboratoires par lesquels la demande est passee, du plus ancien au
   * plus recent (2026-11-28). Le patient voit le chemin, sans le motif ni
   * l'auteur.
   */
  redirections?: RedirectionDemandeView[];
  /**
   * Lot O1 (2026-12-05) : le laborantin a qui la demande est confiee. Lui seul
   * saisit et valide. Absent pour le patient : pour lui, rien ne change.
   */
  laborantin?: PersonneRefView | null;
  confieeLe?: HorodatageApi | null;
  /** Le chemin de la demande entre laborantins, du plus ancien au plus recent. */
  attributions?: AttributionDemandeView[];
  /**
   * A1 (suite, 2026-12-25) : la demande vient d'une ordonnance papier saisie
   * au laboratoire. `prescripteur` porte alors le nom du medecin externe
   * (identifiant vide). Null pour une demande de la plateforme.
   */
  ordonnancePapier?: OrdonnancePapierView | null;
}

/** A1 (suite, 2026-12-25) : l'ordonnance papier d'un patient, saisie au laboratoire. */
export interface OrdonnancePapierView {
  medecin: string;
  lieuExercice: string | null;
  dateOrdonnance: HorodatageApi;
  /** Une photo est jointe ; seul le personnel du laboratoire l'ouvre. */
  aPhoto: boolean;
  saisiePar: PersonneRefView | null;
  /** Pour appeler le patient si une valeur est critique. Jamais dans la vue du patient. */
  telephonePatient: string | null;
}

/** POST /laboratoire/ordonnances-papier. */
export interface CreerOrdonnancePapierDto {
  idPatient: string;
  medecin: string;
  lieuExercice?: string;
  /** AAAA-MM-JJ. */
  dateOrdonnance: string;
  /** Les examens coches, parmi ceux que le laboratoire realise. */
  examens: string[];
  urgence?: Urgence;
  consignesPatient?: string;
}

/** POST /laboratoire/patients : le dossier d'un patient cree au comptoir du laboratoire. */
export interface CreerPatientComptoirDto {
  telephone: string;
  prenom: string;
  nom: string;
  dateNaissance: string;
  sexe: string;
  prefecture: string;
  sousPrefecture?: string;
  email?: string;
}

/** Le patient cree au comptoir, et ses acces. */
export interface PatientCreeComptoirView {
  patient: { id: string; prenom: string; nom: string };
  /** A remettre au patient si le courriel n'est pas parti. */
  motDePasseTemporaire: string;
  /** Vrai seulement si le courriel des acces est vraiment parti. */
  emailEnvoye: boolean;
}

/** Lot O1 : une demande confiee, prise, ou passee a un autre laborantin. */
export interface AttributionDemandeView {
  le: HorodatageApi;
  laborantin: PersonneRefView;
  precedent: PersonneRefView | null;
  par: PersonneRefView;
  motif: string | null;
}

/** Lot O1 : un laborantin de la structure, a qui confier une demande. */
export interface LaborantinView {
  id: string;
  prenom: string;
  nom: string;
  photoUrl: string | null;
  /** Les demandes qu'il a en cours : on voit qui est deja charge. */
  enCours: number;
}

/**
 * POST /laboratoire/demandes/:id/confier. Le motif est obligatoire quand la
 * demande quitte un laborantin pour un autre.
 */
export interface ConfierDemandeDto {
  idLaborantin: string;
  motif?: string;
}

/** Lot O1 : filtrer la file par laborantin. */
export type FiltreConfiee = 'MOI' | 'PERSONNE';

/** Un renvoi de la demande d'un laboratoire a un autre. */
export interface RedirectionDemandeView {
  le: HorodatageApi;
  depuis: { id: string; nom: string };
  vers: { id: string; nom: string };
  motif: string | null;
  par: PersonneRefView | null;
}

/** POST /laboratoire/demandes/:id/redirection. */
export interface RedirigerDemandeDto {
  idLaboratoire: string;
  motif: string;
}

export interface RendezVousEpisodeView {
  id: string;
  statut: string;
  motif: string | null;
  prevuLe: HorodatageApi;
  medecin: PersonneRefView | null;
}

export interface EpisodeSoinsView {
  id: string;
  numero: string;
  motif: string;
  service: string | null;
  statut: StatutEpisode;
  notes: string | null;
  ouvertLe: HorodatageApi;
  closLe: HorodatageApi | null;
  patient: { id: string; prenom: string; nom: string; sexe: string; dateNaissance: HorodatageApi; telephone: string };
  structure: StructureRefView;
  ouvertPar: PersonneRefView;
  responsable: PersonneRefView | null;
  demandesAnalyse: DemandeAnalyseView[];
  rendezVous: RendezVousEpisodeView[];
  nbConsultations: number;
  /** Lot O2 : le chemin du medecin responsable, du plus ancien au plus recent. */
  orientations?: OrientationEpisodeView[];
  /** Lot O2 : ce que la personne connectee peut faire de l'orientation. */
  droitsOrientation?: DroitsOrientationView;
}

/** Lot O2 (2026-12-05) : ce qui est arrive au medecin responsable d'une visite. */
export type TypeOrientation = 'ORIENTEE' | 'CHANGEE' | 'ANNULEE' | 'PRISE' | 'PASSEE';

export interface OrientationEpisodeView {
  id: string;
  type: TypeOrientation;
  le: HorodatageApi;
  /** Le medecin desormais responsable ; vide quand l'orientation est annulee. */
  medecin: PersonneRefView | null;
  precedent: PersonneRefView | null;
  par: PersonneRefView;
  motif: string | null;
  service: string | null;
}

/**
 * Lot O2 : un patient oriente est verrouille. Changer de medecin ou annuler
 * revient a qui a oriente, au responsable de la structure, et au medecin
 * lui-meme ; une fois la consultation commencee, a ce medecin seul.
 */
export interface DroitsOrientationView {
  /** Orienter librement : personne n'attend le patient, ou son medecin a termine. */
  orienter: boolean;
  changer: boolean;
  annuler: boolean;
  consultationCommencee: boolean;
}

/** POST /hopital/episodes/:id/orientation/changer */
export interface ChangerMedecinDto {
  idMedecin: string;
  motif: string;
  service?: string;
}

/** POST /hopital/episodes/:id/orientation/annuler */
export interface AnnulerOrientationDto {
  motif: string;
}

/** Ligne de liste (sans les sous-collections). */
export type EpisodeSoinsResumeView = Omit<EpisodeSoinsView, 'demandesAnalyse' | 'rendezVous' | 'orientations' | 'droitsOrientation'> & {
  nbDemandesAnalyse: number;
};

/** GET /hopital/tableau-de-bord (EF-03-07). */
export interface TableauDeBordHopitalView {
  episodesOuverts: number;
  episodesDuJour: number;
  demandesEnAttente: number;      // TRANSMISE ou RECUE
  demandesUrgentes: number;       // URGENT / URGENCE_VITALE non validees
  orientationsAVenir: number;     // rendez-vous medecin planifies
  parStatut: { statut: StatutEpisode; nombre: number }[];
  derniersEpisodes: EpisodeSoinsResumeView[];
}

/**
 * Paiement avant consultation (2026-12-26) : pourquoi un patient voit le
 * medecin avant d'avoir paye son ticket. La facture reste due.
 */
export type MotifDispensePaiement = 'URGENCE' | 'ENFANT' | 'PERSONNE_AGEE' | 'AUTRE';
export const MOTIFS_DISPENSE_PAIEMENT: readonly MotifDispensePaiement[] = ['URGENCE', 'ENFANT', 'PERSONNE_AGEE', 'AUTRE'];

export interface DispensePaiementDto {
  motif: MotifDispensePaiement;
  /** Exige pour AUTRE : ce qui justifie la dispense. */
  detail?: string;
}

/** Ouvrir la consultation d'une visite. */
export interface OuvrirConsultationEpisodeDto {
  motifPrincipal?: string;
  /** Le ticket n'est pas paye : le medecin consulte quand meme, et dit pourquoi. */
  dispensePaiement?: DispensePaiementDto;
}

export interface CreateEpisodeDto {
  idPatient: string;
  motif: string;
  /** Lot 2 de l argent des cliniques : l acte de consultation, facture des l admission. */
  idActeConsultation?: string;
  /** 2026-12-26 : l'accueil laisse passer le patient avant qu'il ait paye. */
  dispensePaiement?: DispensePaiementDto;
  service?: string;
  idResponsable?: string;
  notes?: string;
}

export interface UpdateEpisodeDto {
  motif?: string;
  service?: string;
  idResponsable?: string | null;
  notes?: string | null;
  statut?: Extract<StatutEpisode, 'OUVERT' | 'EN_COURS'>;
}

/** POST /hopital/episodes/:id/orientation (EF-03-05). */
export interface OrientationDto {
  service?: string;
  idMedecin?: string;
  /** ISO 8601 ; si absent, l'orientation n'ouvre pas de rendez-vous. */
  prevuLe?: string;
  motif?: string;
}

export interface CreateDemandeAnalyseDto {
  idLaboratoire: string;
  urgence?: Urgence;
  indicationClinique?: string;
  consignesPatient?: string;
  examens: { idExamen: string; commentaire?: string }[];
}

/**
 * Une prescription repartie entre plusieurs laboratoires de la plateforme
 * (2026-11-23) : le laboratoire de l'hopital fait ce qu'il sait faire, un
 * autre fait le reste. Une demande par laboratoire, creees ensemble, dans le
 * meme episode. Chaque examen ne part qu'une fois.
 */
export interface CreateDemandesRepartiesDto {
  urgence?: Urgence;
  indicationClinique?: string;
  consignesPatient?: string;
  envois: { idLaboratoire: string; examens: { idExamen: string; commentaire?: string }[] }[];
}

/** GET /patients/me/episodes — vue patient de son parcours hospitalier. */
export interface EpisodePatientView {
  id: string;
  numero: string;
  motif: string;
  service: string | null;
  statut: StatutEpisode;
  ouvertLe: HorodatageApi;
  closLe: HorodatageApi | null;
  structure: StructureRefView;
  responsable: PersonneRefView | null;
  demandesAnalyse: DemandeAnalyseView[];
  rendezVous: RendezVousEpisodeView[];
  /**
   * Le fil de la visite (P5, EF-06-01) : chaque etape datee, du rendez-vous
   * demande a la livraison, dans l'ordre du temps. Aucune valeur medicale.
   */
  fil: EtapeFilView[];
}

/** Les etapes que le fil d'une visite sait dire. */
export type TypeEtapeFil =
  | 'DEMANDE_RDV' | 'VISITE_OUVERTE' | 'RENDEZ_VOUS' | 'ARRIVEE'
  | 'ANALYSE_PRESCRITE' | 'PRELEVEMENT' | 'RESULTATS' | 'ANALYSE_ANNULEE'
  | 'CONSULTATION' | 'ORDONNANCE'
  | 'COMMANDE' | 'PHARMACIE_TROUVEE' | 'SANS_PHARMACIE' | 'PAIEMENT' | 'PRETE'
  | 'REMISE_LIVREUR' | 'LIVREE' | 'RETIREE' | 'COMMANDE_ANNULEE'
  | 'VISITE_CLOSE' | 'VISITE_ANNULEE';

/** Une etape du fil. */
export interface EtapeFilView {
  type: TypeEtapeFil;
  le: HorodatageApi;
  /** Un nom de structure, un numero, ou le mode de remise : jamais une valeur medicale. */
  detail: string | null;
  /** Une etape prevue (un rendez-vous a venir) : le fil la montre sans la compter faite. */
  aVenir?: boolean;
}

// ═══════════════════════════════════════════════════════════════════
// P2 — Laboratoire (EF-04)
// Routes /laboratoire/* (TECHNICIEN_LABO, ADMIN_STRUCTURE),
// /resultats/* (prescripteurs) et /patients/me/resultats/*.
// ═══════════════════════════════════════════════════════════════════

/** GET /laboratoire/tableau-de-bord. */
export interface TableauDeBordLaboView {
  aRecevoir: number;              // TRANSMISE
  aPrelever: number;              // RECUE
  enAnalyse: number;              // PRELEVEE + EN_ANALYSE
  aValider: number;               // EN_ANALYSE avec toutes les lignes renseignees
  urgentes: number;               // URGENT / URGENCE_VITALE non validees
  critiquesNonAccusees: number;
  valideesDuJour: number;
  /** Lot O1 : les demandes en cours que personne n'a encore. */
  aConfier?: number;
  /** Lot O1 : celles du laborantin connecte. */
  miennes?: number;
  prochainsPrelevements: DemandeAnalyseView[];
  fileUrgente: DemandeAnalyseView[];
}

/** POST /laboratoire/demandes/:id/prelevement/planifier (EF-04-02). */
export interface PlanifierPrelevementDto {
  lieu: LieuPrelevement;
  /** ISO 8601. */
  creneau?: string;
}

/** POST /laboratoire/demandes/:id/prelevement (EF-04-03). */
export interface EnregistrerPrelevementDto {
  /** Si absent : un echantillon par type de specimen de la demande. */
  echantillons?: { specimen: string; commentaire?: string }[];
  lieu?: LieuPrelevement;
}

/** Une valeur saisie ou importee (EF-04-04, EF-04-06). */
export interface SaisieResultatDto {
  /** Cible : la ligne, ou le code LOINC (import depuis un automate). */
  idLigne?: string;
  codeLoinc?: string;
  valeur: string;
  unite?: string;
  commentaire?: string;
  idEchantillon?: string;
  /** Force la lecture, sinon elle est calculee d'apres les references. */
  interpretation?: InterpretationResultat;
}

/** PUT /laboratoire/demandes/:id/resultats. */
export interface SaisirResultatsDto {
  resultats: SaisieResultatDto[];
}

/** POST /laboratoire/demandes/:id/valider (EF-04-05). */
export interface ValiderResultatsDto {
  commentaire?: string;
}

/** Alerte de resultat critique (EF-04-07/08). */
export interface AlerteCritiqueView {
  id: string;
  creeLe: HorodatageApi;
  accuseeLe: HorodatageApi | null;
  escaladeeLe: HorodatageApi | null;
  demande: { id: string; numero: string; idEpisode: string; patient: { id: string; prenom: string; nom: string }; laboratoire: StructureRefView };
  resultat: { libelle: string; codeLoinc: string; valeur: string; unite: string | null; refMin: number | null; refMax: number | null };
  destinataire: PersonneRefView;
}

/** Courbe d'evolution d'une valeur (EF-04-10). */
export interface EvolutionResultatView {
  codeLoinc: string;
  libelle: string;
  unite: string | null;
  refMin: number | null;
  refMax: number | null;
  points: { date: HorodatageApi; valeur: number; interpretation: InterpretationResultat; numeroDemande: string }[];
}

/** Examens pour lesquels le patient a au moins un resultat numerique diffuse. */
export interface ExamenSuiviView {
  codeLoinc: string;
  libelle: string;
  unite: string | null;
  nbPoints: number;
}


// ═══════════════════════════════════════════════════════════════════
// P6 — Vente au comptoir et tableau de bord d'officine
// Routes /pharmacien/ventes et /pharmacien/tableau-de-bord (PHARMACIEN).
// Addendum du 2026-09-28, points 1.1 et 1.2.
// ═══════════════════════════════════════════════════════════════════

/**
 * Une vente au comptoir est payee sur place : il n'y a pas d'etat « en
 * attente ». `ANNULEE` ne sert pas a un retour client — EF-07-11 l'interdit —
 * mais a corriger une erreur de saisie, et elle remet les lots consommes.
 */
/**
 * `EN_ATTENTE` : la vente existe, les lots sont reserves, le paiement mobile
 * n'a pas encore abouti. Les medicaments ne se remettent pas avant.
 *
 * Tout ce qui compte de l'argent filtre sur `PAYEE` et ignore donc une vente
 * en attente : consommation de l'assureur, chiffre d'affaires du jour.
 */
export type StatutVente = 'EN_ATTENTE' | 'PAYEE' | 'ANNULEE';

export interface LigneVenteView {
  id: string;
  quantite: number;
  /** Prix figes a la vente : tarif de reference plus la marge de l'officine. */
  prixUnitaireGnf: number;
  montantGnf: number;
  medicament: ProduitResumeView;
  /** Couverture figee a la vente (addendum, point 5.4). */
  couvert: boolean;
  tauxAppliquePourcent: number;
  montantAssureGnf: number;
  motifExclusion?: string | null;
}

/** Un remboursement enregistre au comptoir (EF-08-07). */
export interface RemboursementVenteView {
  id: string;
  montantGnf: number;
  modePaiement: ModePaiement;
  referenceTransaction: string | null;
  motif: string;
  creeLe: HorodatageApi;
  auteur: { id: string; prenom: string; nom: string };
  /** Le titulaire qui a donne son accord, quand ce n'est pas lui qui rembourse. */
  autorisePar: { id: string; prenom: string; nom: string } | null;
}

/** POST /pharmacien/ventes/:id/rembourser */
export interface RembourserVenteDto {
  /** Total ou partiel ; jamais plus que ce qui reste a rembourser. */
  montantGnf: number;
  /** Comment l'argent a ete rendu. */
  modePaiement: ModePaiement;
  referenceTransaction?: string;
  motif: string;
  /** Exige quand ce n'est pas le titulaire qui rembourse. */
  autorisationTitulaire?: { telephone: string; motDePasse: string };
}

/**
 * A1 (2026-12-13) : une vente mobile non payee dans ce delai est annulee par
 * la plateforme, et ses boites reviennent en stock. L'API l'applique, la
 * caisse le dit au pharmacien.
 */
export const DELAI_VENTE_EN_ATTENTE_MINUTES = 30;

export interface VenteComptoirView {
  id: string;
  numero: string;
  statut: StatutVente;
  /** Deja rendu au client ; le reste remboursable est montantPatientGnf moins ceci. */
  montantRembourseGnf?: number;
  remboursements?: RemboursementVenteView[];
  montantBrutGnf: number;
  /** Champ historique conservé en lecture ; les nouvelles ventes ont toujours une valeur nulle. */
  remiseGnf: number;
  montantNetGnf: number;
  /** Tiers payant : 0 sans contrat, l'assure payant alors tout. */
  montantAssureGnf: number;
  montantPatientGnf: number;
  assureur?: AssureurResumeView | null;
  modePaiement: ModePaiement;
  numeroOperateur?: string | null;
  creeLe: HorodatageApi;
  annuleeLe?: HorodatageApi | null;
  motifAnnulation?: string | null;
  /** Personne ayant exécuté l'annulation et titulaire qui l'a autorisée, le cas échéant. */
  annulation?: {
    par: { id: string; prenom: string; nom: string } | null;
    autoriseePar: { id: string; prenom: string; nom: string } | null;
  } | null;
  vendeur: { id: string; prenom: string; nom: string };
  /** Absent pour un client de passage, qui n'a pas de dossier. */
  patient?: { id: string; prenom: string; nom: string } | null;
  /** Renseigne quand la vente sert une ordonnance. */
  numeroOrdonnance?: string | null;

  /**
   * Le lien de paiement de la passerelle, affiche en QR au comptoir.
   *
   * Le client le scanne avec son propre telephone : la caisse n'a pas a
   * manipuler son compte, et il tape son code chez lui.
   */
  urlPaiement?: string | null;

  /** Le dernier etat connu cote passerelle (`new`, `pending`, `success`...). */
  statutOperateur?: string | null;

  /**
   * **La preuve.** La reference rendue par l'operateur une fois le paiement
   * abouti. Sans elle, « paye en Orange Money » n'est qu'une case cochee.
   */
  referenceTransaction?: string | null;
  /** Paye par le QR marchand de la pharmacie : l'argent est alle directement a l'officine. */
  encaisseParQrMarchand?: boolean;
  /**
   * La session de caisse de cette vente. **Toujours presente** : la colonne
   * est `NOT NULL` depuis la migration du 22/10/2026, et le service refuse
   * une vente sans session ouverte. Les deux ventes d'essai anterieures aux
   * sessions ont ete supprimees plutot que rattachees a une session inventee.
   */
  idSessionCaisse: string;

  lignes: LigneVenteView[];
}

/** POST /pharmacien/ventes — une ligne du panier. */
export interface LigneVenteDto {
  idMedicament: string;
  quantite: number;
}

export interface CreerVenteDto {
  lignes: LigneVenteDto[];
  modePaiement: ModePaiement;
  /** Numero mobile money, hors paiement en especes. */
  numeroOperateur?: string;
  /**
   * Paye par le QR code marchand Orange ou MTN de la pharmacie, hors de la
   * plateforme. `referenceTransaction` (celle du SMS) est alors obligatoire.
   */
  qrMarchand?: boolean;
  referenceTransaction?: string;
  /** Facultatif : un passant n'a pas de dossier. */
  idPatient?: string;
  /**
   * Obligatoire si le panier contient un produit reglemente, ou d'une
   * categorie que les parametres soumettent a ordonnance.
   */
  idOrdonnance?: string;
  /**
   * Appliquer le tiers payant. Suppose `idPatient` : on ne couvre pas un
   * passant anonyme. Sans contrat utilisable, la vente est refusee plutot que
   * d'encaisser le patient a son insu.
   */
  avecAssurance?: boolean;
  /** Jeton opaque encode dans le QR de la carte d'assurance presentee. */
  jetonCarteAssurance?: string;
  /**
   * La pharmacie confirme avoir compare la photo de la fiche avec la personne
   * presente. Obligatoire quand la carte porte une photo.
   */
  photoComparee?: boolean;
}

export interface AnnulerVenteDto {
  /** Motif obligatoire : une annulation sans raison n'est pas tracable. */
  motif: string;
  /** Revalidation du titulaire requise lorsqu'un opérateur demande l'annulation. */
  autorisationTitulaire?: {
    telephone: string;
    motDePasse: string;
  };
}

/** Une ligne du classement des produits les plus vendus. */
export interface ProduitVenduView {
  medicament: ProduitResumeView;
  quantite: number;
  montantGnf: number;
}

/** Un produit dont le stock est au seuil d'alerte ou en dessous. */
export interface RuptureStockView {
  medicament: ProduitResumeView;
  quantite: number;
  seuilAlerte: number;
  unite: string;
}

/** GET /pharmacien/tableau-de-bord. */
export interface TableauDeBordOfficineView {
  /** Le jour couvert par les chiffres « du jour », au fuseau du serveur. */
  jour: HorodatageApi;
  chiffreDuJourGnf: number;
  nombreVentesDuJour: number;
  panierMoyenGnf: number;
  /** Ce que la caisse a encaisse, par moyen de paiement, sur le jour. */
  encaissementsParMode: { modePaiement: ModePaiement; montantGnf: number; nombre: number }[];
  /** Classement sur les 30 derniers jours, ventes annulees exclues. */
  produitsLesPlusVendus: ProduitVenduView[];
  ruptures: RuptureStockView[];
  /** Nombre de lots qui approchent de leur date, ou l'ont depassee. */
  lotsAPerimer: number;
  /** Equipes jour et nuit (2026-12-05) : la garde en cours et la precedente. */
  gardeEnCours?: ChiffreGardeView;
  gardePrecedente?: ChiffreGardeView;
}

/** Ce qu'une garde a vendu, remboursements deduits (pharmacies, 2026-12-05). */
export interface ChiffreGardeView {
  equipe: EquipeSoins;
  debut: HorodatageApi;
  fin: HorodatageApi;
  chiffreGnf: number;
  nombreVentes: number;
}

export type StatutSessionCaisse = 'OUVERTE' | 'CLOTUREE';

export interface SessionCaisseView {
  /** Rendu aux clients (EF-08-07) : deja deduit des encaissements et du theorique. */
  montantRembourseGnf?: number;
  id: string;
  statut: StatutSessionCaisse;
  montantOuvertureGnf: number;
  /** PH3 : null tant que la caisse d'un caissier est ouverte (comptage a l'aveugle). */
  montantEspecesEncaisseGnf: number | null;
  montantOrangeMoneyGnf: number;
  montantMtnMomoGnf: number;
  /** PH3 : null tant que la caisse d'un caissier est ouverte (comptage a l'aveugle). */
  montantTheoriqueGnf: number | null;
  /** PH3 : le caissier compte sans voir ce que la caisse doit contenir. */
  comptageAveugle?: boolean;
  /** PH3 : especes entrees et sorties hors des ventes, validees. */
  montantEntreesGnf?: number;
  montantSortiesGnf?: number;
  /** PH3 : sorties qui attendent l'accord du titulaire. */
  sortiesEnAttente?: number;
  montantCompteGnf: number | null;
  ecartGnf: number | null;
  motifEcart: string | null;
  nombreVentesPayees: number;
  nombreVentesEnAttente: number;
  nombreVentesAnnulees: number;
  ouverteLe: HorodatageApi;
  clotureeLe: HorodatageApi | null;
  utilisateur: { id: string; prenom: string; nom: string };
  /**
   * Session encore ouverte alors que l'equipe a change (2026-12-05) : a
   * cloturer, pour que chaque equipe rende ses propres comptes. finGarde
   * dit a quelle heure la garde de la session s'est terminee.
   */
  aCloturer?: boolean;
  finGarde?: HorodatageApi | null;
}

export interface RapportCaisseView {
  /** Rendu aux clients (EF-08-07) : deja deduit des encaissements et du theorique. */
  montantRembourseGnf?: number;
  /**
   * Vrai quand le rapport ne compte que les ventes de la personne connectee
   * (elle n'est pas titulaire) : l'ecran doit le dire, sinon le chiffre passe
   * pour celui de toute l'officine.
   */
  seulementMesVentes?: boolean;
  periode: PeriodeFinances;
  dateDebut: HorodatageApi;
  dateFin: HorodatageApi;
  chiffreAffairesGnf: number;
  nombreVentesPayees: number;
  nombreVentesEnAttente: number;
  nombreVentesAnnulees: number;
  encaissementsParMode: { modePaiement: ModePaiement; montantGnf: number; nombre: number }[];
  parUtilisateur: {
    utilisateur: { id: string; prenom: string; nom: string };
    chiffreAffairesGnf: number;
    nombreVentesPayees: number;
  }[];
  /** Le chiffre de l'equipe de jour et de celle de nuit, selon l'heure de chaque vente. */
  parEquipe?: { equipe: EquipeSoins; chiffreAffairesGnf: number; nombreVentesPayees: number }[];
  sessions: SessionCaisseView[];
}

export interface OuvrirSessionCaisseDto {
  montantOuvertureGnf: number;
}

export interface CloturerSessionCaisseDto {
  montantCompteGnf: number;
  motifEcart?: string;
}


// ═══════════════════════════════════════════════════════════════════
// P10 — Assurance et tiers payant (EF-09)
// Routes /assurance/* et /pharmacien/ventes (part assureur).
// Addendum du 2026-09-28, point 5.
// ═══════════════════════════════════════════════════════════════════

export type ModeEchangeAssureur = 'MANUEL' | 'PORTAIL' | 'API';
export type StatutContrat = 'ACTIF' | 'SUSPENDU' | 'RESILIE' | 'EXPIRE';

export interface AssureurResumeView {
  id: string;
  nom: string;
  /** Code court, celui qui figure sur la carte de l'assure. */
  code: string;
}

/**
 * GET/POST /assurance/eligibilite — le controle au comptoir.
 *
 * La reponse est **figee en base** : c'est elle qui justifiera le tiers
 * payant si l'assureur le conteste. Un refus porte toujours son motif, sans
 * quoi le comptoir n'aurait rien a expliquer au patient.
 */
export interface ControleEligibiliteView {
  id: string;
  eligible: boolean;
  /** Toujours renseigne quand `eligible` est faux. */
  motif?: string | null;
  numeroPolice?: string | null;
  tauxBasePourcent?: number | null;
  creeLe: HorodatageApi;
  patient: { id: string; prenom: string; nom: string };
  assureur?: AssureurResumeView | null;
}

/** Le detail de la couverture pour une ligne (addendum, point 5.4). */
export interface CouvertureLigneView {
  libelle: string;
  /** Montant de la ligne avant remise de caisse. */
  montantGnf: number;
  couvert: boolean;
  tauxAppliquePourcent: number;
  montantAssureGnf: number;
  /** Pourquoi la ligne n'est pas prise : exclusion, ou taux nul. */
  motifExclusion?: string | null;
}

/**
 * POST /assurance/simulation — ce que l'assureur prendrait, **avant**
 * paiement. « Un reste a charge sans explication se conteste au comptoir. »
 */
export interface PriseEnChargeView {
  typeCouverture: TypeCouverture;
  /** Contrat individuel, ou contrat collectif de l'adhesion. */
  idContrat: string;
  idAdhesionAssurance?: string | null;
  assureur: AssureurResumeView;
  montantNetGnf: number;
  montantAssureGnf: number;
  montantPatientGnf: number;
  /**
   * Ce qui a rabote la part de l'assureur : franchise, plafond par ligne,
   * plafond annuel. Affiche tel quel, pour que le reste a charge s'explique.
   */
  notes: string[];
  lignes: (CouvertureLigneView & { idMedicament: string })[];
}

/**
 * POST /assurance/compagnies, en multipart : ces champs dans `donnees`, la
 * piece `AGREMENT_ASSURANCE` sous son type.
 *
 * Une compagnie d'assurance creee **en une fois** : sa structure, son dossier,
 * la compagnie et le compte de son responsable. C'est le seul chemin : une
 * compagnie ne nait jamais sans son administrateur (decision du 2026-11-21).
 */
export interface CreerAssuranceDto {
  nom: string;
  prefecture: string;
  commune: string;
  quartier?: string;
  adresse?: string;
  latitude?: number;
  longitude?: number;
  telephone?: string;
  rccm?: string;
  /** La reference de l'agrement de la Banque Centrale. */
  numeroAgrementCreation?: string;
  lieuAutorise?: string;
  /** Le code imprime sur la carte de l'assure. Unique. */
  code: string;
  modeEchange?: ModeEchangeAssureur;
  /** L'email est exige : un assureur se connecte par lui. */
  responsable: { prenom: string; nom: string; telephone: string; email: string };
}

/** La reponse : le mot de passe temporaire n'est rendu qu'ici, une fois. */
export interface CreationAssuranceView {
  structure: StructureAdminView;
  assureur: AssureurView;
  responsable: CompteCreeView;
  motDePasseTemporaire: string;
  /** Vrai seulement si le courriel des identifiants est **parti**. */
  emailEnvoye: boolean;
}

export interface AssureurView extends AssureurResumeView {
  telephone?: string | null;
  email?: string | null;
  estActif: boolean;
  modeEchange: ModeEchangeAssureur;
  nombreContrats: number;
  regles: RegleCouvertureView[];
  /** Renseigne par la liste d'administration pour eviter les comptes agents en double. */
  agentExistant?: boolean;
  /** Vrai quand la convention provient de l'hopital parent de la pharmacie. */
  conventionHeritee?: boolean;
}

/** Catalogue disponible et capacite de gestion des conventions de la structure. */
export interface CatalogueAssureursView {
  assureurs: AssureurView[];
  conventionsModifiables: boolean;
  conventionsHeritees: boolean;
}

export interface RegleCouvertureView {
  id: string;
  categorie: CategorieProduit;
  exclu: boolean;
  /** Null : le taux de base du contrat s'applique. */
  tauxPourcent?: number | null;
  plafondLigneGnf: number;
  dateEffet: HorodatageApi;
}

/**
 * POST /assurance/assureurs/{id}/regles — une regle de couverture.
 *
 * Une categorie exclue n'a pas de taux : porter les deux serait
 * contradictoire, et une contrainte SQL le refuse.
 */
export interface CreerRegleCouvertureDto {
  categorie: CategorieProduit;
  exclu?: boolean;
  tauxPourcent?: number;
  plafondLigneGnf?: number;
  dateEffet?: HorodatageApi;
}

export interface CreerContratDto {
  idAssureur: string;
  idPatient: string;
  numeroPolice: string;
  tauxBasePourcent?: number;
  plafondAnnuelGnf?: number;
  franchiseGnf?: number;
  dateEffet: HorodatageApi;
  dateFin?: HorodatageApi;
  carenceJours?: number;
}

export interface ContratAssuranceView {
  id: string;
  numeroPolice: string;
  periodeGraceJours?: number;
  tauxBasePourcent: number;
  plafondAnnuelGnf: number;
  franchiseGnf: number;
  dateEffet: HorodatageApi;
  dateFin?: HorodatageApi | null;
  carenceJours: number;
  statut: StatutContrat;
  assureur: AssureurResumeView;
  patient: { id: string; prenom: string; nom: string };
  /** Ce que l'assureur a deja pris cette annee sur ce contrat. */
  consommeAnneeGnf: number;
}

export type TypeCouverture = 'INDIVIDUELLE' | 'COLLECTIVE';

/**
 * Le resume d'une garantie, tel qu'il figure sur la carte : « Medicaments
 * 80 % ». **Indicatif** : le montant exact se calcule a la caisse, sur le
 * panier reel, apres franchise et plafonds.
 */
export interface GarantieCategorieView {
  categorie: CategorieProduit;
  exclu: boolean;
  tauxPourcent: number;
}

/**
 * GET /assurance/mes-cartes — une carte d'assurance du patient connecte.
 *
 * Le QR ne porte que `jetonCarte`, un jeton opaque : aucune donnee
 * personnelle ni medicale. Une carte imprimee ne prouve rien a elle seule,
 * c'est la verification serveur au comptoir qui confirme les droits.
 */
export interface CarteAssuranceView {
  jetonCarte: string;
  typeCouverture: TypeCouverture;
  numeroPolice: string;
  numeroAdherent: string;
  /** Regime du contrat collectif ; absent pour une police individuelle. */
  nomRegime?: string | null;
  tauxBasePourcent: number;
  garanties: GarantieCategorieView[];
  dateEffet: HorodatageApi;
  /** La fin effective : la plus proche entre l'adhesion et le contrat. */
  dateFin?: HorodatageApi | null;
  statut: StatutContrat;
  assureur: AssureurResumeView;
  /** L'entreprise qui a souscrit le contrat collectif. */
  souscripteur?: string | null;
  beneficiaire: { prenom: string; nom: string };
  /** Vrai quand la fiche de la compagnie porte une photo du beneficiaire. */
  photoDisponible: boolean;
}

/**
 * POST /assurance/cartes/verifier — le controle au comptoir, sur la carte
 * scannee. La reponse est enregistree (`idControle`) : refus compris.
 */
export interface CarteAssuranceVerifieeView extends CarteAssuranceView {
  idControle: string;
  /**
   * La pharmacie doit comparer la photo avec la personne au comptoir avant
   * d'appliquer le tiers payant : la vente l'exige (`photoComparee`).
   */
  photoAComparer: boolean;
  eligible: boolean;
  /** Toujours renseigne quand `eligible` est faux. */
  motif?: string | null;
  patient: { id: string; prenom: string; nom: string };
}

/** POST /assurance/cartes/verifier */
export interface VerifierCarteAssuranceDto {
  jetonCarte: string;
}

/** POST /assurance/moi/contrats-collectifs — la compagnie se deduit du compte. */
export interface CreerContratCollectifDto {
  entreprise: {
    raisonSociale: string;
    identifiantLegal?: string;
    telephone?: string;
    email?: string;
  };
  numeroContrat: string;
  nomRegime: string;
  tauxBasePourcent: number;
  plafondAnnuelGnf?: number;
  franchiseGnf?: number;
  dateEffet: HorodatageApi;
  dateFin: HorodatageApi;
  carenceJours?: number;
  periodeGraceJours?: number;
}

export interface ContratCollectifView {
  id: string;
  numeroContrat: string;
  nomRegime: string;
  tauxBasePourcent: number;
  /** Par beneficiaire et par annee civile. 0 = pas de plafond. */
  plafondAnnuelGnf: number;
  franchiseGnf: number;
  dateEffet: HorodatageApi;
  dateFin?: HorodatageApi | null;
  carenceJours: number;
  periodeGraceJours: number;
  /** EXPIRE des que la date de fin (grace comprise) est passee. */
  statut: StatutContrat;
  entreprise: { id: string; raisonSociale: string; identifiantLegal?: string | null };
  nombreAdhesionsActives: number;
  /** Les taux propres a ce contrat, qui priment sur ceux de la compagnie. */
  regles: RegleCouvertureView[];
}

/** POST /assurance/moi/contrats-collectifs/{id}/adhesions */
export interface CreerAdhesionAssuranceDto {
  idPatient: string;
  numeroAdherent: string;
  dateEffet?: HorodatageApi;
  /** Absente : l'adhesion suit la fin du contrat collectif. */
  dateFin?: HorodatageApi;
}

export interface AdhesionAssuranceView {
  id: string;
  numeroAdherent: string;
  dateEffet: HorodatageApi;
  dateFin?: HorodatageApi | null;
  statut: StatutContrat;
  motifFin?: string | null;
  finEnregistreeLe?: HorodatageApi | null;
  patient: { id: string; prenom: string; nom: string };
  /** La fiche d'identite tenue par la compagnie, si elle existe. */
  personne?: ResumePersonneAssureeView | null;
}

/**
 * POST /assurance/moi/adhesions/{id}/fin — fin d'une adhesion (depart de
 * l'entreprise, perte d'eligibilite). L'auteur est le compte connecte.
 */
export interface TerminerAdhesionDto {
  motif: string;
  /** Absente : immediatement. Future : l'adhesion couvre jusqu'a cette date. */
  dateEffet?: HorodatageApi;
}

/** POST /assurance/moi/contrats-collectifs/{id}/renouveler — nouvelle echeance. */
export interface RenouvelerContratDto {
  dateFin: HorodatageApi;
}

/** POST /assurance/moi/contrats — police individuelle, saisie par la compagnie. */
export type CreerContratIndividuelDto = Omit<CreerContratDto, 'idAssureur'> & {
  periodeGraceJours?: number;
};

/**
 * POST /assurance/moi/polices/regles — un taux, une exclusion ou un plafond
 * propre a une police : c'est ainsi que deux entreprises ont des taux
 * differents chez la meme compagnie.
 */
export interface CreerReglePoliceDto extends CreerRegleCouvertureDto {
  typeCouverture: TypeCouverture;
  /** Contrat individuel ou contrat collectif, selon `typeCouverture`. */
  idContrat: string;
}

/**
 * L'identite d'une personne assuree, telle que sa piece d'identite la porte.
 * Saisie par la compagnie ; la photo s'ajoute ensuite (envoi de fichier).
 */
export interface PersonneAssureeDto {
  nom: string;
  prenoms: string;
  sexe: 'M' | 'F';
  dateNaissance: HorodatageApi;
  lieuNaissance: string;
  nationalite: string;
  typePiece: TypePieceIdentite;
  numeroPiece: string;
  dateDelivrancePiece?: HorodatageApi;
  dateExpirationPiece?: HorodatageApi;
  /** Sert aussi d'identifiant de connexion au compte patient. */
  telephone: string;
  adresse?: string;
  /** Prefecture de residence, requise par le dossier patient. */
  prefecture: string;
}

/**
 * PATCH /assurance/moi/personnes/{id} — mise a jour de la fiche (piece
 * renouvelee, faute de saisie). Le telephone ne change pas ici : c'est
 * l'identifiant de connexion du patient.
 */
export type ModifierPersonneAssureeDto = Partial<Omit<PersonneAssureeDto, 'telephone' | 'prefecture'>>;

/** Ce que les listes montrent d'une fiche. */
export interface ResumePersonneAssureeView {
  id: string;
  typePiece: TypePieceIdentite;
  numeroPiece: string;
  photoDisponible: boolean;
  /** La piece a depasse sa date d'expiration : le tiers payant la refuse. */
  pieceExpiree: boolean;
}

export interface PersonneAssureeView extends ResumePersonneAssureeView {
  idPatient: string;
  nom: string;
  prenoms: string;
  sexe: 'M' | 'F';
  dateNaissance: HorodatageApi;
  lieuNaissance: string;
  nationalite: string;
  dateDelivrancePiece?: HorodatageApi | null;
  dateExpirationPiece?: HorodatageApi | null;
  telephone: string;
  adresse?: string | null;
  creeLe: HorodatageApi;
}

/** POST /assurance/moi/contrats-collectifs/{id}/travailleurs */
export interface AjouterTravailleurDto {
  personne: PersonneAssureeDto;
  numeroAdherent: string;
  dateEffet?: HorodatageApi;
  dateFin?: HorodatageApi;
}

/** POST /assurance/moi/personnes — une personne et sa police individuelle. */
export interface AssurerPersonneDto {
  personne: PersonneAssureeDto;
  police: Omit<CreerContratIndividuelDto, 'idPatient'>;
}

/**
 * Le resultat d'un enregistrement. Quand le compte patient vient d'etre cree,
 * le mot de passe temporaire n'est rendu **qu'une fois** : il est a remettre
 * a la personne, qui devra le changer a sa premiere connexion.
 */
export interface PersonneEnregistreeView {
  personne: PersonneAssureeView;
  compteCree: boolean;
  motDePasseTemporaire?: string | null;
  adhesion?: AdhesionAssuranceView | null;
  contrat?: ContratAssuranceView | null;
}

/** POST /assurance/moi/contrats-collectifs/{id}/import — la liste du personnel en CSV. */
export interface ImporterTravailleursDto {
  contenu: string;
}

export type StatutLigneImportTravailleur = 'CREE' | 'RATTACHE' | 'REFUSE';

export interface LigneImportTravailleurView {
  /** Le rang dans le fichier de l'operateur, en-tete compris. */
  numero: number;
  statut: StatutLigneImportTravailleur;
  nom?: string | null;
  numeroAdherent?: string | null;
  motif?: string | null;
  /** Rendu une seule fois, pour un compte cree par l'import. */
  motDePasseTemporaire?: string | null;
}

export interface RapportImportTravailleursView {
  lignes: LigneImportTravailleurView[];
  crees: number;
  rattaches: number;
  refuses: number;
}

/**
 * GET /assurance/moi/patients?telephone= — retrouver la personne a rattacher.
 *
 * **Recherche exacte par telephone**, jamais par nom : la compagnie retrouve
 * la personne qu'elle assure, elle ne parcourt pas la population.
 */
export interface PatientAssureurRechercheView {
  id: string;
  prenom: string;
  nom: string;
  telephoneMasque: string;
  anneeNaissance?: number | null;
}


// ═══════════════════════════════════════════════════════════════════
// EF-09 — L'espace de l'assureur (addendum du 2026-09-28, point 5.2)
//
// **Rien de medical ne traverse cette frontiere.** L'assureur voit qui est
// assure chez lui, ce que sa compagnie a pris en charge et dans quelles
// pharmacies — jamais un produit delivre, une ordonnance ni un diagnostic. Un
// assureur qui lirait ce qu'on soigne pourrait refuser un contrat dessus.
//
// C'est pourquoi tout est agrege : des montants et des comptes, pas des
// lignes de vente. Le decompte detaille, s'il devient necessaire, releve de
// l'echange conventionne avec la compagnie (EF-09-02), pas de cet ecran.
// ═══════════════════════════════════════════════════════════════════

/** GET /assurance/moi — l'assureur de l'agent connecte. */
export interface MonAssureurView {
  id: string;
  nom: string;
  code: string;
  estActif: boolean;
  modeEchange: ModeEchangeAssureur;
  regles: RegleCouvertureView[];
  /** Nombre de polices, tous statuts confondus. */
  nombreContrats: number;
  nombreContratsActifs: number;
}

/**
 * GET /assurance/moi/assures — un assure de la compagnie.
 *
 * L'identite et le contrat, rien de plus : l'assureur sait deja qui il
 * assure, il a besoin de retrouver la personne et de suivre son plafond.
 */
export interface AssureView {
  typeCouverture: TypeCouverture;
  /** Police individuelle, ou contrat collectif de l'adhesion. */
  idContrat: string;
  idAdhesion?: string | null;
  numeroAdherent?: string | null;
  souscripteur?: string | null;
  numeroPolice: string;
  statut: StatutContrat;
  tauxBasePourcent: number;
  plafondAnnuelGnf: number;
  franchiseGnf: number;
  dateEffet: HorodatageApi;
  dateFin?: HorodatageApi | null;
  patient: { prenom: string; nom: string };
  /** Ce que la compagnie a pris en charge cette annee sur cette police. */
  consommeAnneeGnf: number;
  /** Nombre de passages en pharmacie ayant donne lieu a prise en charge. */
  nombrePassages: number;
  /** Taux propres a la police individuelle ; vide pour une adhesion. */
  regles: RegleCouvertureView[];
  /** La fiche d'identite tenue par la compagnie, si elle existe. */
  personne?: ResumePersonneAssureeView | null;
}

/**
 * GET /assurance/moi/pharmacies — la situation par officine (point 5.2).
 *
 * « Ce qui a ete delivre, ce qui lui est facture, ce qui est paye, ce qui
 * reste du, et les ecarts. »
 */
export interface SituationPharmacieView {
  idStructure: string;
  nom: string;
  prefecture: string;
  /** Lot 5b (2026-12-04) : une pharmacie, ou un etablissement de soins (ses factures de visite). */
  genre: 'PHARMACIE' | 'SOINS';
  /** Nombre de ventes prises en charge, et leur montant total encaisse. */
  nombreVentes: number;
  montantDelivreGnf: number;
  /** La part de la compagnie : ce qu'elle doit a cette officine. */
  montantFactureGnf: number;
  /** Ce qu'elle a verse, d'apres les reglements saisis. */
  montantPayeGnf: number;
  /**
   * `facture - paye`. Negatif quand la compagnie a verse plus que du : c'est
   * un ecart aussi, et le masquer le rendrait introuvable.
   */
  resteDuGnf: number;
  /** Le dernier versement connu, pour savoir si le suivi est a jour. */
  dernierReglementLe?: HorodatageApi | null;
}

/** POST /assurance/moi/reglements — un versement a une officine. */
export interface CreerReglementDto {
  idStructure: string;
  montantGnf: number;
  periodeDebut: HorodatageApi;
  periodeFin: HorodatageApi;
  reference?: string;
}

export interface ReglementView {
  id: string;
  montantGnf: number;
  periodeDebut: HorodatageApi;
  periodeFin: HorodatageApi;
  reference?: string | null;
  structure: { id: string; nom: string };
  saisiPar: { prenom: string; nom: string };
  creeLe: HorodatageApi;
}

// ═══════════════════════════════════════════════════════════════════
// P11 — Referentiels importables (EF-12-03)
// Routes /referentiels/* (ADMIN_NATIONAL, SUPER_ADMIN).
// ═══════════════════════════════════════════════════════════════════

export type TypeReferentiel = 'examens' | 'interactions' | 'medicaments';

export type StatutLigneImport = 'CREEE' | 'MISE_A_JOUR' | 'REFUSEE';

/** Le verdict d'une ligne. Aucune n'est passee sous silence. */
export interface LigneImportView {
  /** Le numero dans le fichier de l'operateur : la ligne 1 est l'en-tete. */
  ligne: number;
  /** De quoi reconnaitre la ligne : code LOINC, paire de DCI, libelle. */
  cle: string;
  statut: StatutLigneImport;
  /** Toujours renseigne quand la ligne est refusee. */
  motif?: string | null;
}

/**
 * POST /referentiels/{type}/import.
 *
 * « Un import qui echoue en silence sur trois lignes est pire que pas
 * d'import » : chaque ligne a son verdict, et `simulation` permet de tout
 * valider avant d'ecrire quoi que ce soit.
 *
 * Les lignes valides sont appliquees meme si d'autres sont refusees :
 * rejeter deux mille bonnes lignes pour trois mauvaises serait pire.
 */
export interface RapportImportView {
  type: TypeReferentiel;
  simulation: boolean;
  total: number;
  creees: number;
  misesAJour: number;
  refusees: number;
  lignes: LigneImportView[];
}

export interface ImporterReferentielDto {
  /** Le contenu du fichier CSV, tel quel. Le BOM d'Excel est tolere. */
  contenu: string;
  /** Valider sans rien ecrire. */
  simulation?: boolean;
}

/** GET /referentiels/{type}/colonnes — ce qu'un operateur doit preparer. */
export interface ColonnesReferentielView {
  type: TypeReferentiel;
  obligatoires: string[];
  facultatives: string[];
}

// --- Journal d audit : recherche et export (EF-12-05) -----------------------

/**
 * Les criteres d une recherche dans le journal d audit.
 *
 * Sans `du`, la recherche ne remonte pas au-dela de 30 jours : une requete
 * sans critere ne doit pas balayer la table entiere.
 */
export interface FiltreJournalDto {
  /** Borne basse, ISO. Par defaut : il y a 30 jours. */
  du?: string;
  /** Borne haute, ISO. Une date seule vaut la fin de la journee. */
  au?: string;
  /** L auteur de l action. */
  idUtilisateur?: string;
  /** Le patient dont le dossier a ete touche. */
  idPatient?: string;
  /** Le role de l auteur. */
  role?: Role;
  /** Le premier segment de l URL : patients, consultations, laboratoire... */
  ressource?: string;
  /** Ne garder que les refus (code HTTP >= 400) : une tentative, pas un acces. */
  echecsSeulement?: boolean;
  /** Avec `idPatient` : exclure les acces du patient a son propre dossier. */
  parTiers?: boolean;
  page?: number;
  limit?: number;
}

/** Une ligne du journal, telle qu une enquete la lit. */
export interface LigneJournalView {
  id: string;
  creeLe: HorodatageApi;
  /** La trace technique : le motif de route. */
  action: string;
  ressource: string;
  idRessource: string | null;
  /** Cles d i18n, comme pour le journal du patient. */
  libelle: string;
  libelleObjet: string;
  statutHttp: number | null;
  ipAdresse: string | null;
  /**
   * S7c : l en-tete User-Agent tel que recu, et ce qu on en lit. Une
   * description, pas une preuve : l en-tete se falsifie.
   */
  userAgent: string | null;
  navigateur: string | null;
  systeme: string | null;
  idUtilisateur: string;
  acteur: { prenom: string; nom: string; role: string };
  idPatientConcerne: string | null;
  /** Nom du patient, ou null quand l action ne concernait aucun dossier. */
  patientConcerne: string | null;
}

export interface PageJournalView {
  lignes: LigneJournalView[];
  meta: PaginationMeta;
  /**
   * Au-dela de ce nombre, l export est refuse plutot que tronque : un export
   * d audit ampute sans le dire est pire qu un export absent.
   */
  maxExport: number;
}

// --- S7c : les connexions et les alertes, vues par le super admin ----------

export type TypeEvenementConnexionView =
  | 'CONNEXION_REUSSIE'
  | 'ECHEC_AUTHENTIFICATION'
  | 'ECHEC_CODE'
  | 'DECONNEXION';

/** Les criteres d une recherche dans l historique des connexions. */
export interface FiltreConnexionsDto {
  /** Borne basse, ISO. Par defaut : il y a 30 jours. */
  du?: string;
  /** Borne haute, ISO. Une date seule vaut la fin de la journee. */
  au?: string;
  idUtilisateur?: string;
  type?: TypeEvenementConnexionView;
  /** Ne garder que les mots de passe et les codes faux. */
  echecsSeulement?: boolean;
  page?: number;
  limit?: number;
}

/**
 * Une connexion, une deconnexion ou un echec. Quand l identifiant tape ne
 * correspond a aucun compte, `utilisateur` est null : seule son empreinte
 * est gardee en base, et elle n est jamais rendue.
 */
export interface ConnexionPlateformeView {
  id: string;
  type: TypeEvenementConnexionView;
  creeLe: HorodatageApi;
  ipAdresse: string | null;
  userAgent: string | null;
  navigateur: string | null;
  systeme: string | null;
  utilisateur: { id: string; prenom: string; nom: string; role: Role } | null;
}

export interface PageConnexionsView {
  lignes: ConnexionPlateformeView[];
  meta: PaginationMeta;
}

export interface FiltreAlertesDto {
  du?: string;
  au?: string;
  /** CONNEXIONS_ECHOUEES, REFUS_ACCES, SAUVEGARDE, ESSAI... */
  type?: string;
  page?: number;
  limit?: number;
}

/** Une alerte de surveillance (S7a), telle qu elle est partie par email. */
export interface AlerteSurveillanceView {
  id: string;
  type: string;
  /** ALERTE, RAPPEL, RETOUR_NORMALE, INFO ou ESSAI. */
  etat: string;
  mesure: number | null;
  seuil: number | null;
  /** Les lignes du message : des chiffres et des roles, jamais un nom. */
  details: string[];
  nombreDestinataires: number;
  creeLe: HorodatageApi;
}

export interface PageAlertesView {
  lignes: AlerteSurveillanceView[];
  meta: PaginationMeta;
}

// --- Suspension de compte (EF-12-01) ---------------------------------------

/** Ce qui a ferme un compte, quand la fermeture est documentee. */
export interface SuspensionDetail {
  suspenduLe: HorodatageApi;
  motif: string;
  /** Null si l auteur de la decision a depuis ete supprime. */
  parQui: string | null;
}

export interface CompteView {
  id: string;
  prenom: string;
  nom: string;
  email: string | null;
  telephone: string;
  role: Role;
  estActif: boolean;
  structure: string | null;
  derniereConnexion: HorodatageApi | null;
  suspension: SuspensionDetail | null;
  /**
   * Compte ferme sans date ni motif : il vient de l ancienne voie, reservee a
   * l admin de structure. On le dit plutot que de laisser croire a une
   * suspension documentee.
   */
  fermeSansMotif: boolean;
  /** EF-01-08 : role qui releve d un ordre professionnel (medecin, pharmacien...). */
  soumisOrdre: boolean;
  numeroOrdre: string | null;
  /** Null tant que l administration n a pas confronte le numero au registre. */
  ordreVerifieLe: HorodatageApi | null;
  /**
   * Le compte a ete supprime : ferme pour toujours, son e-mail et son
   * telephone liberes. Null pour un compte qui existe encore.
   */
  suppression: SuppressionCompteDetail | null;
  /**
   * S1d : le code d'application d'un compte du back-office est-il en place ?
   * Null pour les autres comptes, qui n'en ont pas.
   */
  codeApplicationActif: boolean | null;
}

// --- Suppression d'un compte ou d'une structure (2026-11-29) ----------------

export interface SuppressionCompteDetail {
  supprimeLe: HorodatageApi;
  motif: string;
  /** Null si l auteur de la decision a depuis ete supprime. */
  parQui: string | null;
}

/** POST /comptes/:id/suppression et POST /admin-structure/structures/:id/suppression. */
export interface SupprimerDto {
  /** Au moins dix caracteres : une suppression qu on ne peut pas expliquer ne peut pas etre contestee. */
  motif: string;
}

export interface SuppressionCompteView {
  id: string;
  nomComplet: string;
  sessionsFermees: number;
  /** Les e-mails d avis partis : au titulaire du compte, et au responsable de sa structure. */
  avisEnvoyes: number;
}

export interface SuppressionStructureView {
  id: string;
  nom: string;
  comptesSupprimes: number;
  sessionsFermees: number;
  avisEnvoyes: number;
}

/** Correction du nom d un compte professionnel par l administration. */
export interface CorrigerNomCompteDto {
  prenom?: string;
  nom?: string;
  motif: string;
}

/** Le resultat d une suspension ou d une reactivation. */
export interface SuspensionView {
  id: string;
  nomComplet: string;
  estActif: boolean;
  motif: string | null;
  /** Ce qui a reellement ete coupe : la mesure est dite « immediate ». */
  sessionsFermees: number;
  socketsFermes: number;
}

export interface SuspendreCompteDto {
  motif: string;
}

// --- Detection d anomalies d acces (EF-12-06) ------------------------------

export type TypeAnomalie = 'REFUS_REPETES' | 'VOLUME_DOSSIERS' | 'ADRESSES_MULTIPLES';

/**
 * Les seuils de detection.
 *
 * **Ce sont des points de depart, pas des verites.** Ils n ont pas ete
 * calibres sur du trafic reel, et devront probablement varier selon le role :
 * un comptoir de pharmacie et un medecin n ont pas le meme volume normal.
 */
export interface SeuilsAnomalies {
  /** Refus d acces (401 ou 403) par le meme compte sur la fenetre. */
  refusRepetes: number;
  /** Dossiers distincts touches par le meme compte sur la fenetre. */
  dossiersDistincts: number;
  /** Adresses IP distinctes pour le meme compte sur la fenetre. */
  adressesDistinctes: number;
  fenetreHeures: number;
}

/**
 * Un signal a examiner — **pas un verdict**.
 *
 * Un soignant de garde consulte beaucoup de dossiers la nuit sans rien faire
 * de mal. Ce que porte cette vue sert a aller voir le detail dans le journal,
 * pas a decider seul.
 */
export interface AnomalieView {
  type: TypeAnomalie;
  /** `ALERTE` au-dela du triple du seuil ; `ADRESSES_MULTIPLES` reste toujours un signal. */
  gravite: 'SIGNAL' | 'ALERTE';
  idUtilisateur: string;
  acteur: string;
  role: Role | null;
  /** Faux si le compte est deja ferme : inutile de proposer de le suspendre. */
  acteurActif: boolean;
  /** Ce qui a ete mesure, et ce qui etait attendu. */
  mesure: number;
  seuil: number;
  depuis: HorodatageApi;
}

// --- Demandes d exercice de droits (EF-12-09) ------------------------------

export type TypeDemandeRgpd =
  | 'ACCES'
  | 'RECTIFICATION'
  | 'EFFACEMENT'
  | 'PORTABILITE'
  | 'OPPOSITION'
  | 'LIMITATION';

export type StatutDemandeRgpd = 'RECUE' | 'EN_COURS' | 'SATISFAITE' | 'REFUSEE';

/**
 * Une demande et ce qu elle est devenue.
 *
 * **L effacement d un dossier de soins n est pas une suppression.** Des
 * obligations de conservation s y opposent, et le journal d audit doit
 * survivre. Une demande d effacement se traite par une anonymisation de l
 * identite, ou se refuse avec son motif — jamais en silence.
 */
export interface DemandeRgpdView {
  id: string;
  type: TypeDemandeRgpd;
  statut: StatutDemandeRgpd;
  /** Ce que le patient demande, dans ses mots. */
  precision: string | null;
  creeLe: HorodatageApi;
  dateLimite: HorodatageApi;
  /** Null quand la demande est close : son delai ne court plus. */
  joursRestants: number | null;
  enRetard: boolean;
  /** La reponse ecrite. Toujours presente des que la demande est close. */
  reponse: string | null;
  traiteLe: HorodatageApi | null;
  /** Null si l agent qui a traite a depuis quitte la plateforme. */
  traitePar: string | null;
  demandeur: string;
}

export interface FileDemandesView {
  demandes: DemandeRgpdView[];
  ouvertes: number;
  enRetard: number;
  /** Le delai de reponse applique, en jours. */
  delaiJours: number;
}

export interface DeposerDemandeRgpdDto {
  type: TypeDemandeRgpd;
  /** Obligatoire pour une rectification : sans cela on ne sait pas quoi corriger. */
  precision?: string;
}

export interface RepondreDemandeRgpdDto {
  satisfaite: boolean;
  reponse: string;
}

// --- Identito-vigilance (EF-01-04/10) --------------------------------------

export type NiveauIdentite = 'PROVISOIRE' | 'VERIFIEE';

export type TypePieceIdentite =
  | 'CARTE_NATIONALE'
  | 'PASSEPORT'
  | 'ACTE_NAISSANCE'
  | 'CARTE_CONSULAIRE'
  | 'PERMIS_CONDUIRE'
  | 'AUTRE';

/**
 * L identite d un patient, telle qu un agent d accueil la voit.
 *
 * **Le niveau ne conditionne pas les soins.** Un patient provisoire est
 * consulte, suivi et prescrit normalement. Il ne verrouille que ce qui engage
 * un tiers : le tiers payant, et plus tard les produits reglementes.
 */
export interface IdentitePatientView {
  id: string;
  nomComplet: string;
  /** Separes pour la correction (R15) ; `nomComplet` reste pour l affichage. */
  prenom: string;
  nom: string;
  telephone: string;
  dateNaissance: HorodatageApi;
  sexe: string;
  prefecture: string;
  /** Trait distinctif. Figure sur toutes les pieces. */
  lieuNaissance: string | null;
  /** Trait distinctif le plus discriminant quand les noms se repetent. */
  nomMere: string | null;
  niveauIdentite: NiveauIdentite;
  typePiece: TypePieceIdentite | null;
  /**
   * Le numero de la piece, **masque** : il sert a prouver qu une piece a ete
   * vue, pas a etre recopie. L afficher en entier sur un ecran de comptoir,
   * devant la file d attente, serait une fuite gratuite.
   */
  numeroPieceMasque: string | null;
  verifieeLe: HorodatageApi | null;
  /** Null si l agent qui a verifie a depuis quitte la plateforme. */
  verifieePar: string | null;
  /** Les traits qui manquent encore, pour que l ecran sache quoi demander. */
  traitsManquants: string[];
}

export interface VerifierIdentiteDto {
  typePiece: TypePieceIdentite;
  numeroPiece: string;
  /** Exige : il figure sur la piece que l agent a en main. */
  lieuNaissance: string;
  /** Facultatif : absent d un passeport. */
  nomMere?: string;
  /** Confirmer le remplacement d une piece deja enregistree. */
  remplacerPiece?: boolean;
}

export interface NoterTraitsDto {
  lieuNaissance?: string;
  nomMere?: string;
}

/**
 * Changement de numero de telephone, etape 1 : un code est parti a l adresse
 * e-mail du compte (A4). Le numero et l adresse ne sont montres que masques.
 */
export interface DemandeChangementTelephoneView {
  telephoneMasque: string;
  /** L'adresse e-mail ou le code est parti (A4). */
  emailMasque: string;
  expireDansMinutes: number;
  /** Developpement seulement (EMAIL_OTP_DEV_FALLBACK=true, jamais en production). */
  codeDeveloppement?: string;
}

/** R15 : un trait d identite corrigeable par l accueil ou l administration. */
export type ChampCorrigeable = 'prenom' | 'nom' | 'sexe' | 'dateNaissance';

/**
 * R15 : corriger l identite d un patient. Seuls les traits fournis et
 * differents de l actuel sont ecrits ; le motif est exige.
 */
export interface CorrigerIdentiteDto {
  prenom?: string;
  nom?: string;
  sexe?: 'M' | 'F';
  /** Date seule, AAAA-MM-JJ. */
  dateNaissance?: string;
  motif: string;
}

/** R15 : le patient demande une correction ; l accueil l accepte ou la refuse. */
export type StatutDemandeCorrection = 'EN_ATTENTE' | 'ACCEPTEE' | 'REFUSEE';

export interface DemanderCorrectionIdentiteDto {
  prenom?: string;
  nom?: string;
  sexe?: 'M' | 'F';
  /** AAAA-MM-JJ. */
  dateNaissance?: string;
  /** Pourquoi, dans les mots du patient. */
  justification: string;
}

export interface DemandeCorrectionIdentiteView {
  id: string;
  statut: StatutDemandeCorrection;
  /** Les seuls traits demandes ; les autres sont absents. */
  demande: { prenom?: string; nom?: string; sexe?: string; dateNaissance?: string };
  justification: string;
  /** La reponse de l accueil (exigee pour un refus). */
  reponse: string | null;
  creeLe: HorodatageApi;
  traiteeLe: HorodatageApi | null;
  traitePar: string | null;
  /** Cote accueil seulement : l identite actuelle, pour comparer. */
  patient?: { id: string; prenom: string; nom: string; sexe: string; dateNaissance: string };
}

/** Une correction passee, telle que l historique la montre. */
export interface CorrectionIdentiteView {
  id: string;
  champ: ChampCorrigeable;
  ancienneValeur: string;
  nouvelleValeur: string;
  motif: string;
  creeLe: HorodatageApi;
  /** Null si l agent a depuis quitte la plateforme. */
  auteur: string | null;
}

// --- Bris de glace (EF-02-06) ----------------------------------------------

/**
 * Pourquoi la vitre a ete brisee.
 *
 * Liste **fermee** : on ne peut ni juger ni compter des motifs ecrits comme
 * chacun veut. Le texte libre vient en plus, pas a la place.
 */
export type MotifBrisDeGlace =
  /** Pronostic vital engage, decision immediate. */
  | 'URGENCE_VITALE'
  /** Le patient ne peut pas consentir : inconscient, confus, trop jeune. */
  | 'PATIENT_HORS_ETAT'
  /** Le patient est adresse par une autre structure et son dossier y vit. */
  | 'CONTINUITE_DES_SOINS'
  /** Suspicion d interaction ou d allergie a verifier avant de prescrire. */
  | 'VERIFICATION_AVANT_PRESCRIPTION'
  | 'AUTRE';

export type StatutRevueBrisDeGlace = 'A_REVOIR' | 'JUSTIFIE' | 'INJUSTIFIE';

export type MotifRefusBrisDeGlace =
  | 'PATIENT_INTROUVABLE'
  /** Seuls les roles qui donnent des soins peuvent briser la glace. */
  | 'ROLE_NON_AUTORISE'
  /** Son propre dossier est deja ouvert : le declarer serait une fausse urgence. */
  | 'SON_PROPRE_DOSSIER'
  | 'EXPLICATION_TROP_COURTE'
  | 'BRIS_INTROUVABLE'
  | 'PAS_VOTRE_ACCES'
  | 'DEJA_REFERME'
  /** Un garde-fou qu on s applique a soi-meme n en est pas un. */
  | 'PAS_SON_PROPRE_ACCES'
  | 'DEJA_REVU'
  | 'AVIS_TROP_COURT';

/**
 * Un acces en urgence, tel qu il se lit.
 *
 * **Ce n est pas un passe-partout** : un motif est exige, l acces expire, le
 * patient est prevenu, et l administration repasse derriere.
 */
export interface BrisDeGlaceView {
  id: string;
  motif: MotifBrisDeGlace;
  /** Ce que le soignant a explique en toutes lettres. Ne se reecrit pas. */
  explication: string;
  ouvertLe: HorodatageApi;
  expireLe: HorodatageApi;
  refermeLe: HorodatageApi | null;
  /** Encore ouvert : ni referme, ni expire. */
  ouvert: boolean;
  statutRevue: StatutRevueBrisDeGlace;
  avisRevue: string | null;
  revuLe: HorodatageApi | null;
  revuPar: string | null;
  /**
   * `null` : **le patient n a pas pu etre prevenu.** La declaration tient
   * quand meme — il y a un patient au bout — mais le manque se voit.
   */
  notifieLe: HorodatageApi | null;
  patient: { id: string; nomComplet: string };
  auteur: { id: string; nomComplet: string; role: string };
  structure: string | null;
}

export interface DeclarerBrisDeGlaceDto {
  idPatient: string;
  motif: MotifBrisDeGlace;
  explication: string;
}

export interface ReviserBrisDeGlaceDto {
  statut: 'JUSTIFIE' | 'INJUSTIFIE';
  avis: string;
}

// --- Consentement versionne (EF-02-01/03/07) -------------------------------

/**
 * Un texte de consentement, dans une version et une langue.
 *
 * **Un consentement ne vaut que pour ce qui a ete explique.** Garder le texte
 * exact qui etait a l ecran est ce qui permet de prouver ce qui a ete accepte,
 * et de le remontrer a l interesse.
 */
export interface TexteConsentementView {
  id: string;
  scope: ConsentScope;
  langue: string;
  version: number;
  titre: string;
  corps: string;
  publieLe: HorodatageApi | null;
  /**
   * Le texte n existe pas dans la langue du patient et lui est montre dans
   * une autre. **Le taire ferait passer pour eclaire un consentement qui ne
   * l est pas.**
   */
  dansUneAutreLangue: boolean;
}

/**
 * Ou en est le consentement par rapport au texte en vigueur.
 *
 * `JAMAIS_RECUEILLI` est le cas le plus important : l accord a ete pose sans
 * que personne ne voie rien — par le systeme a la creation du dossier, ou
 * avant le versionnage. Ce n est pas un consentement.
 */
export type EtatTexteConsentement = 'A_JOUR' | 'TEXTE_PLUS_RECENT' | 'JAMAIS_RECUEILLI';

export interface ConsentementView {
  scope: ConsentScope;
  actif: boolean;
  /** `false` : la question ne lui a jamais ete posee. */
  repondu: boolean;
  donneLe: HorodatageApi | null;
  retireLe: HorodatageApi | null;
  source: string | null;
  /** Le texte accepte, tel qu il etait — pas celui d aujourd hui. */
  texteAccepte: TexteConsentementView | null;
  texteEnVigueur: TexteConsentementView | null;
  etat: EtatTexteConsentement;
}

export type SensConsentement = 'ACCORDE' | 'RETIRE';

/** Une ligne de l historique, qui ne s efface jamais. */
export interface EvenementConsentementView {
  id: string;
  scope: ConsentScope;
  sens: SensConsentement;
  source: string;
  commentaire: string | null;
  creeLe: HorodatageApi;
  versionTexte: number | null;
  langueTexte: string | null;
  titreTexte: string | null;
  parQui: string;
}

export interface EnregistrerConsentementDto {
  scope: ConsentScope;
  accorde: boolean;
  commentaire?: string;
}

export interface PublierTexteConsentementDto {
  scope: ConsentScope;
  langue: string;
  titre: string;
  corps: string;
}

// --- Fusion de dossiers patients (EF-01-06) --------------------------------

/**
 * Pourquoi une fusion a ete refusee.
 *
 * Chacun de ces refus protege d un melange de dossiers medicaux : c est la
 * faute la plus grave que ce produit puisse commettre.
 */
export type MotifRefusFusion =
  | 'DOSSIER_INTROUVABLE'
  | 'MEME_DOSSIER'
  | 'MOTIF_TROP_COURT'
  /** L un des deux dossiers est deja fusionne : il n y a pas de chaine. */
  | 'DEJA_FUSIONNE'
  /**
   * Les deux identites sont verifiees, sur **deux pieces differentes**. Ou
   * bien ce sont deux personnes, ou bien l une des verifications est fausse.
   * Une machine ne peut pas trancher : un agent doit reprendre la piece.
   */
  | 'DEUX_PIECES_DIFFERENTES'
  | 'FUSION_INTROUVABLE'
  | 'DEJA_ANNULEE';

export type OperationFusion = 'DEPLACEMENT' | 'RESTRICTION_CONSENTEMENT';

/** Ce qu une fusion a deplace, resume par table. */
export interface LigneFusionView {
  tableCible: string;
  operation: OperationFusion;
  nombre: number;
}

/**
 * Une fusion de dossiers, telle qu un agent la lit.
 *
 * **Le dossier absorbe n est jamais supprime** : il garde son identifiant et
 * son code QR, et la fusion peut etre defaite.
 */
export interface FusionView {
  id: string;
  motif: string;
  statut: 'ACTIVE' | 'ANNULEE';
  fusionneLe: HorodatageApi;
  fusionnePar: string;
  motifAnnulation: string | null;
  annuleeLe: HorodatageApi | null;
  annuleePar: string | null;
  principal: { id: string; nomComplet: string };
  absorbe: { id: string; nomComplet: string };
  /** Resume de ce qui a bouge. C est cela qui rend la reversibilite credible. */
  lignes: LigneFusionView[];
}

export interface FusionnerDto {
  idAbsorbe: string;
  motif: string;
}

export interface AnnulerFusionDto {
  motifAnnulation: string;
}

// --- Detection de doublons (EF-01-05) --------------------------------------

/** Ce qui a fait ressembler deux dossiers. */
export type TraitConcordant =
  | 'NOM_IDENTIQUE'
  | 'NOM_PROCHE'
  /**
   * Le meme nom ecrit autrement : « Conde » et « Konde », « Diallo » et
   * « Dialo ». Les noms sont transcrits a l oreille et varient d un guichet a
   * l autre ; c est ainsi que naissent la plupart des doublons.
   */
  | 'NOM_VARIANTE' 
  | 'MERE_IDENTIQUE'
  | 'LIEU_IDENTIQUE'
  | 'DATE_IDENTIQUE'
  /**
   * Meme date, mais une date par defaut — le 1er janvier, saisi quand on
   * ignore le jour. Elle n apprend presque rien : 9 patients sur 10 la
   * portaient dans la base du 2026-10-04.
   */
  | 'DATE_PAR_DEFAUT'
  | 'TELEPHONE_IDENTIQUE'
  /**
   * Les traits concordent, mais **pas le nom**. C est la signature de deux
   * freres : meme mere, meme lieu, meme telephone familial, et pour des
   * jumeaux meme date. Le score est alors borne sous le seuil « probable » —
   * fusionner deux freres melangerait leurs dossiers medicaux.
   */
  | 'SANS_CONCORDANCE_DE_NOM'
  /**
   * Le nom concorde, mais ecrit autrement. « Aissatou » et « Aissata » :
   * variante d ecriture, ou deux soeurs ? La machine ne peut pas trancher, et
   * personne ne le peut sans regarder le dossier. Le cas remonte en tete de
   * liste, jamais annonce comme probable.
   */
  | 'ORTHOGRAPHE_A_CONFIRMER';

/**
 * Un dossier qui pourrait etre la meme personne.
 *
 * **Ce n est pas un verdict.** Un agent decide ; aucune fusion n est
 * automatique. Fusionner deux personnes distinctes melange leurs dossiers
 * medicaux, ce qui est bien plus dangereux que de laisser un doublon.
 */
export interface CandidatDoublonView {
  id: string;
  nomComplet: string;
  telephone: string;
  dateNaissance: HorodatageApi;
  lieuNaissance: string | null;
  nomMere: string | null;
  prefecture: string;
  niveauIdentite: NiveauIdentite;
  /** Somme des traits concordants. Un ordre de grandeur, pas une probabilite. */
  score: number;
  /** Au-dela du seuil : a regarder en priorite. En deca : un doute a lever. */
  probable: boolean;
  traits: TraitConcordant[];
}

// ── A1 : recherche publique de produits ──────────────────────────────

/**
 * Ce que le public apprend d'un stock. **Jamais la quantite exacte** : elle
 * renseigne un concurrent et designe l'officine a devaliser.
 */
export type EtatStockPublic = 'DISPONIBLE' | 'FAIBLE';

/** Jusqu'ou la recherche a du s'etendre pour trouver quelque chose. */
export type ZoneRechercheProduit = 'COMMUNE' | 'VOISINES' | 'PREFECTURE' | 'PAYS';

/** Une officine qui declare avoir le produit, et a quel prix chez elle. */
export interface PharmacieProduitView {
  id: string;
  nom: string;
  prefecture: string;
  commune: string | null;
  quartier: string | null;
  /** Pour appeler avant de se deplacer. */
  telephone: string | null;
  prixGnf: number;
  etatStock: EtatStockPublic;
  declareLe: string;
  /** Pour poser un marqueur sur la carte ; nul quand l'officine n'est pas situee. */
  latitude: number | null;
  longitude: number | null;
  /** Ouvert maintenant ? Le visiteur va se deplacer. */
  ouverture: EtatOuvertureView;
}

export interface ProduitTrouveView {
  id: string;
  libelle: string;
  /** La DCI : « paracetamol » pour un Doliprane. Absente hors medicament. */
  molecule: string | null;
  nomCommercial: string | null;
  forme: string | null;
  dosage: string | null;
  categorie: string;
  /**
   * Un medicament se delivre parfois sur ordonnance. Tant que le catalogue ne
   * porte pas cette information produit par produit, l'ecran invite a demander
   * conseil plutot que de laisser croire a une vente libre.
   */
  estMedicament: boolean;
  nombrePharmacies: number;
  prixMinGnf: number;
  prixMaxGnf: number;
  etatStock: EtatStockPublic;
  /** Quand l'officine a declare ce stock pour la derniere fois. */
  declareLe: string;
  /** Les officines qui l'ont, la plus proche d'abord puis la moins chere. */
  pharmacies: PharmacieProduitView[];
}

/** Une officine trouvee par son nom (A3). */
export interface PharmacieTrouveeView {
  id: string;
  nom: string;
  prefecture: string;
  commune: string | null;
  quartier: string | null;
  telephone: string | null;
  /** Ce qu'elle a en rayon, pour savoir si la visite vaut le coup. */
  nombreProduits: number;
  /** Pour poser un marqueur sur la carte ; nul quand l'officine n'est pas situee. */
  latitude: number | null;
  longitude: number | null;
  ouverture: EtatOuvertureView;
}

/** Un assureur inscrit, tel que le public le voit. */
export interface AssureurPartenaireView {
  id: string;
  nom: string;
  telephone: string | null;
}

/**
 * GET /recherche/partenaires — la page publique « Nos partenaires » : les
 * pharmacies et les assurances inscrites sur la plateforme. Ce ne sont pas
 * des structures que l'on rejoint, d'ou leur page a part.
 */
export interface PartenairesView {
  pharmacies: PharmacieTrouveeView[];
  assureurs: AssureurPartenaireView[];
}

/** Un produit tel qu'il se presente dans le rayon d'une officine. */
export interface ProduitEnRayonView {
  id: string;
  libelle: string;
  molecule: string | null;
  forme: string | null;
  dosage: string | null;
  categorie: string;
  estMedicament: boolean;
  prixGnf: number;
  etatStock: EtatStockPublic;
  declareLe: string;
}

/** Une officine et son rayon, pour sa page publique. */
export interface PharmacieDetailView {
  id: string;
  nom: string;
  prefecture: string;
  commune: string | null;
  quartier: string | null;
  adresse: string | null;
  telephone: string | null;
  /** Tout ce qu'elle a en rayon, meme quand la liste rendue est filtree. */
  nombreProduits: number;
  produits: ProduitEnRayonView[];
  /** Les sept jours, pour que le visiteur sache quand revenir. */
  horaires: HorairesView | null;
  /** Pour poser un marqueur sur la carte ; nul quand l'officine n'est pas situee. */
  latitude: number | null;
  longitude: number | null;
  ouverture: EtatOuvertureView;
}

export interface RechercheProduitsView {
  zoneUtilisee: ZoneRechercheProduit;
  /** Nulle quand le visiteur n'a pas dit ou il est. */
  prefecture: string | null;
  commune: string | null;
  /** Les communes voisines interrogees, quand la recherche s'est elargie. */
  communesVoisines: string[];
  produits: ProduitTrouveView[];
  /** Les officines dont le nom ressemble a ce qui a ete tape. */
  pharmaciesTrouvees: PharmacieTrouveeView[];
}

// ── Horaires d'ouverture d'une officine ──────────────────────────────

/** Un creneau, en heures locales. */
export interface CreneauView {
  ouvre: string;
  ferme: string;
}

/**
 * Les sept jours, indexes comme `Date.getDay()` : « 0 » pour dimanche. Une
 * entree nulle veut dire ferme ce jour-la.
 */
export type HorairesView = Record<string, CreneauView | null>;

export interface EtatOuvertureView {
  /** Nul quand l'officine n'a pas saisi ses horaires : on ne devine pas. */
  ouvert: boolean | null;
  /**
   * L'heure de fermeture, quand c'est ouvert : celle du jour, ou celle du
   * lendemain matin pour un creneau de nuit (2026-12-16). Nulle quand rien ne ferme.
   */
  fermeA: string | null;
  /** Ouvert sans interruption toute la semaine : « ouvert 24 h/24 » (2026-12-16). */
  permanent?: boolean;
  /** Le prochain creneau quand c'est ferme ; `dansJours: 0` pour aujourd'hui. */
  prochaine: { dansJours: number; heure: string } | null;
  /**
   * A2 (2026-12-26) : la pharmacie est de garde, donc ouverte jusqu'a `fin`
   * (ISO), quoi que disent ses horaires. `dansJours` : 0 aujourd'hui, 1 demain.
   */
  garde?: { fin: string; dansJours: number } | null;
}

/**
 * La position de l'officine sur la carte, telle que son titulaire l'a posee.
 *
 * Nulle tant qu'elle n'a pas ete posee : une officine non situee reste
 * trouvable, elle n'apparait simplement pas sur la carte.
 */
export interface PositionOfficineView {
  latitude: number | null;
  longitude: number | null;
  /** De quoi se reperer pendant la saisie : le nom et l'adresse declares. */
  nom: string;
  adresse: string | null;
  commune: string | null;
}

/** Les deux ensemble, ou aucune des deux : une demi-position ne situe rien. */
/**
 * GET /recherche/structures-carte (EF-11-01) : un lieu de soins (clinique,
 * laboratoire, hopital, centre) pour la carte publique. Sans position, la structure n'apparait que dans la
 * liste.
 */
export interface StructureCarteView {
  id: string;
  nom: string;
  type: 'CLINIQUE' | 'LABORATOIRE' | 'POSTE' | 'CENTRE' | 'HOPITAL_PREF' | 'HOPITAL_REG' | 'CHU';
  adresse: string | null;
  commune: string | null;
  quartier: string | null;
  telephone: string | null;
  /** Profil de la structure (2026-12-05) : second numero et e-mail de contact. */
  telephone2: string | null;
  email: string | null;
  latitude: number | null;
  longitude: number | null;
  ouverture: EtatOuvertureView;
}

// ── L argent des cliniques, lot 1 : les prix et les regles (2026-12-02) ─────

export const CATEGORIES_ACTE = ['CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE'] as const;
export type CategorieActe = (typeof CATEGORIES_ACTE)[number];

/** Un acte et son prix, fixes par l administrateur de l etablissement. */
export interface ActeTarifeView {
  id: string;
  libelle: string;
  categorie: CategorieActe;
  /** Une valeur de SPECIALITES_MEDICALES, ou nul : le meme acte pour tous. */
  specialite: string | null;
  prixGnf: number;
  actif: boolean;
  modifieLe: HorodatageApi;
  /** Qui a cree ou change l'acte en dernier (« Prenom Nom »), ou nul s'il date d'avant. */
  modifiePar: string | null;
}

/** POST /admin-structure/tarifs. */
export interface CreerActeTarifeDto {
  libelle: string;
  categorie: CategorieActe;
  specialite?: string | null;
  prixGnf: number;
}

/** PATCH /admin-structure/tarifs/:id : un acte se desactive, il ne se supprime pas. */
export type ModifierActeTarifeDto = Partial<CreerActeTarifeDto> & { actif?: boolean };

/** GET/PUT /admin-structure/regles-caisse : quand et comment on paie. */
export interface ReglesCaisseView {
  paiementAvantConsultation: boolean;
  modesAcceptes: ModePaiement[];
  /** La remise qu un caissier peut faire seul, en pourcentage. */
  plafondRemisePourcent: number;
  /** Lot 7c : la caution demandee a l hospitalisation ; 0, pas de caution. */
  cautionHospitalisationGnf: number;
}

// ── L argent des cliniques, lot 2 : la facture de la visite (2026-12-02) ────

/** Un acte que l accueil peut facturer : les actes actifs de l etablissement. */
export interface ActeFacturableView {
  id: string;
  libelle: string;
  categorie: CategorieActe;
  specialite: string | null;
  prixGnf: number;
}

/** Une ligne de la facture : nom et prix figes au moment de l ajout. */
export interface LigneFactureVisiteView {
  id: string;
  /** Lot 7b : SEJOUR, les nuits d'un passage dans un lit. */
  source: 'ACTE' | 'EXAMEN' | 'SEJOUR' | 'MEDICAMENT';
  libelle: string;
  /** Une CategorieActe, ou EXAMEN. */
  categorie: string;
  prixUnitaireGnf: number;
  quantite: number;
  montantGnf: number;
  ajouteeLe: HorodatageApi;
  annulee: boolean;
  motifAnnulation: string | null;
}

/** GET /hopital/episodes/:id/facture. Nulle tant que rien n est facture. */
export interface FactureVisiteView {
  id: string;
  numero: string;
  statut: 'OUVERTE' | 'CLOTUREE' | 'ANNULEE';
  totalGnf: number;
  /** Lot 3 : la remise accordee, ce qui a ete encaisse, ce qui reste a payer. */
  remiseGnf: number;
  payeGnf: number;
  resteGnf: number;
  creeLe: HorodatageApi;
  lignes: LigneFactureVisiteView[];
  /** Lot 5 : la part de l assureur, deja deduite du reste a payer. */
  partAssureurGnf: number;
  assurance: AssuranceFactureView | null;
}

// ── L argent des cliniques, lot 6 : les chambres et les lits (2026-12-04) ──

export type GenreChambre = 'MIXTE' | 'HOMMES' | 'FEMMES';
/** L etat d un lit hors occupation (l occupation viendra du sejour, lot 7). */
export type EtatLit = 'LIBRE' | 'A_NETTOYER' | 'HORS_SERVICE';

/** Une categorie de chambre, nommee par l administrateur lui-meme. */
export interface CategorieChambreView {
  id: string;
  nom: string;
  description: string | null;
  prixNuitGnf: number;
  actif: boolean;
  /** Les chambres actives qui l utilisent. */
  nombreChambres: number;
}

export interface CreerCategorieChambreDto { nom: string; prixNuitGnf: number; description?: string | null }
export interface ModifierCategorieChambreDto { nom?: string; prixNuitGnf?: number; description?: string | null; actif?: boolean }

export interface LitView {
  id: string;
  lettre: string;
  /** « 101-A » : le numero de la chambre et la lettre du lit. */
  code: string;
  etat: EtatLit;
  motifHorsService: string | null;
  actif: boolean;
}

export interface ChambreView {
  id: string;
  numero: string;
  service: { id: string; nom: string } | null;
  categorie: { id: string; nom: string; prixNuitGnf: number };
  genre: GenreChambre;
  actif: boolean;
  lits: LitView[];
}

export interface CreerChambreDto {
  numero: string;
  idCategorie: string;
  idService?: string | null;
  genre?: GenreChambre;
  /** De 1 a 26 : les lits A, B, C... */
  nombreLits: number;
}
export interface ModifierChambreDto { numero?: string; idCategorie?: string; idService?: string | null; genre?: GenreChambre; actif?: boolean }
/** L administrateur met un lit hors service (avec un motif), le remet en service, ou le desactive. */
export interface ModifierLitDto { etat?: EtatLit; motif?: string; actif?: boolean }

// ── Les metiers propres a un etablissement (2026-12-04) ──────────────────
//
// Un metier = un metier de base + des permissions cochees dans cette liste.
// **La liste est tenue par la plateforme** : l'administrateur choisit, il
// n'invente pas un droit. Le serveur verifie chaque permission.

/** Les metiers de base sur lesquels un etablissement cree les siens. */
export const ROLES_BASE_METIER = ['AGENT_ACCUEIL', 'CAISSIER', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN'] as const;
export type RoleBaseMetier = (typeof ROLES_BASE_METIER)[number];

export type DomainePermission = 'ACCUEIL' | 'CAISSE' | 'LITS' | 'GESTION';

export interface PermissionMetier {
  code: string;
  domaine: DomainePermission;
  /** Les metiers de base qui l'ont d'office ; un metier peut la retirer. */
  roles: readonly RoleBaseMetier[];
  /** Une permission d'argent : jamais pour un soignant. */
  argent: boolean;
  /**
   * Lot M-b (2026-12-05) : une delegation de l'administrateur. Elle **ajoute**
   * un droit, seulement aux metiers de base nommes ici (jamais un soignant pour
   * l'argent ou la gestion ; la publication des annonces, si), et
   * chaque usage va au journal. Vide pour une permission ordinaire.
   */
  delegation: readonly RoleBaseMetier[];
}

/**
 * La liste fixe des permissions. Un metier ne coche que celles de son metier
 * de base : il restreint, il n'ajoute pas. Le soin d'un infirmier, d'une
 * sage-femme ou d'un medecin n'est pas dans cette liste : il reste toujours
 * actif, et aucun metier n'ouvre un dossier medical a qui n'est pas soignant.
 */
export const PERMISSIONS_METIER = [
  { code: 'ACCUEIL_ADMISSION', domaine: 'ACCUEIL', roles: ['AGENT_ACCUEIL'], argent: false, delegation: [] },
  { code: 'ACCUEIL_RENDEZ_VOUS', domaine: 'ACCUEIL', roles: ['AGENT_ACCUEIL'], argent: false, delegation: [] },
  // Lot O1 (2026-12-05) : voir les demandes d'analyses recues et les confier a un laborantin.
  { code: 'ACCUEIL_LABO', domaine: 'ACCUEIL', roles: ['AGENT_ACCUEIL'], argent: false, delegation: [] },
  { code: 'ACCUEIL_FACTURE', domaine: 'ACCUEIL', roles: ['AGENT_ACCUEIL'], argent: true, delegation: [] },
  { code: 'CAISSE_ENCAISSER', domaine: 'CAISSE', roles: ['AGENT_ACCUEIL', 'CAISSIER'], argent: true, delegation: [] },
  { code: 'CAISSE_REMISE', domaine: 'CAISSE', roles: ['AGENT_ACCUEIL', 'CAISSIER'], argent: true, delegation: [] },
  { code: 'CAISSE_ASSURANCE', domaine: 'CAISSE', roles: ['AGENT_ACCUEIL', 'CAISSIER'], argent: true, delegation: [] },
  { code: 'LITS_VOIR', domaine: 'LITS', roles: ['AGENT_ACCUEIL', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN'], argent: false, delegation: [] },
  { code: 'LITS_MENAGE', domaine: 'LITS', roles: ['AGENT_ACCUEIL', 'INFIRMIER'], argent: false, delegation: [] },
  // Lot 7 (2026-12-04) : installer un patient hospitalise, le transferer.
  { code: 'HOSPI_INSTALLER', domaine: 'LITS', roles: ['AGENT_ACCUEIL', 'INFIRMIER'], argent: false, delegation: [] },
  // Lot M-b (2026-12-05) : les delegations de l'administrateur. La gestion des
  // comptes et des metiers, elle, ne se delegue jamais.
  { code: 'GESTION_FINANCES', domaine: 'GESTION', roles: [], argent: true, delegation: ['AGENT_ACCUEIL', 'CAISSIER'] },
  { code: 'GESTION_TARIFS', domaine: 'GESTION', roles: [], argent: true, delegation: ['AGENT_ACCUEIL', 'CAISSIER'] },
  { code: 'GESTION_CHAMBRES', domaine: 'GESTION', roles: [], argent: true, delegation: ['AGENT_ACCUEIL', 'CAISSIER'] },
  // Lot 9a (2026-12-04) : le stock de la clinique - receptions, prix de vente.
  { code: 'GESTION_STOCK', domaine: 'GESTION', roles: [], argent: true, delegation: ['AGENT_ACCUEIL', 'CAISSIER'] },
  // Messagerie, lot 2 (2026-12-05) : publier les annonces du fil « Toute
  // l'equipe ». Ni argent ni dossier : elle peut aller a un soignant (le major).
  { code: 'MESSAGERIE_PUBLIER', domaine: 'GESTION', roles: [], argent: false, delegation: ['AGENT_ACCUEIL', 'CAISSIER', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN'] },
  // La boite de la structure (messagerie, lot 3) : lire ce que le public
  // ecrit a la structure, et lui repondre en son nom. L'accueil ou la caisse.
  { code: 'BOITE_STRUCTURE', domaine: 'GESTION', roles: [], argent: false, delegation: ['AGENT_ACCUEIL', 'CAISSIER'] },
] as const satisfies readonly PermissionMetier[];
export type CodePermission = (typeof PERMISSIONS_METIER)[number]['code'];

/** Les permissions qu'un metier de base peut cocher : les siennes, puis les delegations permises. */
export function permissionsDuRole(role: string): CodePermission[] {
  return PERMISSIONS_METIER
    .filter((p) => (p.roles as readonly string[]).includes(role) || (p.delegation as readonly string[]).includes(role))
    .map((p) => p.code);
}

/** Les permissions qu'un metier de base a d'office (sans les delegations). */
export function permissionsNativesDuRole(role: string): CodePermission[] {
  return PERMISSIONS_METIER.filter((p) => (p.roles as readonly string[]).includes(role)).map((p) => p.code);
}

/** Une delegation de l'administrateur (finances, tarifs, chambres). */
export function estDelegation(code: string): boolean {
  return PERMISSIONS_METIER.some((p) => p.code === code && p.delegation.length > 0);
}

export interface MetierStructureView {
  id: string;
  nom: string;
  description: string | null;
  roleBase: RoleBaseMetier;
  permissions: CodePermission[];
  actif: boolean;
  /** Les comptes actifs qui ont ce metier : ceux que toucherait une modification. */
  nombrePersonnes: number;
  /** Lot M-b : le perimetre, les services ou ce metier travaille ; vide = toute la structure. */
  idServices: string[];
}

export interface CreerMetierDto { nom: string; description?: string | null; roleBase: RoleBaseMetier; permissions: CodePermission[]; idServices?: string[] }
export interface ModifierMetierDto { nom?: string; description?: string | null; permissions?: CodePermission[]; idServices?: string[]; actif?: boolean }

/** GET /metiers/moi : ce que le compte connecte peut faire. `permissions` null : pas de metier, tout son role. */
export interface MesPermissionsView {
  metier: { id: string; nom: string } | null;
  permissions: CodePermission[] | null;
  /** Lot M-b : les services de son perimetre ; null ou vide = toute la structure. */
  idServices: string[] | null;
  /**
   * Le type de la structure du compte (2026-12-05) : l'accueil d'un
   * laboratoire n'a pas les menus d'un hopital. Absent si le compte n'a pas
   * de structure.
   */
  typeStructure?: TypeStructure | null;
}

// ── Lot 6b : le plan des lits, pour le personnel (2026-12-04) ──────────────

export interface LitPlanView {
  id: string;
  /** « 101-A ». */
  code: string;
  etat: EtatLit;
  motifHorsService: string | null;
  /** Depuis quand le lit est dans cet etat. */
  depuis: HorodatageApi;
  /** Lot 7 : le patient hospitalise dans ce lit ; son nom, jamais son motif. */
  occupant: { idSejour: string; patient: string; depuis: HorodatageApi } | null;
}

export interface ChambrePlanView {
  id: string;
  numero: string;
  genre: GenreChambre;
  categorie: string;
  /** Seuls l'administrateur et l'accueil voient le prix ; null pour les soignants. */
  prixNuitGnf: number | null;
  lits: LitPlanView[];
}

/** GET /lits/plan : les chambres ouvertes et leurs lits, par service. */
export interface PlanLitsView {
  services: { id: string | null; nom: string | null; chambres: ChambrePlanView[] }[];
  compteurs: { total: number; LIBRE: number; A_NETTOYER: number; HORS_SERVICE: number; OCCUPE: number };
  /** L'accueil, l'infirmier et l'administrateur changent l'etat d'un lit ; le medecin regarde. */
  peutChangerEtat: boolean;
  voitPrix: boolean;
}

/** PATCH /lits/:id/etat : le menage. Hors service, c'est l'administrateur, sur sa page. */
export interface ChangerEtatLitDto { etat: 'LIBRE' | 'A_NETTOYER' }

// ── L argent des cliniques, lot 7 : l hospitalisation (2026-12-04) ────────

/** Lot 7b : SORTIE_DECIDEE, le medecin a decide ; l'accueil ou la caisse valide. */
export type StatutSejour = 'A_INSTALLER' | 'EN_COURS' | 'SORTIE_DECIDEE' | 'TERMINE' | 'ANNULE';
export const MODES_SORTIE = ['NORMALE', 'TRANSFERT_EXTERNE', 'CONTRE_AVIS_MEDICAL', 'DECES'] as const;
export type ModeSortie = (typeof MODES_SORTIE)[number];

/** Un passage dans un lit : la categorie et le prix du moment, figes. */
export interface MouvementLitView {
  id: string;
  codeLit: string;
  categorie: string;
  /** Seuls l'administrateur et l'accueil voient le prix ; null pour les soignants. */
  prixNuitGnf: number | null;
  debut: HorodatageApi;
  fin: HorodatageApi | null;
  /** Place dans une chambre d'un autre genre : pourquoi. */
  motifGenre: string | null;
}

export interface SejourView {
  id: string;
  numero: string;
  statut: StatutSejour;
  idEpisode: string;
  numeroVisite: string;
  patient: { id: string; prenom: string; nom: string; sexe: string };
  serviceSouhaite: { id: string; nom: string } | null;
  consigne: string | null;
  decidePar: string;
  decideLe: HorodatageApi;
  entreeLe: HorodatageApi | null;
  sortieLe: HorodatageApi | null;
  modeSortie: ModeSortie | null;
  /** Le lit ou le patient est en ce moment. */
  litActuel: { id: string; code: string; service: string | null } | null;
  mouvements: MouvementLitView[];
  /** Lot 7b : la sortie decidee par le medecin, a valider. */
  sortieDecideeLe: HorodatageApi | null;
  /** Lot 7b : l'accord prealable de l'assureur, note par la clinique. */
  accordAssureur: { numero: string; plafondGnf: number | null } | null;
  /** Lot 7b : ce que le patient doit encore ; null pour les soignants, qui ne voient aucun montant. */
  resteAPayerGnf: number | null;
  /** Lot 7b : la facture porte une carte d'assurance (l'accord prealable a un sens). */
  assure: boolean;
  /** Lot 7c : la caution, tant que le patient attend son lit ou l'occupe ; null pour les soignants, ou sans caution. */
  caution: CautionView | null;
  /** Lot 7c : ce que le patient a paye en plus de sa part, a lui rendre a la caisse ; null pour les soignants. */
  aRendreGnf: number | null;
}

/** Lot 7c : la caution demandee (la part du patient, si l'assureur a donne son accord) et ce qui en est verse. */
export interface CautionView { demandeeGnf: number; verseeGnf: number; restanteGnf: number }

/** Lot 7b : POST /hospitalisations/:id/valider-sortie ; avec un reste a payer, l'accord de l'administrateur. */
export interface ValiderSortieDto { autorisation?: AutorisationAdminDto }
/** Lot 7b : POST /hospitalisations/:id/accord-assureur : l'accord prealable recu de l'assureur. */
export interface AccordAssureurSejourDto { numero: string; plafondGnf?: number | null }

/** POST /hospitalisations/visites/:idEpisode : le medecin decide d'hospitaliser. */
export interface HospitaliserDto { idServiceSouhaite?: string | null; consigne?: string | null }
/** POST /hospitalisations/:id/installer et /transferer : le lit choisi. */
export interface InstallerSejourDto { idLit: string; motifGenre?: string }
/** POST /hospitalisations/:id/sortie : le medecin decide la sortie. */
export interface SortieSejourDto { modeSortie: ModeSortie }

// ── Les cliniques, lot 8a : le plan de soins (2026-12-06) ─────────────────
//
// Le medecin ou la sage-femme l'ecrit ; l'infirmier note chaque creneau fait
// ou pas fait. Seuls les soignants le voient : c'est du dossier medical.

export const TYPES_LIGNE_PLAN = ['MEDICAMENT', 'SOIN', 'CONSIGNE'] as const;
export type TypeLignePlan = (typeof TYPES_LIGNE_PLAN)[number];
export const VOIES_ADMINISTRATION = ['ORALE', 'INTRAVEINEUSE', 'INTRAMUSCULAIRE', 'SOUS_CUTANEE', 'PERFUSION', 'CUTANEE', 'RECTALE', 'INHALEE', 'AUTRE'] as const;
export type VoieAdministration = (typeof VOIES_ADMINISTRATION)[number];
/** Les heures proposees au prescripteur (heure de Conakry). */
export const HEURES_PLAN = [0, 6, 8, 12, 14, 18, 20, 22] as const;

/**
 * L'etat d'un creneau : EN_RETARD passe l'heure de plus d'une heure ; A_FAIRE
 * dans l'heure qui entoure maintenant ; A_VENIR plus tard ; FAIT ou NON_FAIT
 * une fois note.
 */
export type EtatCreneau = 'EN_RETARD' | 'A_FAIRE' | 'A_VENIR' | 'FAIT' | 'NON_FAIT';

export interface CreneauSoinView {
  prevueLe: HorodatageApi;
  etat: EtatCreneau;
  faiteLe: HorodatageApi | null;
  par: string | null;
  motif: string | null;
}

/** Une prise « si besoin », ou un soin note. */
export interface PriseSoinView { faiteLe: HorodatageApi; par: string }

export interface LignePlanSoinsView {
  id: string;
  type: TypeLignePlan;
  /** Lot 9b : unites du stock sorties a chaque prise. */
  quantiteParPrise: number;
  /** Lot 9b : apporte par le patient - ni stock ni facture. */
  apporteParPatient: boolean;
  libelle: string;
  dose: string | null;
  voie: VoieAdministration | null;
  heures: number[];
  siBesoin: boolean;
  maxParJour: number | null;
  debut: HorodatageApi;
  fin: HorodatageApi | null;
  prescripteur: string;
  creeLe: HorodatageApi;
  arreteeLe: HorodatageApi | null;
  arreteePar: string | null;
  motifArret: string | null;
  /** En cours : ni arretee, ni finie. */
  active: boolean;
  /** Les creneaux des dernieres 24 heures et des 12 prochaines. */
  creneaux: CreneauSoinView[];
  /** « Si besoin » : les prises depuis minuit, et celles des dernieres 24 heures. */
  prisesDuJour: number;
  prises: PriseSoinView[];
}

/** GET /hospitalisations/:id/plan */
export interface PlanSoinsView {
  sejour: { id: string; numero: string; statut: StatutSejour; patient: { prenom: string; nom: string }; lit: string | null };
  lignes: LignePlanSoinsView[];
  /** Le medecin ou la sage-femme : il ecrit et arrete les lignes. */
  peutPrescrire: boolean;
}

/** POST /hospitalisations/:id/plan : une ligne du plan. */
export interface AjouterLignePlanDto {
  type: TypeLignePlan;
  /** MEDICAMENT : le medicament de la liste de la plateforme. */
  idMedicament?: string;
  /** SOIN ou CONSIGNE : le texte. */
  libelle?: string;
  dose?: string;
  voie?: VoieAdministration;
  heures?: number[];
  siBesoin?: boolean;
  maxParJour?: number;
  /** La duree en jours ; absente, jusqu'a l'arret. */
  dureeJours?: number;
  /** Lot 9b : unites du stock par prise (1 par defaut). */
  quantiteParPrise?: number;
  apporteParPatient?: boolean;
}

/** POST /hospitalisations/plan/:idLigne/arreter */
export interface ArreterLignePlanDto { motif: string }

/** POST /hospitalisations/plan/:idLigne/administrer : un creneau, ou une prise « si besoin » (sans creneau). */
export interface AdministrerSoinDto { prevueLe?: string; statut: 'FAIT' | 'NON_FAIT'; motif?: string }

/** GET /hospitalisations/soins-a-faire : pour l'infirmier, patient par patient. */
export interface SoinsAFaireView {
  idSejour: string;
  patient: { prenom: string; nom: string };
  lit: string | null;
  service: string | null;
  aFaire: { idLigne: string; type: TypeLignePlan; libelle: string; dose: string | null; voie: VoieAdministration | null; prevueLe: HorodatageApi; etat: 'EN_RETARD' | 'A_FAIRE' }[];
  /** Les lignes « si besoin » en cours, a donner a la demande. */
  siBesoin: number;
}

/** Lot 5 (2026-12-03) : le tiers payant applique a la facture. */
export interface AssuranceFactureView {
  assureur: string;
  /** Le numero de police ou d adherent lu sur la carte. */
  numeroAssure: string;
  tauxPourcent: number;
  /** Les categories d actes que cet assureur retire de ses contrats. */
  categoriesExclues: string[];
  /** Ce qui a reduit la part de l assureur : franchise, plafond, exclusions. */
  notes: string[];
}

/** POST /caisse-clinique/factures/:id/assurance : la carte presentee a la caisse. */
export interface AppliquerAssuranceFactureDto {
  jetonCarte: string;
  /** Obligatoire quand la carte porte une photo : elle a ete comparee au patient. */
  photoComparee?: boolean;
}

/** Les actes qu un assureur retire de ses contrats (categories d actes, ou EXAMEN). */
export const CATEGORIES_EXCLUABLES = ['CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE', 'EXAMEN', 'HOSPITALISATION'] as const;
export type CategorieExcluable = (typeof CATEGORIES_EXCLUABLES)[number];

/** PUT /assurance/moi/exclusions-actes : la liste complete, remplacee d un coup. */
export interface ExclusionsActesDto { categories: CategorieExcluable[] }

/** POST /hopital/episodes/:id/facture/lignes. */
export interface AjouterActeFactureDto {
  idActe: string;
  quantite?: number;
}

// ── L argent des cliniques, lot 3 : la caisse (2026-12-02) ────────────────

/** L accord de l administrateur, donne par son telephone et son mot de passe. */
export interface AutorisationAdminDto {
  telephone: string;
  motDePasse: string;
}

export interface SessionCaisseCliniqueView {
  id: string;
  statut: 'OUVERTE' | 'CLOTUREE';
  montantOuvertureGnf: number;
  ouverteLe: HorodatageApi;
  clotureeLe: HorodatageApi | null;
  /** Ce qui a ete encaisse, mode par mode, annulations deduites. */
  totaux: Record<ModePaiement, number>;
  nombreEncaissements: number;
  /** Le fond, plus les especes encaissees : ce qui doit etre dans le tiroir. */
  montantTheoriqueGnf: number;
  /** Lot 7c : les especes rendues aux patients, deja deduites du theorique. */
  rendusGnf: number;
  montantCompteGnf: number | null;
  ecartGnf: number | null;
  motifEcart: string | null;
}

/** Une facture qui attend un paiement, vue de la caisse : jamais de detail medical. */
export interface FactureACaisserView {
  id: string;
  numero: string;
  numeroVisite: string;
  patient: { prenom: string; nom: string };
  totalGnf: number;
  remiseGnf: number;
  payeGnf: number;
  resteGnf: number;
  creeLe: HorodatageApi;
  /** Lot 5 : la part de l assureur, deja deduite du reste. */
  partAssureurGnf: number;
  /** Lot 7c : la caution d'hospitalisation qui reste a verser. */
  cautionRestanteGnf: number;
}

/** Lot 7c : une facture dont le patient a trop paye, l'hospitalisation finie. */
export interface FactureARendreView {
  id: string;
  numero: string;
  numeroVisite: string;
  patient: { prenom: string; nom: string };
  aRendreGnf: number;
  sortieLe: HorodatageApi | null;
}

/** Lot 7c : les especes rendues au patient. */
export interface RenduVisiteView {
  id: string;
  numero: string;
  montantGnf: number;
  creeLe: HorodatageApi;
  caissier: string;
}

export interface EncaissementVisiteView {
  id: string;
  /** Le numero du recu. */
  numero: string;
  montantGnf: number;
  modePaiement: ModePaiement;
  referenceTransaction: string | null;
  creeLe: HorodatageApi;
  caissier: string;
  annule: boolean;
  motifAnnulation: string | null;
  /** Lot 3b : par ou l argent arrive, et s il est confirme par l operateur. */
  canal: 'GUICHET' | 'TELEPHONE' | 'EN_LIGNE';
  statut: 'EN_ATTENTE' | 'CONFIRME' | 'ECHOUE';
  numeroPayeur: string | null;
  /** Lot 7c : une caution d'hospitalisation, une avance sur les nuits. */
  estCaution: boolean;
}

/** La facture a la caisse : ses lignes, sa remise, ses encaissements. */
export interface FactureCaisseView extends FactureVisiteView {
  numeroVisite: string;
  patient: { prenom: string; nom: string };
  motifRemise: string | null;
  encaissements: EncaissementVisiteView[];
  /** Le plafond de remise de l etablissement, et ses modes acceptes. */
  plafondRemisePourcent: number;
  modesAcceptes: ModePaiement[];
  /** Lot 3b : la demande sur le telephone du patient est-elle possible ? */
  paiementTelephone: boolean;
  /** Lot 7c : la caution d'hospitalisation, tant qu'elle se demande. */
  caution: CautionView | null;
  /** Lot 7c : l'avance du patient hospitalise, que ses nuits consomment. */
  avanceGnf: number;
  /** Lot 7c : le trop-percu a rendre, l'hospitalisation finie. */
  aRendreGnf: number;
  rendus: RenduVisiteView[];
}

export interface OuvrirCaisseCliniqueDto { montantOuvertureGnf: number }
export interface CloturerCaisseCliniqueDto { montantCompteGnf: number; motifEcart?: string }
export interface EncaisserFactureDto { montantGnf: number; modePaiement: ModePaiement; referenceTransaction?: string; /** Lot 7c */ caution?: boolean }
export interface RemiseFactureDto { montantGnf: number; motif: string; autorisation?: AutorisationAdminDto }
export interface AnnulerEncaissementDto { motif: string; autorisation: AutorisationAdminDto }

// ── Lot 3b : payer sur son telephone, ou en ligne (2026-12-03) ─────────────

export type ModePaiementMobile = 'ORANGE_MONEY' | 'MTN_MOMO';

/** POST /caisse-clinique/factures/:id/telephone : la demande part sur le telephone du patient. */
export interface DemanderPaiementTelephoneDto { montantGnf: number; modePaiement: ModePaiementMobile; numero: string }

/** La facture d une visite, vue par le patient : ses actes et ce qui reste a payer. */
export interface FactureVisitePatientView {
  id: string;
  numero: string;
  structure: string;
  creeLe: HorodatageApi;
  lignes: { libelle: string; quantite: number; montantGnf: number }[];
  totalGnf: number;
  remiseGnf: number;
  payeGnf: number;
  resteGnf: number;
  /** Lot 5 : ce que l assureur prend, et son nom. */
  partAssureurGnf: number;
  assureur: string | null;
  /** Un paiement lance qui attend la confirmation de l operateur. */
  enAttente: { idEncaissement: string; montantGnf: number; urlPaiement: string | null } | null;
  /**
   * Lot T6 : la facture d'une seance en ligne porte la regle d'annulation de
   * la clinique, figee sur la seance, a montrer AVANT de payer.
   */
  seanceEnLigne?: (RegleAnnulationSeance & { prevuLe: HorodatageApi; limiteAnnulationLe: HorodatageApi }) | null;
}

/** POST /patient/factures-visite/:id/payer. */
export interface PayerFactureVisiteDto { modePaiement: ModePaiementMobile; numero?: string }

/** Le paiement lance : un lien a ouvrir, ou une confirmation a donner sur le telephone. */
export interface PaiementVisiteLanceView { idEncaissement: string; urlPaiement: string | null; statut: 'EN_ATTENTE' | 'CONFIRME' | 'ECHOUE' }

// ── L argent des cliniques, lot 4 : le tableau financier (2026-12-04) ───────
//
// L administrateur de l etablissement, et lui seul, voit l argent : jour,
// semaine, mois, semestre, annee. Aucun medecin ne voit un montant.

export const PERIODES_FINANCES = ['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE'] as const;
export type PeriodeFinances = (typeof PERIODES_FINANCES)[number];

/** Un point du graphique : une heure, un jour ou un mois. */
export interface PointFinancesView {
  /** Le debut de la tranche (heure de Conakry, UTC). */
  debut: HorodatageApi;
  encaisseGnf: number;
}

/**
 * L'argent d'une equipe sur la periode (2026-12-15). Un paiement compte pour
 * l'equipe de l'heure ou il est encaisse : de 7 h a 19 h (reglable) le jour,
 * le reste la nuit. Un paiement apres minuit compte dans la periode du jour
 * ou il est fait.
 */
export interface ArgentEquipeView {
  equipe: EquipeSoins;
  encaisseGnf: number;
  nombre: number;
  /** La meme chose sur la periode precedente, pour comparer. */
  encaissePrecedentGnf: number;
}

/** Un point du graphique des equipes : une heure, un jour ou un mois. */
export interface PointEquipesView {
  debut: HorodatageApi;
  jourGnf: number;
  nuitGnf: number;
}

/** Lot 5b (2026-12-04) : ce qu'un assureur doit a l'etablissement. */
export interface CreanceAssureurView {
  idAssureur: string;
  assureur: string;
  nombreFactures: number;
  /** La somme des parts de l'assureur sur les factures non annulees. */
  factureGnf: number;
  /** Ce qu'il a verse, d'apres ses versements enregistres. */
  verseGnf: number;
  /** `facture - verse` ; negatif s'il a verse d'avance. */
  resteGnf: number;
  dernierVersementLe: HorodatageApi | null;
}

export interface CaisseDeLaPeriodeView {
  id: string;
  caissier: string;
  statut: 'OUVERTE' | 'CLOTUREE';
  ouverteLe: HorodatageApi;
  clotureeLe: HorodatageApi | null;
  /** Ce qui a ete encaisse dans cette caisse (confirme, hors annulations). */
  encaisseGnf: number;
  ecartGnf: number | null;
  motifEcart: string | null;
}

/** GET /admin-structure/finances : l argent de l etablissement sur une periode. */
export interface FinancesEtablissementView {
  periode: PeriodeFinances;
  /** Debut inclus, fin exclue. */
  dateDebut: HorodatageApi;
  dateFin: HorodatageApi;
  /** L argent entre : confirme par l operateur, hors annulations. */
  encaisseGnf: number;
  nombreEncaissements: number;
  /** La meme chose sur la periode precedente, pour comparer. */
  encaissePrecedentGnf: number;
  parMode: { modePaiement: ModePaiement; montantGnf: number; nombre: number }[];
  parCanal: { canal: 'GUICHET' | 'TELEPHONE' | 'EN_LIGNE'; montantGnf: number; nombre: number }[];
  /** null : paye en ligne par le patient, sans caissier. */
  parCaissier: { caissier: string | null; montantGnf: number; nombre: number }[];
  annulations: { nombre: number; montantGnf: number };
  /** Lot 7c : le trop-percu rendu aux patients, en especes. */
  rendus: { nombre: number; montantGnf: number };
  /** Demandes partie sur un telephone, pas encore confirmees. */
  enAttenteGnf: number;
  /** Les factures ouvertes sur la periode ; la part des assureurs n'est pas due par les patients. */
  facturation: { nombreFactures: number; factureGnf: number; remisesGnf: number; resteGnf: number; partAssureursGnf: number };
  /** Lot 5b : ce que chaque assureur doit a l'etablissement, a ce jour, toutes periodes confondues. */
  assureurs: CreanceAssureurView[];
  /** Les actes factures sur la periode, par categorie (EXAMEN pour le laboratoire). */
  parCategorie: { categorie: string; montantGnf: number; nombre: number }[];
  /** Tout ce qui reste du aujourd hui, toutes periodes confondues. */
  impayes: { nombreFactures: number; montantGnf: number };
  serie: PointFinancesView[];
  /** La tranche du graphique. */
  pas: 'HEURE' | 'JOUR' | 'MOIS';
  caisses: CaisseDeLaPeriodeView[];
  /**
   * 2026-12-15 : l'argent de l'equipe de jour et de celle de nuit, selon
   * l'heure du paiement. Jour puis nuit ; leur somme fait `encaisseGnf`.
   */
  equipes: {
    /** Les heures de l'etablissement (heure de Conakry) : le jour commence a debutJour, la nuit a debutNuit. */
    debutJour: number;
    debutNuit: number;
    parEquipe: ArgentEquipeView[];
    serie: PointEquipesView[];
  };
}

// ── Le tableau de bord du directeur, lot 1 (2026-12-14) ─────────────────────
//
// Des nombres, jamais un nom ni un motif : le directeur pilote son
// etablissement, il ne lit pas les dossiers.

export const TRANCHES_AGE = ['0-4', '5-14', '15-24', '25-49', '50-64', '65+'] as const;
export type TrancheAge = (typeof TRANCHES_AGE)[number];

/** Un point du graphique des visites : une heure, un jour ou un mois. */
export interface PointVisitesView {
  debut: HorodatageApi;
  /** Les visites de patients venus pour la premiere fois dans l etablissement. */
  nouveaux: number;
  /** Les visites de patients deja venus. */
  revenus: number;
}

/** GET /admin-structure/tableau-de-bord : l activite de l etablissement sur une periode. */
export interface TableauDeBordCliniqueView {
  periode: PeriodeFinances;
  /** Debut inclus, fin exclue. */
  dateDebut: HorodatageApi;
  dateFin: HorodatageApi;
  pas: 'HEURE' | 'JOUR' | 'MOIS';
  /** Les patients recus (une personne compte une fois), leurs visites, et ceux venus pour la premiere fois. */
  patients: { recus: number; visites: number; nouveaux: number; recusAvant: number; visitesAvant: number; nouveauxAvant: number };
  consultations: { cabinet: number; enLigne: number; totalAvant: number };
  /** Aujourd hui, pas sur la periode. null : l etablissement n a pas de lits. */
  lits: { total: number; horsService: number; occupes: number; sejoursEnCours: number } | null;
  /** L argent entre (confirme, hors annulations), comme sur la page Finances. */
  recettes: { encaisseGnf: number; encaisseAvantGnf: number };
  /** Aujourd hui : les demandes de rendez-vous que personne n a encore prises. */
  demandesEnAttente: number;
  serie: PointVisitesView[];
  /** Les actes factures sur la periode, par categorie, en nombre. */
  activite: { categorie: string; nombre: number }[];
  /** Les patients recus, par tranche d age et par sexe. */
  ages: { tranche: TrancheAge; femmes: number; hommes: number }[];
  /** Les patients dont l age ou le sexe n est pas encore renseigne. */
  nonRenseignes: number;
}

// ── Le tableau de bord du directeur, lot 2 : les services (2026-12-14) ───────

/** Ce qui demande l attention du directeur aujourd hui. */
export const ALERTES_TABLEAU_DE_BORD = [
  'LITS_PRESQUE_PLEINS', 'RUPTURES', 'PERIMES', 'DEMANDES_ANCIENNES', 'ECART_CAISSE', 'REMBOURSEMENTS_A_FAIRE',
] as const;
export type AlerteTableauDeBord = (typeof ALERTES_TABLEAU_DE_BORD)[number];

/** GET /admin-structure/tableau-de-bord/services : les services de l etablissement sur une periode. */
export interface ServicesCliniqueView {
  periode: PeriodeFinances;
  dateDebut: HorodatageApi;
  dateFin: HorodatageApi;
  pas: 'HEURE' | 'JOUR' | 'MOIS';
  /** Aujourd hui, toutes periodes confondues. Les plus graves d abord. */
  alertes: { code: AlerteTableauDeBord; nombre: number }[];
  /** null : l etablissement n a pas de lits. */
  hospitalisation: {
    /** Le taux d occupation des lits en service, en %, par tranche. */
    serie: { debut: HorodatageApi; taux: number }[];
    entrees: number;
    sorties: number;
    /** La duree moyenne des sejours finis dans la periode, en jours ; null sans sortie. */
    dureeMoyenneJours: number | null;
  } | null;
  /** Les analyses demandees par les medecins de l etablissement. */
  laboratoire: {
    demandes: number;
    validees: number;
    /** Entre la demande et le resultat valide, en heures ; null sans resultat. */
    delaiMoyenHeures: number | null;
    serie: { debut: HorodatageApi; nombre: number }[];
    /** Les dix examens les plus demandes. */
    examens: { libelle: string; nombre: number }[];
  };
  /** Aujourd hui. null : l etablissement n a pas de stock interne. */
  stock: { produits: number; ruptures: number; sousSeuil: number; perimes: number; bientotPerimes: number; valeurGnf: number } | null;
  rendezVous: {
    /** Les demandes recues dans la periode, selon ce qu elles sont devenues. */
    demandes: { recues: number; acceptees: number; refusees: number; enAttente: number; annulees: number };
    /** Les rendez-vous prevus dans la periode. */
    venus: number;
    absents: number;
    annules: number;
    aVenir: number;
  };
  teleconsultation: {
    faites: number;
    interrompues: number;
    annulees: number;
    remboursements: { nombre: number; montantGnf: number };
  };
}

// ── Le tableau de bord du directeur, lot 3 : l equipe et l argent (2026-12-14) ──

/** GET /admin-structure/tableau-de-bord/details : l affluence, l origine des patients, l equipe, l argent. */
export interface DetailsCliniqueView {
  periode: PeriodeFinances;
  dateDebut: HorodatageApi;
  dateFin: HorodatageApi;
  pas: 'HEURE' | 'JOUR' | 'MOIS';
  /** Les visites par jour de la semaine (0 = lundi) et par heure (0 a 23), a l heure de Conakry. */
  affluence: number[][];
  /** D ou viennent les patients recus : les dix communes les plus representees. */
  communes: { commune: string; nombre: number }[];
  autresCommunes: number;
  communeInconnue: number;
  /** Les consultations de chaque medecin de l etablissement, les plus nombreuses d abord. */
  medecins: { nom: string; consultations: number; enLigne: number }[];
  /** Les consultations sans medecin designe. */
  sansMedecin: number;
  /** Les demandes de rendez-vous traitees dans la periode, et le temps mis a repondre. */
  accueil: { traitees: number; delaiMoyenHeures: number | null; dansLes24h: number };
  argent: {
    serie: { debut: HorodatageApi; encaisseGnf: number }[];
    /** Les factures de la periode : qui paie quoi. */
    factureGnf: number;
    remisesGnf: number;
    payePatientsGnf: number;
    partAssureursGnf: number;
    resteGnf: number;
    /** Tout ce qui reste du aujourd hui, toutes periodes confondues. */
    impayes: { nombreFactures: number; montantGnf: number };
  };
}

export interface DefinirPositionDto {
  latitude: number | null;
  longitude: number | null;
}

export interface HorairesOfficineView {
  horaires: HorairesView | null;
  etat: EtatOuvertureView;
}

/** Ce que le titulaire enregistre : sept jours, un creneau ou rien. */
export interface DefinirHorairesDto {
  horaires: HorairesView;
}

// ── L'acces d'un medecin a l'historique du patient ──────────────────
//
// Le medecin soigne la visite qu'il recoit sans rien demander. L'historique,
// au-dela de cette visite, suit l'accord du patient : demande a la prise du
// rendez-vous, valable jusqu'a la cloture de l'episode plus trente jours,
// retirable a tout moment.

/** `EXPIREE` est calcule : un accord dont l'episode est clos depuis trente jours. */
export type StatutAutorisationAcces = 'DEMANDEE' | 'ACCORDEE' | 'REFUSEE' | 'RETIREE' | 'EXPIREE';

/** Une demande ou un accord, vu par le patient. */
/**
 * Les parties de l'historique qu'un patient partage avec un medecin
 * (EF-02-05, 2026-11-28). Dans l'ordre ou l'ecran les presente.
 */
export const PARTIES_DOSSIER = ['FICHE', 'CONSULTATIONS', 'TRAITEMENTS', 'RESULTATS', 'VACCINATIONS'] as const;
export type PartieDossier = (typeof PARTIES_DOSSIER)[number];

export interface AutorisationAccesDossierView {
  id: string;
  statut: StatutAutorisationAcces;
  /** Ce que le patient partage avec ce medecin : tout, par defaut. */
  parties: PartieDossier[];
  medecin: string;
  structure: string | null;
  rendezVousLe: HorodatageApi | null;
  demandeeLe: HorodatageApi;
  decideeLe: HorodatageApi | null;
  retireeLe: HorodatageApi | null;
  /** Connue une fois l'episode clos ; `null` tant qu'il court. */
  expireLe: HorodatageApi | null;
}

/** Ou en est l'acces de ce medecin a l'historique de ce patient. */
export interface EtatAccesDossierView {
  etat: StatutAutorisationAcces | 'AUCUNE';
  expireLe: HorodatageApi | null;
  /** Une demande sans reponse, pas relancee depuis vingt-quatre heures. */
  peutRelancer: boolean;
  brisDeGlaceJusquau: HorodatageApi | null;
  peutLire: boolean;
  /** Ce que le medecin peut lire : tout sous bris de glace, rien sans accord. */
  parties: PartieDossier[];
}

export interface HistoriqueConsultationView {
  id: string;
  date: HorodatageApi;
  /** Null quand le patient ne partage pas ses consultations (seulement ses traitements). */
  motif: string | null;
  structure: string | null;
  medecin: string | null;
  diagnostics: string[];
  traitements: {
    produit: string;
    posologie: string;
    frequence: string;
    dureeJours: number;
    quantite: number;
  }[];
}

/** L'historique du patient, pour le medecin qu'il a autorise. */
export interface HistoriquePatientView {
  patient: {
    prenom: string;
    nom: string;
    dateNaissance: HorodatageApi;
    sexe: string;
    groupeSanguin: string | null;
    allergies: string[];
    maladiesChroniques: string[];
  };
  consultations: HistoriqueConsultationView[];
  vaccinations: { vaccin: string; le: HorodatageApi; prochaineDose: HorodatageApi | null }[];
  examensSuivis: ExamenSuiviView[];
  /**
   * Ce que le patient a partage. Une partie absente est **non partagee**, pas
   * vide : l'ecran le dit, au lieu de laisser croire « aucune allergie ».
   */
  partiesPartagees: PartieDossier[];
}

// ── Les couleurs de l'interface, par structure ──────────────────────
//
// Une liste fermee de palettes, et non un nuancier libre : chacune est
// construite et verifiee pour que les textes restent lisibles, en clair comme
// en sombre (contraste WCAG AA). Pas de rouge ni d'orange : ce sont les
// couleurs du danger et de l'avertissement.

export const PALETTES_STRUCTURE = ['EMERAUDE', 'OCEAN', 'INDIGO', 'SARCELLE', 'AMETHYSTE', 'ARDOISE'] as const;
export type PaletteStructure = (typeof PALETTES_STRUCTURE)[number];
/** La palette de qui n'en a pas choisi : le vert d'origine. */
export const PALETTE_PAR_DEFAUT: PaletteStructure = 'EMERAUDE';

/** Ce que voit l'ecran « Apparence » : la palette, et qui peut la changer. */
export interface ApparenceStructureView {
  palette: PaletteStructure;
  /** Le logo de la structure (/uploads/structures/...) ; vide : son monogramme. */
  logoUrl: string;
  nomStructure: string;
  typeStructure: TypeStructure;
  /** Seul le responsable choisit : administrateur, titulaire ou assureur. */
  peutModifier: boolean;
}

export interface ChangerPaletteDto {
  palette: PaletteStructure;
}

/**
 * GET /profil-structure (2026-12-05) : la fiche de sa structure, vue par son
 * responsable (administrateur, titulaire, assureur). Le nom, le type, la
 * prefecture et les numeros officiels se lisent seulement : le nom porte
 * l'agrement, la plateforme seule le change.
 */
export interface ProfilStructureView {
  nom: string;
  type: TypeStructure;
  prefecture: string;
  commune: string | null;
  quartier: string | null;
  adresse: string | null;
  telephone: string | null;
  telephone2: string | null;
  /**
   * 2026-12-12 : le numero d'urgence, joignable 24 h/24 (structures de soins
   * seulement). Montre au patient de la structure qui signale un signe
   * d'urgence avant une consultation en ligne.
   */
  telephoneUrgence: string | null;
  email: string | null;
  /** Le logo (/uploads/structures/...) ; vide : son monogramme. */
  logoUrl: string;
  rccm: string | null;
  numeroAgrementCreation: string | null;
  numeroAgrementExploitation: string | null;
}

/** PUT /profil-structure : ce que le responsable change. Nul ou vide : effacer. */
export interface ModifierProfilStructureDto {
  telephone?: string | null;
  telephone2?: string | null;
  /** Structures de soins seulement. */
  telephoneUrgence?: string | null;
  email?: string | null;
  adresse?: string | null;
  quartier?: string | null;
  commune?: string | null;
}

// ── Les images des pages publiques ───────────────────────────────────
//
// Des emplacements fixes, ceux que la mise en page prevoit : la photo de la
// page d'accueil, celle des ecrans de connexion, et une par etape de « Comment
// ca marche ». Le super-admin remplace l'image d'un emplacement ; il ne cree
// pas d'emplacement, la mise en page ne bouge pas.

export const EMPLACEMENTS_VISUELS = [
  'ACCUEIL', 'CONNEXION',
  'ETAPE_1', 'ETAPE_2', 'ETAPE_3', 'ETAPE_4', 'ETAPE_5', 'ETAPE_6', 'ETAPE_7',
] as const;
export type EmplacementVisuel = (typeof EMPLACEMENTS_VISUELS)[number];

/**
 * L'image d'un emplacement. Chemins vides : l'image d'origine (ou l'icone,
 * pour une etape qui n'en a pas).
 */
export interface VisuelPublicView {
  /** La version large, en WebP (/uploads/visuels/...). */
  url: string;
  /** La version pour petits ecrans, du meme fichier source. */
  urlPetite: string;
  /** Ce que montre l'image, pour qui ne la voit pas. Vide : la description d'origine. */
  description: string;
}

export type ParametresVisuelsView = Record<EmplacementVisuel, VisuelPublicView>;

/** GET /parametres/publics : l'identite, et les images des pages publiques. */
export interface ParametresPublicsView extends IdentitePlateformeView {
  visuels: ParametresVisuelsView;
  /** Les textes des ecrans changes par le super-admin (2026-12-12). */
  textes: TextesSiteView;
  /** La cle de site Google reCAPTCHA (publique) ; `null` : pas de case « Je ne suis pas un robot ». */
  recaptchaCleSite: string | null;
}

/** Par langue : le nom du texte, et le texte a afficher a la place de celui d'origine. */
export type TextesSiteView = Record<'fr' | 'en', Record<string, string>>;

/** Une version d'un texte d'ecran, pour l'ecran du super-admin. */
export interface TexteSiteVersionView {
  cle: string;
  langue: 'fr' | 'en';
  version: number;
  /** `null` : cette version a remis le texte d'origine. */
  valeur: string | null;
  /** Le texte d'origine au moment de la publication. */
  origine: string;
  publieLe: string;
  /** Le nom de qui a publie ; `null` si le compte n'existe plus. */
  publiePar: string | null;
}

export interface PublierTexteSiteDto {
  cle: string;
  langue: 'fr' | 'en';
  /** `null` : remettre le texte d'origine. */
  valeur: string | null;
  /** Le texte d'origine que l'ecran a montre. */
  origine: string;
}

export interface DecrireVisuelDto {
  description: string;
}

/** La structure affichee en tete de l'interface, a la place de la plateforme. */
export interface StructureEspaceView {
  id: string;
  nom: string;
  type: TypeStructure;
  /** Vide : l'interface affiche son monogramme (les initiales). */
  logoUrl: string;
}

// ── Le personnel d'une structure ─────────────────────────────────────
//
// Le role dit ce qu'un compte peut faire ; la specialite dit le metier d'un
// medecin. Un chirurgien-dentiste ou un pediatre ont les ecrans du medecin,
// et l'accueil les reconnait a leur specialite pour orienter un patient.

export const SPECIALITES_MEDICALES = [
  'MEDECINE_GENERALE', 'DENTAIRE', 'PEDIATRIE', 'GYNECO_OBSTETRIQUE', 'CHIRURGIE_GENERALE',
  'CARDIOLOGIE', 'MEDECINE_INTERNE', 'ORL', 'OPHTALMOLOGIE', 'DERMATOLOGIE', 'PSYCHIATRIE',
  'NEUROLOGIE', 'RADIOLOGIE', 'ANESTHESIE_REANIMATION', 'TRAUMATO_ORTHOPEDIE', 'UROLOGIE',
  'GASTRO_ENTEROLOGIE', 'PNEUMOLOGIE', 'NEPHROLOGIE', 'ENDOCRINOLOGIE', 'INFECTIOLOGIE', 'URGENCES',
] as const;
export type SpecialiteMedicale = (typeof SPECIALITES_MEDICALES)[number];

/** Les roles qu'un administrateur de structure cree, selon ce que fait sa structure. */
export type RoleAgentStructure = 'ASC' | 'ASC_SUPERVISOR' | 'MEDECIN' | 'SAGE_FEMME' | 'INFIRMIER' | 'AGENT_ACCUEIL' | 'CAISSIER' | 'TECHNICIEN_LABO';

// ─── L'infirmier ──────────────────────────────────────────────────────────────

/** Les constantes d'un passage de l'infirmier : chacune facultative. */
export interface ConstantesSoinView {
  temperature: number | null;
  tensionSystolique: number | null;
  tensionDiastolique: number | null;
  frequenceCardiaque: number | null;
  frequenceRespiratoire: number | null;
  spo2: number | null;
  poidsKg: number | null;
  glycemie: number | null;
}

/** Un passage de l'infirmier aupres du patient. */
export interface SoinInfirmierView {
  id: string;
  creeLe: HorodatageApi;
  note: string | null;
  constantes: ConstantesSoinView;
  /** Prenom et nom de l'infirmier. */
  auteur: string;
}

/** POST /infirmier/visites/:id/soins — au moins une constante ou une note. */
export type CreerSoinInfirmierDto = Partial<Record<keyof ConstantesSoinView, number>> & { note?: string };

/** GET /infirmier/patients — un patient en visite dans la structure. */
export interface PatientEnVisiteView {
  idEpisode: string;
  numero: string;
  motif: string;
  service: string | null;
  statut: string;
  ouvertLe: HorodatageApi;
  patient: { id: string; prenom: string; nom: string; dateNaissance: HorodatageApi; sexe: string };
  /** « Dr Bah », ou le nom seul d'une sage-femme ; nul si personne n'est designe. */
  responsable: string | null;
  dernierSoinLe: HorodatageApi | null;
  nombreSoins: number;
}

/** GET /infirmier/visites/:id — ce qu'il faut pour soigner pendant la visite. */
export interface DossierVisiteInfirmierView {
  idEpisode: string;
  numero: string;
  motif: string;
  service: string | null;
  statut: string;
  ouvertLe: HorodatageApi;
  responsable: string | null;
  patient: {
    id: string; prenom: string; nom: string; dateNaissance: HorodatageApi; sexe: string;
    groupeSanguin: string | null; allergies: string[]; maladiesChroniques: string[];
  };
  /** Les lignes prescrites pendant cette visite : ce qu'il administre. */
  prescriptions: { produit: string; posologie: string; frequence: string | null; dureeJours: number | null; prescritLe: HorodatageApi }[];
  vaccinations: { id: string; vaccin: string; administreLe: HorodatageApi; rappelLe: HorodatageApi | null }[];
  soins: SoinInfirmierView[];
}

/** PUT /admin-structure/agents/:id/profil — le metier d'un medecin. */
export interface ModifierProfilAgentDto {
  specialite?: SpecialiteMedicale;
  /** Le service du medecin ; `null` le detache. */
  idService?: string | null;
  /** Vide : efface. Le changer retire la verification du registre. */
  numeroOrdre?: string | null;
}

/** POST /admin-structure/agents/:id/mot-de-passe — affiche une fois. */
export interface ReinitialisationMotDePasseView {
  motDePasseTemporaire: string;
  /** L'adresse a laquelle il a aussi ete envoye, s'il y en a une. */
  emailEnvoye: string | null;
}

// ── Les services d'un etablissement ──────────────────────────────────

/** Un service : Urgences, Maternite... Ferme, il n'est plus propose a l'accueil. */
export interface ServiceHospitalierView {
  id: string;
  nom: string;
  actif: boolean;
  /** Les medecins qui y sont rattaches. */
  nbMedecins: number;
}

export interface CreerServiceDto {
  nom: string;
}

export interface ModifierServiceDto {
  nom?: string;
  actif?: boolean;
}

// ── P9 : le registre des envois (SMS et courriels) ───────────────────

export type CanalEnvoi = 'SMS' | 'EMAIL';
export type StatutEnvoi = 'ENVOYE' | 'ECHEC' | 'ABANDONNE';

/**
 * Un message sorti de la plateforme, vu par l'administration.
 *
 * Le contenu n'y figure pas : seul le sujet d'un courriel, ou le texte d'un
 * SMS encore a renvoyer. Un message sensible n'a jamais de contenu.
 */
export interface EnvoiSortantView {
  id: string;
  canal: CanalEnvoi;
  destinataire: string;
  /** Le sujet d'un courriel, ou le texte d'un SMS en attente de renvoi. */
  apercu: string | null;
  sensible: boolean;
  statut: StatutEnvoi;
  tentatives: number;
  derniereErreur: string | null;
  prochaineTentativeLe: string | null;
  envoyeLe: string | null;
  creeLe: string;
  /** Faux pour un message sensible, ou deja parti. */
  renvoyable: boolean;
}

export interface PageEnvoisView {
  envois: EnvoiSortantView[];
  meta: PaginationMeta;
  /** Sur les 7 derniers jours, tous canaux confondus. */
  compteurs: Record<StatutEnvoi, number>;
}

export interface FiltreEnvoisDto {
  statut?: StatutEnvoi;
  canal?: CanalEnvoi;
  page?: number;
  limit?: number;
}

// ── Les messages du formulaire de contact ────────────────────────────

/** Ce que le visiteur envoie depuis la page d'accueil. */
export interface EnvoyerMessageContactDto {
  nom: string;
  email: string;
  sujet?: string;
  message: string;
  /** Champ piege, invisible : un humain le laisse vide. */
  site?: string;
}

export type FiltreMessagesContact = 'NON_LUS' | 'TOUS' | 'ARCHIVES';

export interface MessageContactView {
  id: string;
  nom: string;
  email: string;
  sujet: string | null;
  message: string;
  luLe: string | null;
  archiveLe: string | null;
  creeLe: string;
}

export interface PageMessagesContactView {
  messages: MessageContactView[];
  meta: PaginationMeta;
  /** Les non lus hors archives, quel que soit le filtre. */
  nonLus: number;
}

export interface ModifierMessageContactDto {
  lu?: boolean;
  archive?: boolean;
}

// ── P9 : mes notifications ───────────────────────────────────────────

export type LangueNotification = 'fr' | 'en';

/**
 * Les choix de la personne. Les notifications dans l'application ne se
 * coupent pas ; la securite (codes, mot de passe, changement de numero) et
 * les alertes critiques partent quoi qu'il arrive.
 */
export interface PreferencesNotificationView {
  sms: boolean;
  email: boolean;
  langue: LangueNotification;
  /** Le numero qui recoit les SMS, masque. */
  telephoneMasque: string;
  /** L'adresse qui recoit les courriels, ou rien si le compte n'en a pas. */
  emailMasque: string | null;
}

export interface ModifierPreferencesNotificationDto {
  sms?: boolean;
  email?: boolean;
  langue?: LangueNotification;
}

// ── La lecture d'une facture fournisseur (approvisionnement) ─────────

/** Qui a lu la facture : la lecture locale du serveur, ou l'IA quand elle est configuree. */
export type MoteurLectureFacture = 'LOCAL' | 'IA';

/** Ce qu'une ligne lue demande de verifier avant d'entrer en stock. */
export type DouteLigneFacture = 'PRODUIT' | 'QUANTITE' | 'PRIX' | 'PEREMPTION';

/** Ce que la lecture n'a pas pu faire, a dire au pharmacien. */
export type AvertissementLectureFacture =
  | 'AUCUNE_LIGNE'
  | 'PDF_ILLISIBLE'
  | 'IA_INDISPONIBLE'
  | 'ENTETE_INCOMPLET';

export interface LigneFactureLueView {
  /** Le texte de la ligne tel qu'il a ete lu, pour que le pharmacien compare. */
  libelleLu: string;
  /** Le produit du catalogue rapproche, ou rien. */
  idMedicament: string | null;
  quantite: number | null;
  numeroLot: string | null;
  /** AAAA-MM-JJ. */
  datePeremption: string | null;
  prixAchatGnf: number | null;
  doutes: DouteLigneFacture[];
}

/**
 * Une facture lue. **Rien n'entre en stock a ce stade** : l'ecran remplit le
 * formulaire, le pharmacien relit et enregistre.
 */
export interface LectureFactureView {
  moteur: MoteurLectureFacture;
  fournisseur: string | null;
  numeroFacture: string | null;
  /** AAAA-MM-JJ. */
  dateFacture: string | null;
  lignes: LigneFactureLueView[];
  /** La reference de la facture gardee comme justificatif, a renvoyer a l'enregistrement. */
  justificatif: string;
  avertissements: AvertissementLectureFacture[];
}

// ── Le catalogue national des medicaments ────────────────────────────

/** L'etat du catalogue national, avant et apres un import. */
export interface EtatCatalogueView {
  /** Les produits du catalogue national (hors articles propres aux officines). */
  nationaux: number;
  medicaments: number;
  avecAmm: number;
  essentiels: number;
  reglementes: number;
}

// ── Les demandes d'ajout au catalogue national ───────────────────────

export type StatutDemandeProduit = 'EN_ATTENTE' | 'ACCEPTEE' | 'REFUSEE';

/** Ce que la pharmacie decrit du medicament qui manque au catalogue. */
export interface CreerDemandeProduitDto {
  libelle: string;
  dci: string;
  forme: string;
  dosage: string;
  nomCommercial?: string;
  numeroAmm?: string;
  laboratoire?: string;
  commentaire?: string;
}

/** Un produit du catalogue qui ressemble a la demande : un doublon possible. */
export interface SuggestionProduitView {
  id: string;
  libelle: string;
  dci: string | null;
  forme: string | null;
  dosage: string | null;
  numeroAmm: string | null;
  /** De 0 a 1. */
  ressemblance: number;
  /** Le meme numero d'AMM : c'est le meme produit. */
  memeAmm: boolean;
}

// ─── Changement de nom d'une structure (2026-12-31) ──────────────────────────

/** Pourquoi la structure veut changer de nom. */
export type ObjectifChangementNom = 'PHASE_TEST' | 'ERREUR_NOM' | 'CHANGEMENT_OFFICIEL' | 'AUTRE';
export const OBJECTIFS_CHANGEMENT_NOM: readonly ObjectifChangementNom[] = ['PHASE_TEST', 'ERREUR_NOM', 'CHANGEMENT_OFFICIEL', 'AUTRE'];

/** `DIRECTE` : le super admin a renomme lui-meme, sans demande. */
export type StatutDemandeNom = 'EN_ATTENTE' | 'ACCEPTEE' | 'REFUSEE' | 'DIRECTE';

export interface DemandeNomView {
  id: string;
  ancienNom: string;
  nomDemande: string;
  /** Le nom donne a la structure : celui demande, corrige au besoin. */
  nomRetenu: string | null;
  objectif: ObjectifChangementNom;
  explication: string;
  statut: StatutDemandeNom;
  motifRefus: string | null;
  creeLe: string;
  traiteeLe: string | null;
  /** Pour le super admin seulement. */
  structure?: { id: string; nom: string; type: string };
  demandeur?: { prenom: string; nom: string };
  traitePar?: { prenom: string; nom: string } | null;
}

export interface CreerDemandeNomDto {
  nomDemande: string;
  objectif: ObjectifChangementNom;
  explication: string;
}

/** Valider, en corrigeant au besoin le nom demande. */
export interface AccepterDemandeNomDto {
  nomRetenu?: string;
}

/** Le super admin renomme directement une structure. */
export interface RenommerStructureDto {
  nom: string;
  objectif: ObjectifChangementNom;
  explication: string;
}

export interface DemandeProduitView {
  id: string;
  numero: string;
  libelle: string;
  dci: string;
  forme: string;
  dosage: string;
  nomCommercial: string | null;
  numeroAmm: string | null;
  laboratoire: string | null;
  commentaire: string | null;
  statut: StatutDemandeProduit;
  motifRefus: string | null;
  creeLe: string;
  traiteLe: string | null;
  /** Le produit du catalogue auquel la demande a abouti. */
  medicament: { id: string; libelle: string } | null;
  /** Pour le super admin : qui demande. */
  structure?: { id: string; nom: string };
  demandeur?: { prenom: string; nom: string };
  /** Pour le super admin : les produits deja au catalogue qui y ressemblent. */
  suggestions?: SuggestionProduitView[];
}

/**
 * Accepter une demande : soit le medicament entre au catalogue (champs
 * corriges au besoin), soit la demande est rattachee a un produit deja la.
 */
export interface AccepterDemandeProduitDto {
  idMedicamentExistant?: string;
  libelle?: string;
  dci?: string;
  forme?: string;
  dosage?: string;
  nomCommercial?: string;
  numeroAmm?: string;
  classeTherapeutique?: string;
  prixUnitaireGnf?: number;
  listeEssentielle?: boolean;
  estReglemente?: boolean;
}

export interface RefuserDemandeProduitDto {
  motif: string;
}

// --- L'assistant IA (decision du 2026-11-22) ---------------------------------
//
// Ouvert a tous les comptes. Il aide a utiliser la plateforme ; il ne lit
// aucun dossier et ne donne aucun avis medical. La conversation vit dans
// l'ecran : le serveur ne la garde pas, il ne compte que les questions.

/** Ce que l'ecran doit savoir pour montrer, ou non, l'assistant. */
export interface EtatAssistantView {
  /** Faux sans cle d'IA configuree : l'assistant n'apparait pas. */
  disponible: boolean;
  /** Les questions qu'il reste a poser aujourd'hui. */
  restantes: number;
  limiteParJour: number;
}

export interface MessageAssistant {
  role: 'user' | 'assistant';
  contenu: string;
}

/** La conversation entiere, renvoyee a chaque question : le serveur n'en garde rien. */
export interface QuestionAssistantDto {
  messages: MessageAssistant[];
  /** La langue de l'ecran : celle des menus que l'assistant nomme. */
  langue?: 'fr' | 'en';
}

export interface ReponseAssistantView {
  reponse: string;
  restantes: number;
}

// --- V2 : les trois espaces (docs/V2-TROIS-ESPACES.md) -----------------------
//
// Un compte n'appartient qu'a un espace : il ne se connecte que la. La meme
// table sert a l'ecran (qui refuse un compte hors de son espace) et a l'API
// (qui refuse sa connexion et ses demandes depuis un autre espace).

export type EspacePlateforme = 'front' | 'pro' | 'admin';

export const ESPACE_DU_ROLE: Readonly<Record<Role, EspacePlateforme>> = {
  PATIENT: 'front',
  ASC: 'pro',
  ASC_SUPERVISOR: 'pro',
  MEDECIN: 'pro',
  SAGE_FEMME: 'pro',
  INFIRMIER: 'pro',
  PHARMACIEN: 'pro',
  AGENT_ACCUEIL: 'pro',
  CAISSIER: 'pro',
  TECHNICIEN_LABO: 'pro',
  ASSUREUR: 'pro',
  LIVREUR: 'pro',
  ADMIN_STRUCTURE: 'pro',
  ADMIN_REGIONAL: 'admin',
  ADMIN_NATIONAL: 'admin',
  SUPER_ADMIN: 'admin',
};

/** Les roles d'un espace, dans l'ordre de la table. */
export function rolesDeLEspace(espace: EspacePlateforme): Role[] {
  return (Object.keys(ESPACE_DU_ROLE) as Role[]).filter((r) => ESPACE_DU_ROLE[r] === espace);
}

// --- Bon de remise d'une livraison (EF-10-06, 2026-11-30) -------------------

/** POST /courses/:id/bon-de-remise : ce que la pharmacie imprime. Le code n'est rendu qu'ici. */
export interface BonDeRemiseView {
  idCourse: string;
  numeroCommande: string;
  /** Le prenom seul : le papier voyage a moto, et peut se perdre. */
  prenomClient: string;
  nombreArticles: number;
  /** Le contenu du QR code : un lien vers la plateforme, porteur d'un jeton a usage unique. */
  lien: string;
  /** Six chiffres, a taper si l'appareil photo ne marche pas. */
  code: string;
}

/** POST /courses/reception : par le QR code (jeton), ou par le code avec la course. */
export interface ConfirmerReceptionDto {
  jeton?: string;
  idCourse?: string;
  code?: string;
  resultat: 'TOUT_RECU' | 'PROBLEME';
  /** Exige pour un probleme : ce qui manque, ou ce qui est abime. */
  detail?: string;
}

export interface ReceptionView {
  idCourse: string;
  statut: 'LIVREE' | 'EN_COURS';
  numeroCommande: string;
  dejaConfirmee?: boolean;
  problemeSignale?: boolean;
}

/**
 * EF-10-09 : les regles de l'heure de livraison, les memes a l'ecran et au
 * serveur. Les heures sont celles de Conakry, qui vit en UTC toute l'annee.
 */
export const CRENEAU_LIVRAISON = {
  pasMinutes: 15,
  debut: '07:00',
  fin: '21:00',
  delaiMinimumMinutes: 60,
  joursMaximum: 7,
} as const;

/** POST /commandes/:id/mode-remise. L'heure est exigee pour une livraison. */
export interface ChoisirModeRemiseDto {
  mode: ModeRemise;
  livraisonSouhaiteeA?: string;
}

/** POST /courses/:id/position, par le livreur pendant la livraison (EF-10-10). */
export interface PositionLivreurDto {
  latitude: number;
  longitude: number;
}

/**
 * GET /courses/:id/suivi, pour le patient (EF-10-10). La position du livreur
 * n'est donnee que pendant la livraison, et si elle date de moins de dix
 * minutes.
 */
export interface SuiviTrajetView {
  idCourse: string;
  statut: StatutCourse;
  livreur: { prenom: string } | null;
  position: { latitude: number; longitude: number; le: HorodatageApi } | null;
  pharmacie: { nom: string; latitude: number; longitude: number } | null;
  destination: { latitude: number; longitude: number } | null;
  livraisonSouhaiteeA: HorodatageApi | null;
}

// ── Les pages ouvertes par un QR code (2026-12-04) ────────────────────
// Un QR scanne par n'importe quel telephone ouvre /q/<type>/<code>. Sans
// connexion, la page ne dit que « authentique et valide » : jamais un nom,
// une donnee medicale, un taux ni une adresse.
export const TYPES_QR_PUBLIC = ['patient', 'carte', 'livreur', 'structure'] as const;
export type TypeQrPublic = (typeof TYPES_QR_PUBLIC)[number];

export interface VerificationQrView {
  type: TypeQrPublic;
  /** Le code existe sur la plateforme. */
  reconnu: boolean;
  /** Compte actif, ou carte qui couvre aujourd'hui. */
  valide: boolean;
  /** Carte : ACTIF, SUSPENDU, RESILIE ou EXPIRE ; sinon null. */
  statut: string | null;
  /** Carte : la fin de la couverture, si elle en a une. */
  dateFin: HorodatageApi | null;
}

// ── La releve des equipes de soins (lot 8b, 2026-12-04) ─────────────────
export const EQUIPES_SOINS = ['JOUR', 'NUIT'] as const;
export type EquipeSoins = (typeof EQUIPES_SOINS)[number];

export interface GardeView {
  equipe: EquipeSoins;
  debut: HorodatageApi;
  fin: HorodatageApi;
}

export interface EquipesSoinsView {
  /** Heure de debut de l'equipe de jour, puis de nuit (0 a 23). */
  debutJour: number;
  debutNuit: number;
  actuelle: GardeView;
  precedente: GardeView;
}

export interface EquipesSoinsDto {
  debutJour: number;
  debutNuit: number;
}

/**
 * Les equipes d'une pharmacie (2026-12-05). Le titulaire regle les heures,
 * que sa pharmacie soit independante ou rattachee a une clinique (2026-12-13) ;
 * l'administrateur de la clinique les lit seulement.
 */
export interface EquipesOfficineView extends EquipesSoinsView {
  modifiable: boolean;
}

/**
 * Lot B des parametres (2026-12-15) : les seuils du stock d'une pharmacie.
 * Le titulaire les fixe ; son equipe les lit (la page des peremptions part
 * du delai de l'officine).
 */
export interface SeuilsStockView {
  /** Le seuil d'alerte donne a un produit qui entre au stock. */
  seuilAlerteDefaut: number;
  /** Un lot est signale a moins de ce nombre de jours de sa peremption. */
  delaiPeremptionJours: number;
  /** La marge appliquee au prix national quand un produit entre au stock sans marge saisie, en %. */
  margeDefautPct: number;
  /** Les produits de l'officine, pour dire ce que « appliquer a tous » touchera. */
  nbProduits: number;
  modifiable: boolean;
}

/**
 * Lot B des parametres (2026-12-15) : ce que la structure recoit par courriel.
 * Par courriel seulement ; jamais le contenu d'un message ni d'un dossier.
 */
export const EVENEMENTS_NOTIFICATION_STRUCTURE = ['messagesPublic', 'demandesRendezVous', 'ecartsCaisse', 'resumeStock'] as const;
export type EvenementNotificationStructure = (typeof EVENEMENTS_NOTIFICATION_STRUCTURE)[number];

export interface NotificationsStructureView {
  /** Ce que cette structure peut recevoir, selon son type. */
  evenements: EvenementNotificationStructure[];
  valeurs: Record<EvenementNotificationStructure, boolean>;
  /** Ou partent les courriels. */
  destinataires: string[];
  /** Vrai : l'adresse de contact de la structure ; faux : celle de ses responsables. */
  versContact: boolean;
}

export type NotificationsStructureDto = Partial<Record<EvenementNotificationStructure, boolean>>;

/**
 * Lot C des parametres (2026-12-15) : les rubriques que le responsable d'une
 * structure peut telecharger en CSV. Aucune ne porte de contenu medical.
 */
export const RUBRIQUES_EXPORT_STRUCTURE = ['personnel', 'tarifs', 'caisse', 'connexions', 'stock', 'lots'] as const;
export type RubriqueExportStructure = (typeof RUBRIQUES_EXPORT_STRUCTURE)[number];

/** Lot C des parametres (2026-12-15) : les deux mentions de l'en-tete des documents. */
export interface EnteteDocumentsDto {
  /** Sous le nom : numero d'agrement, specialite. `null` : aucune. */
  ligneSousNom: string | null;
  /** En pied de page, avant la ligne de verification : horaires. `null` : aucune. */
  mentionPied: string | null;
}

export interface EnteteDocumentsView extends EnteteDocumentsDto {
  /** L'en-tete tel que les documents l'impriment. */
  apercu: {
    nom: string;
    logoUrl: string;
    telephone: string;
    emailContact: string;
    copyright: string;
    ligneEntete?: string;
  };
}

export interface RubriquesExportView {
  rubriques: RubriqueExportStructure[];
  /** Au-dela, l'export est refuse : resserrer la periode. */
  maxLignes: number;
}

export interface SeuilsStockDto {
  seuilAlerteDefaut: number;
  delaiPeremptionJours: number;
  /** 2026-12-26 : la marge par defaut de l'officine, en %. Absente : inchangee. */
  margeDefautPct?: number;
  /** Vrai : le seuil s'applique aussi aux produits deja au stock. */
  appliquerAuxProduits?: boolean;
}

/** null : l'agent travaille dans les deux equipes. */
export interface EquipeAgentDto {
  equipe: EquipeSoins | null;
}

/** Une pharmacie rattachee a la clinique, dans la liste des finances (2026-12-13). */
export interface PharmacieRattacheeView {
  id: string;
  nom: string;
}

/**
 * L'activite d'une pharmacie rattachee, vue par l'administrateur de sa
 * clinique (2026-12-05), ou par le metier qui a la delegation Finances
 * (2026-12-13). Des totaux seulement : jamais le detail d'une vente,
 * ni les ordonnances, ni les clients ; du personnel, le nom, le poste et
 * l'etat du compte, sans telephone ni adresse.
 */
export interface ActivitePharmacieView {
  pharmacie: { id: string; nom: string };
  periode: PeriodeFinances;
  dateDebut: HorodatageApi;
  dateFin: HorodatageApi;
  /** Net des annulations et des remboursements. */
  chiffreAffairesGnf: number;
  montantRembourseGnf: number;
  nombreVentesPayees: number;
  nombreVentesAnnulees: number;
  encaissementsParMode: { modePaiement: ModePaiement; montantGnf: number; nombre: number }[];
  parEquipe: { equipe: EquipeSoins; chiffreAffairesGnf: number; nombreVentesPayees: number }[];
  personnel: {
    id: string;
    prenom: string;
    nom: string;
    roleOfficine: RoleOfficine | null;
    /** null : les deux equipes. */
    equipe: EquipeSoins | null;
    estActif: boolean;
  }[];
  /** Produits au seuil d'alerte ou en dessous. */
  nombreRuptures: number;
  /** Lots en stock qui perimeront bientot. */
  lotsAPerimer: number;
}

export interface ReleveView {
  id: string;
  equipe: EquipeSoins;
  debutEquipe: HorodatageApi;
  texte: string;
  auteur: string;
  creeLe: HorodatageApi;
  /** Combien de soignants ont clique « pris connaissance ». */
  lectures: number;
  luParMoi: boolean;
}

/** La releve d'un patient : la garde en cours, et les dernieres releves. */
export interface RelevesSejourView {
  garde: GardeView;
  /** Vrai tant que personne n'a ecrit la releve de la garde en cours. */
  aEcrire: boolean;
  releves: ReleveView[];
}

export interface EcrireReleveDto {
  texte: string;
}

/** Ce que l'equipe qui arrive doit lire : patient par patient. */
export interface ReleveEquipeView {
  idSejour: string;
  patient: { prenom: string; nom: string };
  lit: string | null;
  service: string | null;
  /** La releve de la garde precedente ; null si personne ne l'a ecrite. */
  releve: ReleveView | null;
  /** Les soins de la garde precedente pas faits, ou jamais notes (motif null). */
  nonFaits: { libelle: string; prevueLe: HorodatageApi; motif: string | null }[];
}

// ── Le stock de la clinique (lot 9a, 2026-12-04) ───────────────────────
export interface LotCliniqueView {
  id: string;
  numeroLot: string | null;
  quantite: number;
  datePeremption: HorodatageApi | null;
  prixAchatGnf: number;
  /** Perime, ou perime dans les 30 jours. */
  perime: boolean;
  bientot: boolean;
}

export interface StockCliniqueView {
  id: string;
  idMedicament: string;
  libelle: string;
  dosage: string | null;
  forme: string | null;
  unite: string;
  quantite: number;
  seuilAlerte: number;
  /** Le prix de la clinique ; null : le prix national de reference s'applique. */
  prixVenteGnf: number | null;
  prixReferenceGnf: number;
  alerte: 'RUPTURE' | 'SOUS_SEUIL' | null;
  /** Un lot encore en stock perime ou perime bientot. */
  alertePeremption: 'PERIME' | 'BIENTOT' | null;
  lots: LotCliniqueView[];
}

export interface ReceptionStockDto {
  idMedicament: string;
  quantite: number;
  unite?: string;
  numeroLot?: string;
  datePeremption?: string;
  prixAchatGnf?: number;
}

export interface ReglerStockDto {
  seuilAlerte?: number;
  /** null : revenir au prix national de reference. */
  prixVenteGnf?: number | null;
}

export interface ProduitCatalogueView {
  id: string;
  libelle: string;
  dosage: string | null;
  forme: string | null;
  prixReferenceGnf: number;
}

// ── Le stock au lit du patient (lot 9b, 2026-12-04) ─────────────────────
/** Une prise donnee sans stock : la sortie se fera au retour du stock. */
export interface ARegulariserView {
  id: string;
  libelle: string;
  quantite: number;
  donneLe: HorodatageApi;
  /** Le numero de l'hospitalisation, pas le nom du patient. */
  hospitalisation: string;
  /** Ce qu'il y a en stock maintenant. */
  enStock: number;
}

// ── Messagerie interne d une structure (2026-12-05) ───────────────────────

export type TypeConversation = 'DIRECTE' | 'EQUIPE';

/** Un membre de son equipe (ou de la structure rattachee) a qui ecrire. */
export interface CollegueView {
  id: string;
  prenom: string;
  nom: string;
  photoUrl: string | null;
  role: Role;
  /** Le nom de sa structure : utile entre une clinique et sa pharmacie. */
  structure: string;
}

export interface ConversationView {
  id: string;
  type: TypeConversation;
  /** A deux : l autre personne. Fil d equipe : null. */
  autre: CollegueView | null;
  /** Fil d equipe : le nom de la structure. */
  nomStructure: string;
  /** Lot M6a : `fichier`, le genre du fichier joint, pour ecrire « Photo » quand il n y a pas de texte. */
  dernierMessage: { contenu: string; envoyeLe: HorodatageApi; deMoi: boolean; supprime: boolean; fichier?: GenreFichier | null; appel?: AppelMessageView | null } | null;
  dernierMessageLe: HorodatageApi;
  nonLus: number;
  /** Fil d equipe : le responsable seul. A deux : tant que l autre est la. */
  peutEcrire: boolean;
  /** Lot 5 : a deux, l autre a la plateforme ouverte. Jamais « vu a ». */
  enLigne: boolean;
  /** Lot 5 : fil d equipe, le responsable supprime n importe quel message. */
  jeModere: boolean;
}

/** Lot 5 : ce qu est devenu un message que j ai envoye (les coches). */
export type EtatMessageInterne = 'ENVOYE' | 'RECU' | 'LU';

export interface MessageInterneView {
  id: string;
  idConversation: string;
  /** Vide quand le message est supprime. */
  contenu: string;
  envoyeLe: HorodatageApi;
  expediteur: { id: string; prenom: string; nom: string; photoUrl: string | null; role: Role };
  deMoi: boolean;
  /** Lot 5 : « Ce message a ete supprime ». */
  supprime: boolean;
  /** Lot 5 : les personnes citees par @ (fil d equipe). */
  mentions: { id: string; prenom: string; nom: string }[];
  /** Lot M6a : le fichier joint, s il y en a un (jamais apres suppression). */
  fichier?: FichierMessageView | null;
  /** Lot M7 : la trace d un appel, s il s agit d un appel. */
  appel?: AppelMessageView | null;
}

// ── Lot M7 (2026-12-06) : les appels audio et video ─────────────────────
// A deux, de navigateur a navigateur (WebRTC). Le serveur ne fait que
// passer les messages de mise en relation ; il ne voit ni le son ni
// l image, et rien n est enregistre. Il ne reste dans la conversation que
// « Appel video - 3 min » ou « Appel manque ».

/** Comment un appel s est fini, pour la conversation. */
export type IssueAppel = 'TERMINE' | 'MANQUE';

/** La trace d un appel dans la conversation. */
export interface AppelMessageView {
  video: boolean;
  issue: IssueAppel;
  /** En secondes, pour un appel decroche. */
  duree: number | null;
}

/** Les evenements du socket pour les appels. */
export const EVENEMENTS_APPEL = {
  /** navigateur -> serveur, avec accuse : AppelLanceReponse. */
  lancer: 'appel:lancer',
  /** Lot T4 : navigateur -> serveur, avec accuse : l appel d une seance en ligne. */
  lancerSeance: 'appel:seance:lancer',
  /** serveur -> appele (tous ses onglets). */
  entrant: 'appel:entrant',
  /** navigateur -> serveur : l appele decroche. */
  repondre: 'appel:repondre',
  /** serveur -> appelant : l autre a decroche, il peut faire son offre. */
  accepte: 'appel:accepte',
  /** navigateur -> serveur : l appele refuse. */
  refuser: 'appel:refuser',
  /** navigateur -> serveur : l un ou l autre raccroche (ou l appelant renonce). */
  raccrocher: 'appel:raccrocher',
  /** dans les deux sens : offre, reponse et chemins reseau, passes tels quels a l autre. */
  signal: 'appel:signal',
  /** serveur -> les deux : l appel est fini. */
  fin: 'appel:fin',
} as const;

/** Un appel sonne chez l appele 45 secondes au plus. */
export const SONNERIE_APPEL_MS = 45_000;

export interface AppelEntrantEvent {
  idAppel: string;
  /** Nul pour l appel d une seance en ligne (lot T4). */
  idConversation: string | null;
  /** Lot T4 : la seance en ligne de cet appel. */
  idRendezVous?: string | null;
  video: boolean;
  appelant: { id: string; prenom: string; nom: string; photoUrl: string | null };
}

/** Pourquoi un appel s arrete. */
export type RaisonFinAppel =
  | 'raccroche' | 'refuse' | 'sans_reponse' | 'absent' | 'occupe' | 'ailleurs' | 'coupe';

export interface AppelFinEvent {
  idAppel: string;
  raison: RaisonFinAppel;
}

/** Ce qui passe d un navigateur a l autre pour se trouver. */
export type DonneesSignalAppel =
  | { type: 'offre' | 'reponse'; sdp: string }
  | { type: 'ice'; candidat: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } };

export interface SignalAppelEvent {
  idAppel: string;
  donnees: DonneesSignalAppel;
}

/** L accuse de « appel:lancer ». */
export type AppelLanceReponse =
  | { ok: true; idAppel: string }
  | { ok: false; raison: 'absent' | 'occupe' | 'interdit' | 'relais'; message: string };

/** Les serveurs qui aident deux navigateurs a se joindre (STUN, relais TURN). */
export interface ServeursAppelView {
  iceServers: { urls: string[]; username?: string; credential?: string }[];
}

/** Lot M6a (2026-12-06) : ce qu un fichier joint est, pour l afficher. */
export type GenreFichier = 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' | 'VOCAL';

/** Lot M6a : un fichier joint. Son contenu se lit par GET /messagerie/fichiers/:id. */
export interface FichierMessageView {
  id: string;
  nom: string;
  /** Le type reel, lu dans les octets. */
  type: string;
  genre: GenreFichier;
  /** En octets. */
  taille: number;
  /** Lot M6b : la duree d un vocal, en secondes. */
  duree?: number | null;
}

/** Lot M6a : 25 Mo par fichier, la meme limite des deux cotes. */
export const TAILLE_MAX_FICHIER_MESSAGE = 25 * 1024 * 1024;

/** Lot M6b (2026-12-06) : un message vocal dure 5 minutes au plus. */
export const DUREE_MAX_VOCAL = 5 * 60;

/** Lot M6b : 5 minutes de voix tiennent largement dans 8 Mo, quel que soit le telephone. */
export const TAILLE_MAX_VOCAL = 8 * 1024 * 1024;

/** Lot 5 : un message en direct, avec la page ou il mene et si l on y est cite. */
export interface MessageInterneEvent extends MessageInterneView {
  lien: string | null;
  mentionne: boolean;
}

/**
 * Lot 5 : jusqu ou une personne a recu et lu une conversation. A deux :
 * l autre. Fil d equipe : tous les membres, pour qui y publie seulement.
 */
export interface RepereLectureView {
  id: string;
  prenom: string;
  nom: string;
  photoUrl: string | null;
  role: Role;
  recuJusquA: HorodatageApi | null;
  luJusquA: HorodatageApi | null;
}

/** Lot 5 : evenements en direct de la messagerie. */
export interface EtatConversationEvent {
  idConversation: string;
  idUtilisateur: string;
  recuJusquA: HorodatageApi | null;
  luJusquA: HorodatageApi | null;
}
export interface PresenceEvent {
  idUtilisateur: string;
  enLigne: boolean;
}
export interface EcritureEvent {
  idConversation: string;
  idUtilisateur: string;
  prenom: string;
}
export interface MessageSupprimeEvent {
  idConversation: string;
  idMessage: string;
}

/** Lot 5 : l auteur supprime son message pendant une heure. */
export const DELAI_SUPPRESSION_MESSAGE_MS = 60 * 60 * 1000;

/**
 * Lot 5 : l etat d un message que j ai envoye, d apres les reperes des
 * destinataires. Lu quand tous l ont lu ; recu quand tous l ont recu.
 */
export function etatMessageInterne(envoyeLe: HorodatageApi, reperes: Pick<RepereLectureView, 'recuJusquA' | 'luJusquA'>[]): EtatMessageInterne {
  if (reperes.length === 0) return 'ENVOYE';
  const t = new Date(envoyeLe).getTime();
  const atteint = (d: HorodatageApi | null) => !!d && new Date(d).getTime() >= t;
  if (reperes.every((r) => atteint(r.luJusquA))) return 'LU';
  if (reperes.every((r) => atteint(r.luJusquA) || atteint(r.recuJusquA))) return 'RECU';
  return 'ENVOYE';
}

/** POST /messagerie/conversations : ouvrir (ou retrouver) la conversation avec un collegue. */
export interface OuvrirConversationDto {
  idCollegue: string;
}

/** POST /messagerie/conversations/:id/messages */
export interface EnvoyerMessageInterneDto {
  contenu: string;
}

/** Longueur maximale d un message. */
export const MESSAGE_INTERNE_LONGUEUR_MAX = 4000;

// ── La boite de la structure (messagerie, lot 3, 2026-12-05) ──────────────
//
// Un visiteur sans compte ecrit a une structure depuis la carte ou son QR
// code. Le responsable, ou le metier a qui il a confie la boite, lit et
// repond : la reponse part par courriel au visiteur.

/** Longueurs maximales du formulaire public et de la reponse. */
export const MESSAGE_STRUCTURE_LONGUEUR_MAX = 3000;

/** GET /boite-structure/public/:id : ce que le formulaire affiche en tete. */
export interface StructureBoitePubliqueView {
  id: string;
  nom: string;
  type: string;
  commune: string | null;
}

/** POST /boite-structure/public/:id. `site` est le champ piege. */
export interface EcrireStructureDto {
  nom: string;
  email: string;
  sujet?: string;
  message: string;
  site?: string;
}

export interface ReponseMessageStructureView {
  id: string;
  contenu: string;
  envoyeLe: HorodatageApi;
  /** Prenom et nom de celui qui a repondu. */
  auteur: string;
}

/** Lot 4 : par le formulaire public, ou par un courriel a l'adresse de la structure. */
export type OrigineMessageStructure = 'FORMULAIRE' | 'EMAIL';

export interface MessageStructureView {
  id: string;
  nom: string;
  email: string;
  sujet: string | null;
  message: string;
  origine: OrigineMessageStructure;
  /** Courriel : les pieces jointes, non reprises par la plateforme. */
  piecesJointes: number;
  luLe: HorodatageApi | null;
  archiveLe: HorodatageApi | null;
  creeLe: HorodatageApi;
  reponses: ReponseMessageStructureView[];
}

export interface PageBoiteStructureView {
  /**
   * La structure : son QR code, et l'adresse ou le visiteur peut repondre.
   * `adresseBoite` (lot 4) : son adresse de courriel sur la plateforme, si
   * la plateforme en distribue ; le responsable peut la changer une fois.
   */
  structure: { id: string; nom: string; email: string | null; adresseBoite: string | null; adresseModifiable: boolean };
  messages: MessageStructureView[];
  meta: PaginationMeta;
  /** Les non lus hors archives, quel que soit le filtre. */
  nonLus: number;
}

/** POST /boite-structure/messages/:id/reponses */
export interface RepondreMessageStructureDto {
  contenu: string;
}

/** PUT /boite-structure/adresse : la partie avant l'arobase (lot 4). */
export interface ChangerAdresseBoiteDto {
  adresse: string;
}

// ── Securite S1b (2026-12-06) : longueur minimale des mots de passe ──
// La meme regle pour l'ecran et le serveur. Le serveur reste celui qui
// decide : il refuse aussi les mots de passe courants, le numero et le nom.
/** Un patient : 8 caracteres (6 avant le 2026-12-06 ; les anciens restent valables). */
export const LONGUEUR_MIN_MOT_DE_PASSE_PATIENT = 8;
/** Tout autre compte (professionnel, administrateur, livreur). */
export const LONGUEUR_MIN_MOT_DE_PASSE_PROFESSIONNEL = 12;
/** Un role inconnu suit la regle la plus stricte. */
export function longueurMinMotDePasse(role: string | null | undefined): number {
  return role === 'PATIENT' ? LONGUEUR_MIN_MOT_DE_PASSE_PATIENT : LONGUEUR_MIN_MOT_DE_PASSE_PROFESSIONNEL;
}

// ── Securite S1c (2026-12-06) : appareils connectes ──
/** Une session ouverte, telle que son titulaire la voit dans son profil. */
export interface SessionAppareilView {
  id: string;
  /** « Chrome », « Firefox »... ; null si l'appareil ne le dit pas. */
  navigateur: string | null;
  /** « Android », « Windows »... ; null si l'appareil ne le dit pas. */
  systeme: string | null;
  ipAdresse: string | null;
  /** La connexion d'origine. */
  ouverteLe: string;
  /** Le dernier renouvellement : l'appareil etait actif a ce moment. */
  derniereActivite: string;
  /** La session d'ou vient la demande : « cet appareil ». */
  courante: boolean;
}

/**
 * Lot C des parametres (2026-12-15) : les appareils d'un membre du personnel,
 * tels que les voit le responsable de la structure.
 */
export interface AppareilsMembreView {
  utilisateur: { id: string; prenom: string; nom: string; role: string };
  /** Le responsable lui-meme : ses appareils se gerent dans « Mon compte ». */
  soi: boolean;
  sessions: SessionAppareilView[];
}

// ── Securite S1d (2026-12-06) : le code d'application du back-office ──
//
// Les comptes du back-office se connectent avec leur mot de passe, puis le
// code a 6 chiffres d'une application (Google Authenticator, Microsoft
// Authenticator) : il remplace pour eux le code par courriel. Les autres
// comptes ne changent pas.

/** Les roles qui doivent avoir un code d'application. */
export const ROLES_CODE_APPLICATION: readonly Role[] = ['SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_REGIONAL'];

export function exigeCodeApplication(role: Role | string | null | undefined): boolean {
  return !!role && (ROLES_CODE_APPLICATION as readonly string[]).includes(role);
}

/**
 * L'admin de structure (2026-12-28) : le code d'application lui est demande
 * seulement si le super admin l'exige, dans Parametres > Securite.
 */
export const ROLE_CODE_APPLICATION_SUR_DEMANDE: Role = 'ADMIN_STRUCTURE';

/**
 * 2026-12-28 : le personnel d'une structure (hopital, clinique, laboratoire),
 * quand son administrateur l'exige ; seulement si le super admin l'a deja
 * exige des administrateurs de structure. Les pharmacies, plus tard.
 */
export const ROLES_PERSONNEL_CODE_APPLICATION: readonly Role[] = [
  'ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME', 'INFIRMIER', 'AGENT_ACCUEIL', 'CAISSIER', 'TECHNICIEN_LABO',
];

export function estPersonnelCodeApplication(role: Role | string | null | undefined): boolean {
  return !!role && (ROLES_PERSONNEL_CODE_APPLICATION as readonly string[]).includes(role);
}

/** Le compte peut-il avoir un code d'application (mise en place, reinitialisation) ? */
export function peutAvoirCodeApplication(role: Role | string | null | undefined): boolean {
  return exigeCodeApplication(role) || role === ROLE_CODE_APPLICATION_SUR_DEMANDE || estPersonnelCodeApplication(role);
}

/** GET /admin-structure/ma-securite-connexion : l'administrateur de structure. */
export interface SecuriteConnexionStructureView {
  /** Le super admin l'exige des administrateurs de structure : sinon, rien a regler. */
  disponible: boolean;
  /** Le personnel de la structure doit-il utiliser l'application ? */
  actif: boolean;
  depuis: string | null;
  /** L'administrateur l'a-t-il lui-meme en place ? Il le faut pour l'exiger. */
  adminAConfigure: boolean;
  personnel: { total: number; configures: number };
}

export interface ModifierSecuriteConnexionStructureDto {
  actif: boolean;
  motDePasse: string;
  code: string;
}

/** GET/PUT /admin-structure/securite-connexion : reserve au super admin. */
export interface SecuriteConnexionView {
  /** Les admins de structure doivent-ils utiliser l'application ? */
  codeApplicationStructures: boolean;
  /** Depuis quand ; les sessions ouvertes avant restent ouvertes. */
  depuis: string | null;
  /** Les admins de structure actifs, et ceux dont l'application est en place. */
  structures: { total: number; configures: number };
}

/** PUT /admin-structure/securite-connexion : confirme par le mot de passe et le code du super admin. */
export interface ModifierSecuriteConnexionDto {
  codeApplicationStructures: boolean;
  motDePasse: string;
  /** Le code a 6 chiffres de l'application du super admin (pas un code de secours : le journal garde le corps). */
  code: string;
}

/** D'ou vient le second code a la connexion. */
export type MethodeCodeConnexion = 'EMAIL' | 'APPLICATION';

/** GET /auth/code-application : l'etat, pour l'onglet du profil. */
export interface EtatCodeApplicationView {
  actif: boolean;
  /** La date de mise en place ; null tant qu'il n'est pas actif. */
  activeLe: string | null;
  /** Les codes de secours encore utilisables. */
  codesSecoursRestants: number;
}

/** POST /auth/code-application/preparer : ce que l'application doit lire. */
export interface PreparationCodeApplicationView {
  /** Le lien otpauth:// que le QR code porte. */
  lienOtpauth: string;
  /** La meme cle en texte, par groupes de 4, pour qui ne peut pas scanner. */
  cle: string;
}

/** Les codes de secours, montres une seule fois. */
export interface CodesSecoursView {
  codes: string[];
}

// ═══════════════════════════════════════════════════════════════════
// A2 (2026-12-26) — La pharmacie de garde
//
// Chaque pharmacie declare elle-meme ses gardes ; personne ne les lui impose.
// Pendant une garde, le public la voit ouverte, meme si ses horaires disent
// ferme. Les heures sont celles de Conakry (UTC), saisies « AAAA-MM-JJTHH:MM ».
// ═══════════════════════════════════════════════════════════════════

export type StatutGarde = 'A_VENIR' | 'EN_COURS' | 'PASSEE';

export interface GardePharmacieView {
  id: string;
  debut: string;
  fin: string;
  statut: StatutGarde;
  /** Finie plus tot que prevu par le titulaire, avec un motif. */
  finieAvantLHeure: boolean;
  finPrevue: string | null;
  motifFinAnticipee: string | null;
  declareePar: string;
}

export interface MesGardesView {
  /** Seul le titulaire declare ; le reste de l'equipe lit, pour renseigner au telephone. */
  peutDeclarer: boolean;
  dureeMaxHeures: number;
  avanceMaxJours: number;
  aVenir: GardePharmacieView[];
  passees: GardePharmacieView[];
}

export interface DeclarerGardeDto {
  /** « 2026-12-27T20:00 », heure de Conakry. */
  debut: string;
  fin: string;
}

export interface FinirGardeDto {
  motif: string;
}

export interface GardeAdminView {
  id: string;
  debut: string;
  fin: string;
  idPharmacie: string;
  pharmacie: string;
  prefecture: string;
  commune: string | null;
  telephone: string | null;
}

export interface GardesAdminView {
  /** Aujourd'hui et les 7 jours suivants ; les gardes en cours a 22 h ce jour-la. */
  jours: {
    date: string;
    gardes: GardeAdminView[];
    /** Les prefectures qui ont des pharmacies et aucune garde ce soir-la. */
    prefecturesSansGarde: string[];
  }[];
}

// ═══════════════════════════════════════════════════════════════════
// A3 (2026-12-26) — Les documents de l'hopital
//
// Compte rendu de sortie, certificat medical, arret de travail : signes par
// un medecin ou une sage-femme, jamais reecrits (une erreur s'annule avec un
// motif). Le patient les voit dans son espace et les imprime.
// ═══════════════════════════════════════════════════════════════════

export type TypeDocumentMedical = 'COMPTE_RENDU_SORTIE' | 'CERTIFICAT_MEDICAL' | 'ARRET_TRAVAIL';

export interface DocumentMedicalView {
  id: string;
  numero: string;
  type: TypeDocumentMedical;
  contenu: string;
  diagnostic: string | null;
  traitement: string | null;
  suivi: string | null;
  /** Arret de travail : AAAA-MM-JJ. */
  dateDebut: string | null;
  dateFin: string | null;
  signeLe: string;
  auteur: string;
  structure: string;
  annule: boolean;
  motifAnnulation: string | null;
  /** L'auteur, tant que le document n'est pas annule. */
  peutAnnuler: boolean;
}

export interface CreerDocumentMedicalDto {
  type: TypeDocumentMedical;
  /** Un seul des trois : l'hospitalisation, la visite ou la consultation. */
  idSejour?: string;
  idEpisode?: string;
  idConsultation?: string;
  /** Le constat, ou le resume du sejour. */
  contenu: string;
  /** Compte rendu de sortie seulement. */
  diagnostic?: string;
  traitement?: string;
  suivi?: string;
  /** Arret de travail seulement : AAAA-MM-JJ. */
  dateDebut?: string;
  dateFin?: string;
}

// ── A4 (2026-12-26) : la maternite ────────────────────────────────────
export type StatutGrossesse = 'EN_COURS' | 'ACCOUCHEE' | 'INTERROMPUE';
export type ModeAccouchement = 'VOIE_BASSE' | 'VOIE_BASSE_INSTRUMENTALE' | 'CESARIENNE';
export type IssueNaissance = 'VIVANT' | 'MORT_NE';
export type SexeNaissance = 'F' | 'M' | 'I';
/** Ce qui demande l'attention dans une visite ou un dossier. */
export type AlerteGrossesse = 'TENSION_ELEVEE' | 'BCF_ANORMAL' | 'TERME_DEPASSE' | 'VISITE_EN_RETARD' | 'A_RISQUE';

export interface VisitePrenataleView {
  id: string;
  rang: number;
  faiteLe: string;
  semaines: number;
  poidsKg: number | null;
  tensionSystolique: number | null;
  tensionDiastolique: number | null;
  hauteurUterineCm: number | null;
  bcf: number | null;
  observations: string | null;
  /** AAAA-MM-JJ. */
  prochaineVisite: string | null;
  par: string;
  alertes: AlerteGrossesse[];
}

export interface NaissanceView {
  rang: number;
  sexe: SexeNaissance;
  poidsGrammes: number | null;
  apgar1: number | null;
  apgar5: number | null;
  issue: IssueNaissance;
}

export interface GrossesseResumeView {
  id: string;
  numero: string;
  patiente: { id: string; prenom: string; nom: string };
  structure: string;
  /** AAAA-MM-JJ. */
  ddr: string;
  termePrevu: string;
  /** Semaines d'amenorrhee aujourd'hui (ou a la cloture). */
  semaines: number;
  gestite: number;
  parite: number;
  aRisque: boolean;
  statut: StatutGrossesse;
  nombreVisites: number;
  derniereVisite: string | null;
  prochaineVisite: string | null;
  alertes: AlerteGrossesse[];
}

export interface GrossesseView extends GrossesseResumeView {
  facteursRisque: string | null;
  ouvertePar: string;
  closeLe: string | null;
  closePar: string | null;
  modeAccouchement: ModeAccouchement | null;
  detailFin: string | null;
  visites: VisitePrenataleView[];
  naissances: NaissanceView[];
  /** Un praticien de l'etablissement, tant que le dossier est en cours. */
  peutModifier: boolean;
}

export interface OuvrirGrossesseDto {
  idPatient: string;
  /** AAAA-MM-JJ. */
  ddr: string;
  gestite: number;
  parite: number;
  facteursRisque?: string;
  aRisque?: boolean;
}

export interface AjouterVisitePrenataleDto {
  poidsKg?: number;
  tensionSystolique?: number;
  tensionDiastolique?: number;
  hauteurUterineCm?: number;
  bcf?: number;
  observations?: string;
  /** AAAA-MM-JJ. */
  prochaineVisite?: string;
}

export interface EnregistrerAccouchementDto {
  /** ISO, l'heure de la naissance. */
  le: string;
  mode: ModeAccouchement;
  complications?: string;
  /** Dans l'ordre de naissance ; le rang en decoule. */
  naissances: Array<{ sexe: SexeNaissance; poidsGrammes?: number | null; apgar1?: number | null; apgar5?: number | null; issue: IssueNaissance }>;
}

export interface InterrompreGrossesseDto {
  motif: string;
}

// ── PH1 (2026-12-26) : un stock juste ────────────────────────────────
export type CategorieSortieStock = 'PERTE' | 'CASSE' | 'PERIME' | 'USAGE_INTERNE' | 'DON';

export interface DeclarerSortieStockDto {
  categorie: CategorieSortieStock;
  quantite: number;
  motif: string;
}

export interface SortieStockView {
  idLot: string;
  quantiteSortie: number;
  quantiteRestante: number;
  /** Au prix d'achat du lot. */
  valeurGnf: number;
}

export interface QuarantaineLotDto {
  motif: string;
}

export interface VenteDuLotView {
  idVente: string;
  numero: string;
  le: string;
  quantite: number;
  /** Le patient de la vente, quand il est connu. */
  patient: { prenom: string; nom: string; joignable: boolean } | null;
}

export interface RappelLotView {
  lot: { id: string; numeroLot: string | null; medicament: string; quantite: number; enQuarantaine: boolean };
  ventes: VenteDuLotView[];
  nombrePatients: number;
  /** Ventes sans patient connu : a prevenir autrement (affichage, appel). */
  ventesSansPatient: number;
  dejaRappele: { le: string; message: string; nombrePatients: number } | null;
}

export interface LancerRappelLotDto {
  message: string;
}

// ── PH2 (2026-12-26) : l'inventaire de l'officine ─────────────────────
export type PerimetreInventaire = 'TOUT' | 'RAYON' | 'CATEGORIE';
export type StatutInventaire = 'OUVERT' | 'VALIDE' | 'ANNULE';

export interface OuvrirInventaireDto {
  perimetre: PerimetreInventaire;
  /** L'id du rayon, ou la categorie. */
  valeur?: string;
}

export interface LigneInventaireView {
  id: string;
  idLot: string;
  produit: string;
  numeroLot: string | null;
  datePeremption: string | null;
  unite: string;
  quantiteFigee: number;
  quantiteComptee: number | null;
  /** Compte moins fige ; null tant que la ligne n'est pas comptee. */
  ecart: number | null;
  motifEcart: string | null;
  /** L'ecart au prix d'achat du lot. */
  valeurEcartGnf: number | null;
}

export interface InventaireResumeView {
  id: string;
  numero: string;
  libelle: string;
  statut: StatutInventaire;
  ouvertLe: string;
  ouvertPar: string;
  closLe: string | null;
  closPar: string | null;
  lignes: number;
  comptees: number;
  ecarts: number;
  valeurEcartsGnf: number;
}

export interface InventaireView extends InventaireResumeView {
  detail: LigneInventaireView[];
}

export interface CompterInventaireDto {
  lignes: Array<{ idLigne: string; quantiteComptee: number | null; motifEcart?: string }>;
}

// ── PH3 : la caisse de la pharmacie (2026-12-26) ───────────────────────────

export type SensMouvementCaisse = 'ENTREE' | 'SORTIE';
export type NatureMouvementCaisse = 'APPORT_MONNAIE' | 'VERSEMENT_BANQUE' | 'PETITE_DEPENSE' | 'AUTRE';
export type StatutMouvementCaisse = 'VALIDE' | 'EN_ATTENTE' | 'REFUSE';

export interface MouvementCaisseView {
  id: string;
  idSession: string;
  sens: SensMouvementCaisse;
  nature: NatureMouvementCaisse;
  montantGnf: number;
  motif: string;
  statut: StatutMouvementCaisse;
  motifRefus: string | null;
  creeLe: HorodatageApi;
  decideLe: HorodatageApi | null;
  auteur: { id: string; prenom: string; nom: string };
  decidePar: { id: string; prenom: string; nom: string } | null;
}

export interface CreerMouvementCaisseDto {
  sens: SensMouvementCaisse;
  nature: NatureMouvementCaisse;
  montantGnf: number;
  motif: string;
}

export interface DeciderMouvementCaisseDto {
  accepter: boolean;
  motifRefus?: string;
}

export interface VenteAnnuleeView {
  id: string;
  numero: string;
  montantNetGnf: number;
  motifAnnulation: string | null;
  annuleeLe: HorodatageApi | null;
  annuleePar: { prenom: string; nom: string } | null;
}

/** Le rapport Z : ce qu'une caisse a vendu, encaisse, devait contenir et contenait. */
export interface RapportZView {
  nomStructure: string;
  session: SessionCaisseView;
  chiffreAffairesGnf: number;
  partAssureurGnf: number;
  encaissementsParMode: { modePaiement: string; montantGnf: number; nombre: number }[];
  montantRembourseGnf: number;
  mouvements: MouvementCaisseView[];
  ventesAnnulees: VenteAnnuleeView[];
  edite: HorodatageApi;
}

/** Le controle du soir du titulaire. */
export interface ControleSoirView {
  date: string;
  caissesOuvertes: SessionCaisseView[];
  caissesAvecEcart: SessionCaisseView[];
  ventesAnnulees: VenteAnnuleeView[];
  sortiesEnAttente: MouvementCaisseView[];
  ventesEnAttente: number;
  remboursements: { nombre: number; montantGnf: number };
}

// ── PH4 : les achats de la pharmacie (2026-12-26) ─────────────────────────

export interface FournisseurView {
  id: string;
  nom: string;
  telephone: string | null;
  email: string | null;
  adresse: string | null;
  delaiPaiementJours: number;
  actif: boolean;
}

export interface EnregistrerFournisseurDto {
  nom: string;
  telephone?: string | null;
  email?: string | null;
  adresse?: string | null;
  delaiPaiementJours?: number;
  actif?: boolean;
}

export type StatutCommandeFournisseur = 'BROUILLON' | 'ENVOYEE' | 'RECUE_EN_PARTIE' | 'RECUE' | 'ANNULEE';

/** Un produit sous son seuil, propose pour la commande. */
export interface SuggestionCommandeView {
  idMedicament: string;
  produit: string;
  unite: string;
  quantite: number;
  seuilAlerte: number;
  quantiteProposee: number;
  dernierPrixGnf: number | null;
  dernierFournisseur: string | null;
}

export interface LigneCommandeFournisseurView {
  id: string;
  idMedicament: string;
  produit: string;
  quantiteCommandee: number;
  quantiteRecue: number;
  prixUnitaireGnf: number;
}

export interface CommandeFournisseurView {
  id: string;
  numero: string;
  statut: StatutCommandeFournisseur;
  note: string | null;
  creeLe: HorodatageApi;
  envoyeeLe: HorodatageApi | null;
  closeLe: HorodatageApi | null;
  fournisseur: FournisseurView;
  creePar: { prenom: string; nom: string };
  nomStructure: string;
  montantGnf: number;
  lignes: LigneCommandeFournisseurView[];
}

export interface CreerCommandeFournisseurDto {
  idFournisseur: string;
  note?: string;
  lignes: { idMedicament: string; quantite: number; prixUnitaireGnf?: number }[];
}

/** Une livraison recue contre la commande : une ligne par produit livre. */
export interface RecevoirCommandeDto {
  numeroFacture?: string;
  dateFacture: HorodatageApi;
  lignes: { idLigne: string; quantite: number; numeroLot?: string; datePeremption?: string; prixAchatGnf?: number }[];
}

export interface RetourFournisseurView {
  id: string;
  numero: string;
  quantite: number;
  motif: string;
  valeurGnf: number;
  creeLe: HorodatageApi;
  fournisseur: FournisseurView;
  produit: string;
  numeroLot: string | null;
  creePar: { prenom: string; nom: string };
  nomStructure: string;
}

export interface CreerRetourFournisseurDto {
  idLot: string;
  idFournisseur: string;
  quantite: number;
  motif: string;
}

/** Le prix d'un produit chez chaque fournisseur, lu dans les livraisons. */
export interface PrixFournisseurView {
  fournisseur: string;
  idFournisseur: string | null;
  dernierPrixGnf: number;
  dernierAchat: HorodatageApi;
  prixMoyenGnf: number;
  livraisons: number;
}

// ── R1 / R2 : la commission et le releve mensuel (2026-12-26) ─────────────

/** Un taux, en points de base : 100 = 1 %. */
export interface TauxCommissionView {
  typeStructure: TypeStructure;
  tauxBp: number;
}

export interface ExceptionCommissionView {
  idStructure: string;
  nomStructure: string;
  typeStructure: TypeStructure;
  tauxBp: number;
  motif: string | null;
  depuis: HorodatageApi;
}

export interface HistoriqueCommissionView {
  id: string;
  cible: string;
  typeStructure: TypeStructure | null;
  idStructure: string | null;
  ancienBp: number | null;
  nouveauBp: number | null;
  motif: string | null;
  le: HorodatageApi;
  auteur: string;
}

export interface CommissionsView {
  taux: TauxCommissionView[];
  exceptions: ExceptionCommissionView[];
  historique: HistoriqueCommissionView[];
}

export interface FixerCommissionDto {
  typeStructure?: TypeStructure;
  idStructure?: string;
  /** null retire l'exception d'une structure. */
  tauxBp: number | null;
  motif?: string;
}

export interface CompteReversementView {
  operateur: 'ORANGE_MONEY' | 'MTN_MOMO' | null;
  /** Masque : seuls les deux premiers et deux derniers chiffres. */
  numero: string | null;
  enAttente: { operateur: 'ORANGE_MONEY' | 'MTN_MOMO'; numero: string; applicableLe: HorodatageApi } | null;
}

export interface ChangerCompteReversementDto {
  operateur: 'ORANGE_MONEY' | 'MTN_MOMO';
  numero: string;
  motDePasse: string;
}

export type SourcePaiementEnLigne = 'VENTE' | 'VISITE' | 'COMMANDE';

export interface LigneReleveView {
  source: SourcePaiementEnLigne;
  idSource: string;
  jour: HorodatageApi;
  montantGnf: number;
  rembourseGnf: number;
  tauxBp: number;
  commissionGnf: number;
}

export interface JourReleveView {
  jour: string;
  encaisseGnf: number;
  rembourseGnf: number;
  commissionGnf: number;
  paiements: number;
}

export interface ReleveMensuelView {
  mois: string;
  /** false : le mois est en cours ou pas encore arrete, les chiffres peuvent bouger. */
  arrete: boolean;
  arreteLe: HorodatageApi | null;
  nomStructure: string;
  encaisseGnf: number;
  rembourseGnf: number;
  commissionGnf: number;
  regularisationGnf: number;
  aReverserGnf: number;
  regularisations: { montantGnf: number; motif: string; le: HorodatageApi }[];
  jours: JourReleveView[];
}

export interface ResumeReleveView {
  mois: string;
  aReverserGnf: number;
  arreteLe: HorodatageApi;
}

export interface MesRelevesView {
  courant: ReleveMensuelView;
  arretes: ResumeReleveView[];
}

export interface ReleveAdminView {
  idStructure: string;
  nomStructure: string;
  typeStructure: TypeStructure;
  aReverserGnf: number;
  compteRenseigne: boolean;
  arrete: boolean;
}

export interface AjouterRegularisationDto {
  idStructure: string;
  montantGnf: number;
  motif: string;
}

// ── Les bilans des structures (2026-12-31) ──────────────────────────────────
// Ce que chaque structure a encaisse par paiement mobile sur la plateforme,
// sur un mois, un trimestre ou une annee : la base des reversements. Les
// paiements demo, les especes au guichet et le QR marchand n'y entrent pas.

export type TypePeriodeBilan = 'MOIS' | 'TRIMESTRE' | 'ANNEE';

export interface ChiffresBilanView {
  paiements: number;
  encaisseGnf: number;
  rembourseGnf: number;
  commissionGnf: number;
  regularisationGnf: number;
  aReverserGnf: number;
}

export interface BilanTypeView extends ChiffresBilanView {
  typeStructure: TypeStructure;
  structures: number;
}

export interface BilanLigneStructureView extends ChiffresBilanView {
  idStructure: string;
  nomStructure: string;
  typeStructure: TypeStructure;
  compteRenseigne: boolean;
  /** Un mois de la periode n'est pas fini ou pas arrete : les chiffres peuvent bouger. */
  provisoire: boolean;
}

export interface BilanStructuresView {
  /** AAAA-MM, AAAA-T1 a AAAA-T4, ou AAAA. */
  periode: string;
  type: TypePeriodeBilan;
  mois: string[];
  provisoire: boolean;
  total: ChiffresBilanView;
  parType: BilanTypeView[];
  structures: BilanLigneStructureView[];
}

export interface BilanSourceView {
  source: SourcePaiementEnLigne;
  paiements: number;
  encaisseGnf: number;
  rembourseGnf: number;
  commissionGnf: number;
}

export interface BilanMoisView extends ChiffresBilanView {
  mois: string;
  provisoire: boolean;
}

export interface BilanStructureView {
  periode: string;
  type: TypePeriodeBilan;
  mois: string[];
  structure: BilanLigneStructureView;
  parSource: BilanSourceView[];
  parMois: BilanMoisView[];
  /** Pour un mois seulement : vide pour un trimestre ou une annee. */
  parJour: JourReleveView[];
}

// ── R5 : l'argent de la pharmacie (2026-12-26) ──────────────────────────────

export type ModeReglement = 'ESPECES' | 'ORANGE_MONEY' | 'MTN_MOMO' | 'VIREMENT' | 'CHEQUE';
export type CategorieDepense =
  | 'LOYER' | 'SALAIRES' | 'ELECTRICITE' | 'EAU' | 'INTERNET_TELEPHONE'
  | 'TRANSPORT' | 'ENTRETIEN' | 'IMPOTS_TAXES' | 'FOURNITURES' | 'AUTRE';

/** Une facture fournisseur pas encore soldee. */
export interface FactureFournisseurView {
  idApprovisionnement: string;
  numero: string;
  numeroFacture: string | null;
  dateFacture: HorodatageApi;
  echeance: HorodatageApi;
  montantGnf: number;
  resteGnf: number;
  echue: boolean;
}

export interface PaiementFournisseurView {
  id: string;
  montantGnf: number;
  mode: ModeReglement;
  reference: string | null;
  payeLe: HorodatageApi;
  numeroFacture: string | null;
}

export interface DetteFournisseurView {
  idFournisseur: string;
  nom: string;
  delaiPaiementJours: number;
  facturesGnf: number;
  payeGnf: number;
  retoursGnf: number;
  /** Ce qui reste du ; negatif : un avoir chez le fournisseur. */
  soldeGnf: number;
  echuGnf: number;
  factures: FactureFournisseurView[];
  paiements: PaiementFournisseurView[];
}

export interface DettesFournisseursView {
  totalGnf: number;
  echuGnf: number;
  fournisseurs: DetteFournisseurView[];
}

export interface PayerFournisseurDto {
  idFournisseur: string;
  idApprovisionnement?: string;
  montantGnf: number;
  mode: ModeReglement;
  reference?: string;
  /** AAAA-MM-JJ ; aujourd'hui si absent. */
  payeLe?: string;
}

export interface DepenseView {
  id: string;
  categorie: CategorieDepense;
  libelle: string;
  montantGnf: number;
  dateDepense: HorodatageApi;
  programmee: boolean;
  annulee: boolean;
  motifAnnulation: string | null;
}

export interface DepenseProgrammeeView {
  id: string;
  categorie: CategorieDepense;
  libelle: string;
  montantGnf: number;
  jourDuMois: number;
  actif: boolean;
}

export interface DepensesMoisView {
  mois: string;
  cloture: boolean;
  totalGnf: number;
  depenses: DepenseView[];
  programmees: DepenseProgrammeeView[];
}

export interface CreerDepenseDto {
  categorie: CategorieDepense;
  libelle: string;
  montantGnf: number;
  /** AAAA-MM-JJ */
  dateDepense: string;
}

export interface EnregistrerDepenseProgrammeeDto {
  categorie: CategorieDepense;
  libelle: string;
  montantGnf: number;
  jourDuMois: number;
  actif?: boolean;
}

export interface ResultatMoisView {
  mois: string;
  ventesGnf: number;
  remboursementsGnf: number;
  chiffreAffairesGnf: number;
  /** Ce que les produits vendus avaient coute, au prix d'achat de leur lot. */
  coutAchatsVendusGnf: number;
  margeBruteGnf: number;
  depensesGnf: number;
  depensesParCategorie: { categorie: CategorieDepense; montantGnf: number }[];
  resultatGnf: number;
  /** Pour information : factures recues et reglements du mois. */
  achatsGnf: number;
  paiementsFournisseursGnf: number;
  /** Lots vendus sans prix d'achat connu : le cout est alors sous-estime. */
  lotsSansPrix: number;
  cloture: { closLe: HorodatageApi; par: string } | null;
  derniereReouverture: { le: HorodatageApi; motif: string } | null;
  peutCloturer: boolean;
}

// ── Couverture produit par produit (2026-12-26) ─────────────────────────────

/** Un produit que la compagnie exclut, ou prend malgre sa categorie. */
export interface ProduitCouvertureView {
  idMedicament: string;
  libelle: string;
  dci: string | null;
  categorie: CategorieProduit;
  exclu: boolean;
  tauxPourcent: number | null;
  motif: string | null;
  modifieLe: HorodatageApi;
}

/** Un produit du catalogue national, trouve par la compagnie. */
export interface ProduitCatalogueAssureurView {
  idMedicament: string;
  libelle: string;
  dci: string | null;
  forme: string | null;
  dosage: string | null;
  categorie: CategorieProduit;
  /** La regle deja fixee pour ce produit, s'il en a une. */
  regle: { exclu: boolean; tauxPourcent: number | null } | null;
}

export interface FixerProduitCouvertureDto {
  exclu: boolean;
  tauxPourcent?: number | null;
  motif?: string;
}

// ── Les propositions de la recherche publique (2026-12-26) ───────────
//
// Des la deuxieme lettre, les noms connus qui commencent ou contiennent ce
// qui est tape. Rien ne correspond (faute de frappe) : les noms les plus
// proches, et `trouve` a faux pour que l'ecran dise « ce nom n'existe pas ».

export type PorteeSuggestions = 'tout' | 'produits' | 'structures';

export interface SuggestionRechercheView {
  type: 'PRODUIT' | 'STRUCTURE';
  /** Le nom a afficher, tel qu'il est enregistre. */
  libelle: string;
  /** La structure (pour ouvrir sa page) ; null pour un produit. */
  id: string | null;
  /** Le type de structure (PHARMACIE, CLINIQUE...) ; null pour un produit. */
  typeStructure: string | null;
  /** La prefecture d'une structure, la molecule d'un produit. */
  detail: string | null;
}

export interface SuggestionsRechercheView {
  /** Au moins un nom correspond a ce qui est tape. */
  trouve: boolean;
  /** Les noms qui correspondent, ou a defaut les plus proches. */
  suggestions: SuggestionRechercheView[];
}

// ── Referencement (Google) du front-office, 2026-12-28 ──────────────────────

/**
 * Une page publique du front-office que les moteurs de recherche doivent
 * trouver. `chemin` sans barre initiale ('' : l'accueil) ; `cle` : le bloc
 * SEO.PAGES.<cle> des traductions (titre et description).
 */
export interface PagePubliqueReferencee {
  chemin: string;
  cle: string;
}

/**
 * Les pages publiques, dans l'ordre du plan du site. Une seule liste : l'API
 * en fait le plan du site (/sitemap.xml), le site en tire le titre de chaque
 * page et la page HTML lue par les moteurs sans JavaScript.
 *
 * Jamais ici : l'espace patient, la connexion, les pages ouvertes par un QR
 * code ni les formulaires d'ecriture a une structure.
 */
export const PAGES_PUBLIQUES_REFERENCEES: readonly PagePubliqueReferencee[] = [
  { chemin: '', cle: 'ACCUEIL' },
  { chemin: 'recherche', cle: 'RECHERCHE' },
  { chemin: 'cliniques-laboratoires', cle: 'CLINIQUES' },
  { chemin: 'partenaires', cle: 'PARTENAIRES' },
  { chemin: 'professionnels', cle: 'PROFESSIONNELS' },
  { chemin: 'a-propos', cle: 'A_PROPOS' },
  { chemin: 'faq', cle: 'FAQ' },
  { chemin: 'securite', cle: 'SECURITE' },
  { chemin: 'demande-agrement', cle: 'AGREMENT' },
  { chemin: 'devenir-livreur', cle: 'LIVREUR' },
  { chemin: 'confidentialite', cle: 'CONFIDENTIALITE' },
  { chemin: 'conditions-utilisation', cle: 'CONDITIONS' },
];
