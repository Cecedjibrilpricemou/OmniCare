// Toute route est contrôlée, ou bien elle est inscrite ici avec sa raison.
//
// **Pourquoi ce fichier existe.** `GET /commandes/:id` est resté quatorze
// jours sans aucun contrôle : ni rôle, ni propriété. N'importe quel compte
// connecté lisait la commande d'un inconnu, avec son nom et ses médicaments.
// `routes-permissions.test.ts` existait déjà, mais il vérifie des routes
// **nommées une par une** : une route oubliée n'y apparaît pas, donc rien
// n'échoue. C'est le propre d'un test par énumération — il prouve ce qu'on a
// pensé à écrire, jamais ce qu'on a oublié.
//
// Ici, l'inverse : on parcourt les 226 routes réellement montées et on exige
// que chacune soit gardée. Une route nouvelle est refusée par défaut, et
// l'ouvrir demande d'écrire pourquoi. C'est la seule forme qui résiste à
// l'oubli.
//
// **Ce que ce test ne peut pas voir.** Il lit la pile de middlewares, donc il
// voit `authenticate` et `requireRole`. Il ne voit pas un contrôle fait dans
// le service — `assertPeutLireCommande`, `assertCanAccessConsultation`, le
// filtrage par auteur du bris de glace. D'où la seconde liste : chaque entrée
// y nomme le contrôle qui remplace la garde de rôle. Si personne ne sait
// l'écrire, c'est qu'il n'y en a pas.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

type Poignee = { name?: string; roles?: readonly string[] };
type Couche = {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: Poignee }[] };
  handle?: Poignee;
};

/**
 * Les fichiers de routes, tous.
 *
 * La liste est vérifiée contre le contenu du dossier plus bas : un fichier
 * ajouté et non inscrit ici passerait sinon au travers, et c'est exactement
 * le trou que ce test est censé fermer.
 */
const FICHIERS = [
  'admin-structure', 'analytics', 'argent', 'apparence', 'appareils-personnel', 'asc', 'assistant', 'assurance', 'auth', 'boite-structure', 'bris-de-glace',
  'caisse-clinique', 'candidature-livreur', 'commande', 'compte', 'consentement', 'consultation', 'contact', 'course', 'demande-agrement', 'demande-nom', 'demande-produit', 'entete-documents', 'envois', 'export-structure',
  'documents-medicaux', 'fhir', 'gardes-pharmacies', 'geographie', 'hopital', 'hospitalisation', 'maternite',
  'identite', 'infirmier', 'journal', 'laboratoire', 'lits', 'medecin', 'metiers', 'medicament', 'notification',
  'messagerie', 'notifications-structure', 'ordonnance', 'paiement', 'parametres', 'patient', 'pharmacien', 'plan-du-site', 'privacy', 'profil-structure', 'qr', 'stock-clinique',
  'rapprochement', 'recherche', 'referentiel', 'remboursement-seance', 'resultats', 'rgpd', 'sante', 'stats', 'suggestions-recherche', 'sync', 'triage', 'upload',
  'ussd', 'vaccination', 'visites', 'webhook-chapchap',
] as const;

/**
 * Les routes atteignables **sans être connecté**, et pourquoi.
 *
 * La clé est `fichier MÉTHODE chemin` — le chemin tel qu'il est déclaré dans
 * son routeur, pas le chemin monté. C'est ce que donne le parcours de pile,
 * donc il n'y a pas de table de correspondance à maintenir à côté.
 */
const PUBLIQUES: Record<string, string> = {
  // ── S'authentifier, forcément avant d'être authentifié.
  'auth POST /login': "point d'entrée ; limité à 20 tentatives par quart d'heure",
  'auth POST /verify-otp': 'second facteur, même session de connexion',
  'auth POST /refresh': 'ne vaut que porteur du cookie de rafraîchissement',
  'auth POST /register': 'création de compte patient',
  'auth POST /forgot-password': 'par définition hors session',
  'auth POST /reset-password': 'vaut par le jeton obtenu avec le code reçu par courriel, pas par la session',
  'auth POST /reset-password/verify-code': 'vaut par le code reçu par courriel ; 5 essais par code, quota anti-force brute',
  // 2026-12-30 : la connexion Google des patients.
  'auth GET /google/redirection': 'part vers Google ; ne cree ni ne lit aucun compte, pose seulement le cookie chiffre de la demande',
  'auth GET /google/retour': "vaut par le cookie chiffre de la demande, compare au state rendu par Google, puis par le code echange de serveur a serveur ; n'ouvre qu'un compte patient deja lie",
  'auth GET /google/inscription': "rend prenom, nom et e-mail tires du cookie chiffre, SameSite=Strict, pose par le retour de Google ; rien sans lui",
  'auth POST /google/inscription': "cree un compte patient seulement, et seulement avec le cookie chiffre de l'identite Google (SameSite=Strict, 30 minutes)",

  // ── Ce qu'une page d'accueil doit pouvoir afficher avant toute connexion.
  // A1 : chercher un produit en pharmacie avant meme d'avoir un compte.
  'recherche GET /produits': "recherche publique de produits ; ne rend que des stocks declares par les pharmacies, jamais un produit reglemente, jamais une quantite",
  'recherche GET /pharmacies/:id': "page publique d'une officine : son rayon, son adresse et son telephone, rien de plus",
  'recherche GET /structures-carte': 'carte publique des lieux de soins actifs (cliniques, laboratoires, hopitaux, centres) : nom, lieu, telephone, position et horaires, ce qu une structure affiche a sa porte',
  'recherche GET /partenaires': "page publique « Nos partenaires » : nom, lieu et telephone des pharmacies et des assurances actives ; ni code d'assureur, ni e-mail",

  // Demander son rattachement a la plateforme. Un etablissement qui n'y est
  // pas encore n'a, par construction, aucun compte pour le demander : exiger
  // une session ici fermerait la porte qu'on vient d'ouvrir.
  'demande-agrement GET /pieces-attendues': "la liste des pieces exigees par type, lue par le formulaire public ; elle ne rend aucune donnee, seulement la regle",
  'demande-agrement POST /': "depot d'un dossier d'agrement par un etablissement sans compte ; dix par heure et par adresse, pieces verifiees octet par octet, et aucun compte cree avant decision",
  // Le motard qui veut livrer n'a, comme l'etablissement, aucun compte pour
  // le demander : c'est justement ce qu'il sollicite.
  'candidature-livreur POST /': "depot d'une candidature de livreur par un motard sans compte ; dix par heure et par adresse, six pieces verifiees octet par octet, majeur, et aucun compte cree avant validation",
  // Le visiteur qui ecrit depuis la page d'accueil n'a, par definition, pas
  // de compte.
  'suggestions-recherche GET /': "propositions pendant la frappe (2026-12-26) : noms des produits publics en stock et des structures qui recoivent du public, jamais un produit reglemente ni une quantite ; pas journalisee ; 90 par minute et par adresse",
  'visites POST /': "compteur de pages vues (2026-12-07) ; ne lit rien, ne rend rien, ne garde aucune adresse ; 60 par minute et par adresse",
  // S7b : la sonde de disponibilite, exterieure, n'a pas de compte.
  'sante GET /': "sante publique pour la surveillance de disponibilite (2026-12-13) ; ne rend que « ok » ou « indisponible », aucun detail ; trente par minute et par adresse",
  // Le plan du site (2026-12-28) : Google n'a pas de compte.
  'plan-du-site GET /': "plan du site pour les moteurs : les adresses des pages publiques et des pharmacies ouvertes, deja publiques ; rien d'autre ; 404 pour l'espace pro et le back-office",
  'contact POST /': "formulaire de contact de la page d'accueil ; cinq par heure et par adresse, champs bornes, champ piege anti-robot, aucun compte cree",
  // La page ouverte par un QR code (2026-12-04) : n'importe quel telephone la lit.
  'qr GET /:type/:code': "dit seulement si un code patient, carte, livreur ou structure est authentique et valide ; aucun nom ni donnee medicale ; vingt par minute et par adresse",
  // La boite de la structure (messagerie, lot 3) : le visiteur qui ecrit a
  // une structure depuis la carte ou son QR code n'a pas de compte.
  'boite-structure GET /public/:id': "nom, type et commune d'une structure active, deja affiches sur la carte publique ; rien d'autre",
  // Lot 4 : Brevo n'a pas de compte ; la route vaut par son en-tete secret.
  'boite-structure POST /entrant': "courriels recus aux adresses des structures, transmis par Brevo ; refuse sans l'en-tete secret X-Boite-Secret (compare en temps constant), refuse tout quand le secret n'est pas configure ; ni pieces jointes ni HTML gardes",
  'boite-structure POST /public/:id': "formulaire « Ecrire a la structure » ; cinq par heure et par adresse, trente par structure et par jour, champs bornes, champ piege anti-robot, aucun compte cree",
  'parametres GET /publics': "nom et logo de la plateforme, affichés sur l'écran de connexion",
  'stats GET /public': 'compteurs agrégés, aucune donnée nominative',
  'admin-structure GET /structures/publiques':
    "annuaire des établissements, pour choisir où prendre rendez-vous ; déclarée **avant** le router.use(authenticate) du fichier",
  'geographie GET /configuration': "découpage administratif du pays installé (M1) ; aucune donnée personnelle",
  'geographie GET /lieux': "noms des lieux et de leurs voisins (M1), proposés dès l'inscription ; aucune donnée personnelle",

  // ── Deux entrées machine, authentifiées autrement qu'au cookie.
  'ussd POST /session':
    'passerelle USSD de l’opérateur ; signature HMAC horodatée vérifiée par authentifierPasserelleUssd, puis PIN du patient',
  'webhook-chapchap POST /chapchap':
    'rappel de la passerelle de paiement ; authentifié par signature HMAC-SHA256 vérifiée avant toute lecture du corps',
};

/**
 * Les routes ouvertes à **tout rôle connecté**, et ce qui tient lieu de garde.
 *
 * Une entrée ici n'est pas une dispense : elle affirme qu'un contrôle existe
 * ailleurs et dit lequel. Si la phrase ne peut pas être écrite, la route doit
 * recevoir un `requireRole`.
 */
const TOUS_ROLES_CONNECTES: Record<string, string> = {
  // ── L'assistant IA, ouvert a tous les comptes (decision du 2026-11-22).
  'assistant GET /etat': 'ses propres questions restantes du jour, comptees par le porteur du jeton',
  'assistant POST /questions': 'aide a utiliser la plateforme ; ne lit aucun dossier, aucun identifiant de cible en entree',
  // ── Son propre compte. Le périmètre, c'est le porteur du jeton.
  'auth GET /me': 'lit le jeton de l’appelant, rien d’autre',
  'auth POST /logout': 'efface ses propres cookies',
  'auth PUT /change-password': 'son propre mot de passe',
  // S1c : ses propres appareils ; le service filtre toujours sur le titulaire du jeton.
  'auth GET /sessions': 'ses propres sessions ouvertes',
  'auth POST /sessions/fermer-les-autres': 'ses propres autres sessions, jamais celle d un autre compte',
  'auth DELETE /sessions/:id': 'une de ses propres sessions : la suppression filtre sur le titulaire',
  'auth PUT /profile': 'modifie le profil du porteur du jeton ; ne prend aucun identifiant en entree',
  'auth POST /telephone/demande': 'son propre numero ; exige son mot de passe actuel, aucun identifiant de cible en entree',
  'auth POST /telephone/confirmer': 'sa propre demande en cours, prouvee par le code recu au nouveau numero',
  'upload POST /avatar': 'enregistre la photo du porteur du jeton ; aucun identifiant de cible en entree',
  'apparence GET /': 'les couleurs de sa propre structure, resolue depuis le porteur du jeton ; aucun identifiant de cible en entree',
  'metiers GET /moi': 'le metier et les permissions du porteur du jeton ; aucun identifiant de cible en entree',

  // ── Ses propres notifications, filtrées sur l'identifiant du jeton.
  'notification GET /me': 'filtré sur user.userId',
  'notification GET /me/non-lues': 'filtré sur user.userId',
  // P9 : ses propres choix de canaux et de langue, sur le compte du jeton.
  'notification GET /me/preferences': 'lit le compte de user.userId, jamais un autre',
  'notification PUT /me/preferences': 'modifie le compte de user.userId, jamais un autre',
  'notification PUT /:id/lire': 'refuse une notification qui n’est pas la sienne',
  'notification PUT /tout-lire': 'filtré sur user.userId',

  // ── Les textes de consentement : tout le monde doit pouvoir les relire.
  'consentement GET /': 'textes publics de consentement, aucune donnée de patient',
  'consentement GET /en-vigueur': 'texte de consentement actuellement applicable, identique pour tous les comptes',

  // ── Contrôle de propriété dans le service, pas dans la pile.
  'commande GET /:id':
    'assertPeutLireCommande — patient, pharmacie détentrice, prescripteur, administration ; c’est la route qui a été trouvée ouverte le 10/10',
  'commande GET /:id/alternatives':
    'pharmaciesAlternatives vérifie le patient ou son prescripteur, et rien d’autre (EF-07-06)',
  'ordonnance GET /:id': 'assertCanAccessConsultation sur la consultation portante',
  'ordonnance GET /:id/document': 'même assertion, avant de rendre le document imprimable',

  // ── Filtrage par auteur dans le gestionnaire lui-même.
  'bris-de-glace GET /':
    'un soignant ne voit que ses propres accès ; seule l’administration voit tout, et c’est elle qui relit',
};

/* eslint-disable @typescript-eslint/no-require-imports */

/** Toutes les routes montées, avec l'état réel de leurs gardes. */
function inventaire(): { clef: string; auth: boolean; roles: string[] }[] {
  const routes: { clef: string; auth: boolean; roles: string[] }[] = [];

  for (const fichier of FICHIERS) {
    const routeur = require(`../src/routes/${fichier}.routes`).default as { stack: Couche[] };
    let authGlobale = false;
    const rolesGlobaux: string[] = [];

    for (const couche of routeur.stack) {
      // Une garde posée par `router.use(...)` s'applique à tout ce qui suit —
      // et seulement à ce qui suit : l'ordre de déclaration compte, c'est ce
      // qui permet une route publique en tête d'un fichier par ailleurs gardé.
      if (!couche.route) {
        if (couche.handle?.name === 'authenticate') authGlobale = true;
        if (couche.handle?.roles) rolesGlobaux.push(...couche.handle.roles);
        continue;
      }

      let auth = authGlobale;
      const roles = [...rolesGlobaux];
      for (const c of couche.route.stack) {
        if (c.handle?.name === 'authenticate') auth = true;
        if (c.handle?.roles) roles.push(...c.handle.roles);
      }

      for (const methode of Object.keys(couche.route.methods)) {
        if (!couche.route.methods[methode]) continue;
        routes.push({
          clef: `${fichier} ${methode.toUpperCase()} ${couche.route.path}`,
          auth,
          roles: [...new Set(roles)],
        });
      }
    }
  }
  return routes;
}

describe('toute route de l API est gardée, ou inscrite avec sa raison', () => {
  const routes = inventaire();

  it('le parcours trouve bien toutes les routes', () => {
    // Un parcours qui ne trouverait rien passerait les deux assertions
    // suivantes sans rien prouver. C'est le mode d'échec le plus discret
    // d'un test de ce genre.
    expect(routes.length).toBeGreaterThan(200);
  });

  // **Le dossier est la référence, pas la liste.** Un fichier de routes
  // ajouté et oublié dans FICHIERS échapperait à tout ce qui suit.
  it('aucun fichier de routes n échappe au parcours', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const sur = fs
      .readdirSync(`${__dirname}/../src/routes`)
      .filter((f: string) => f.endsWith('.routes.ts'))
      .map((f: string) => f.replace('.routes.ts', ''))
      .sort();
    expect(sur).toEqual([...FICHIERS].sort());
  });

  it('exige authenticate partout, sauf sur les routes publiques déclarées', () => {
    const nues = routes.filter((r) => !r.auth && !PUBLIQUES[r.clef]).map((r) => r.clef);
    expect(nues).toEqual([]);
  });

  it('exige une garde de rôle, sauf là où un autre contrôle est nommé', () => {
    const sansRole = routes
      .filter((r) => r.auth && r.roles.length === 0 && !TOUS_ROLES_CONNECTES[r.clef])
      .map((r) => r.clef);
    expect(sansRole).toEqual([]);
  });

  // Les statistiques et l'export portent sur tout le pays et classent les
  // maladies : ils sont a l'administration de la plateforme seule - ni le
  // directeur d'un etablissement, ni les soignants (2026-11-22).
  it("reserve les statistiques et l'export a l'administration de la plateforme", () => {
    const analytics = routes.filter((r) => r.clef.startsWith('analytics '));
    expect(analytics.map((r) => r.clef).sort()).toEqual([
      'analytics GET /alertes', 'analytics GET /audience', 'analytics GET /dashboard', 'analytics GET /export',
      'analytics GET /heatmap', 'analytics GET /plateforme', 'analytics GET /tendances', 'analytics GET /vaccinations/couverture',
    ]);
    for (const r of analytics) expect([r.clef, r.roles]).toEqual([r.clef, ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN']]);
  });

  it('reserve chaque route de course au role attendu', () => {
    const attendues: Record<string, string> = {
      'course GET /ouvertes': 'LIVREUR',
      'course POST /:id/offres': 'LIVREUR',
      'course GET /mes-courses': 'LIVREUR',
      'course GET /commande/:idCommande/offres': 'PATIENT',
      'course POST /commande/:idCommande/choisir': 'PATIENT',
      'course POST /:id/recu': 'PATIENT',
      'course POST /:id/renoncer': 'PATIENT',
      'course POST /:id/remettre': 'PHARMACIEN',
    };
    for (const [clef, role] of Object.entries(attendues)) {
      expect(routes.find((route) => route.clef === clef)?.roles).toEqual([role]);
    }
  });

  it('reserve le recrutement des livreurs aux administrations regionales et nationales', () => {
    const attendues: Record<string, string[]> = {
      'compte POST /livreurs': ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'],
      'compte GET /livreurs': ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'],
      'compte PATCH /livreurs/:id/activite': ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'],
    };
    for (const [clef, roles] of Object.entries(attendues)) {
      expect(routes.find((route) => route.clef === clef)?.roles).toEqual(roles);
    }
  });

  // **Une entrée périmée rouvre la porte en silence.** Si une route est
  // renommée, son inscription reste et ne protège plus rien ; la route
  // nouvelle, elle, n'est inscrite nulle part — mais une liste jamais relue
  // laisserait croire que le sujet est traité.
  it('aucune inscription ne vise une route qui n existe plus', () => {
    const clefs = new Set(routes.map((r) => r.clef));
    const perimees = [...Object.keys(PUBLIQUES), ...Object.keys(TOUS_ROLES_CONNECTES)].filter(
      (c) => !clefs.has(c)
    );
    expect(perimees).toEqual([]);
  });

  // Une raison vide, ou réduite à « ok », ne documente rien.
  it('chaque inscription porte une raison écrite', () => {
    const muettes = Object.entries({ ...PUBLIQUES, ...TOUS_ROLES_CONNECTES })
      .filter(([, raison]) => raison.trim().length < 20)
      .map(([clef]) => clef);
    expect(muettes).toEqual([]);
  });

  // Les deux listes disent des choses contraires : une route ne peut pas
  // être à la fois publique et réservée aux connectés.
  it('les deux listes ne se recouvrent pas', () => {
    const deuxFois = Object.keys(PUBLIQUES).filter((c) => c in TOUS_ROLES_CONNECTES);
    expect(deuxFois).toEqual([]);
  });
});
