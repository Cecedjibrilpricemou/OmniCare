import 'dotenv/config';
import { z } from 'zod';
import { adresseFacultative } from './adresse-facultative';
import { problemesDesSecrets } from './secrets-production';
import { transportDeProduction } from './transport-production';

/**
 * Validation des variables d'environnement au démarrage.
 *
 * L'application plante immédiatement (fail fast) si une variable
 * requise est manquante ou invalide, au lieu de crasher plus tard
 * de façon silencieuse.
 */

/**
 * Traite une variable presente mais vide comme absente.
 *
 * Un fichier `.env` recopie depuis `.env.example` laisse des lignes
 * `CLE=` : la variable existe alors, et vaut la chaine vide. Un schema
 * `.optional()` ne la voit pas comme absente et la valide quand meme —
 * `.email()` refuse la chaine vide, `coerce.number()` la lit comme zero.
 * L'API refusait de demarrer a cause d'une ligne que personne n'avait
 * remplie, ce qui est exactement le contraire d'« optionnel ».
 */
function videCommeAbsent<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema);
}

export const envSchema = z.object({
  // ─── Base de données ─────────────────────────────────
  DATABASE_URL: z.string().min(1, 'DATABASE_URL est obligatoire'),

  // ─── JWT ─────────────────────────────────────────────
  JWT_SECRET: z.string().min(16, 'JWT_SECRET doit contenir au moins 16 caracteres'),
  // Distinct de JWT_SECRET : signe avec le meme secret, un jeton de
  // rafraichissement passait pour un jeton d'acces.
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET doit contenir au moins 16 caracteres'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  // ─── Chiffrement des champs sensibles (AES-256-GCM) ──
  DB_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'DB_ENCRYPTION_KEY doit etre une chaine hexadecimale de 64 caracteres (32 octets)'),

  // Lot M6a (2026-12-06) : les fichiers de la messagerie, chiffres avec leur
  // propre cle, distincte de DB_ENCRYPTION_KEY. Sans elle, la messagerie
  // marche, mais refuse les fichiers.
  MESSAGERIE_FICHIERS_KEY: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() ? val.trim() : undefined),
    z.string().regex(/^[0-9a-fA-F]{64}$/, 'MESSAGERIE_FICHIERS_KEY doit etre une chaine hexadecimale de 64 caracteres (32 octets)').optional(),
  ),

  // ─── Lot M7 : le relais des appels (TURN) ─────────────
  // Les adresses STUN/TURN du relais, separees par des virgules, par exemple
  // « stun:turn.exemple.org:3478,turn:turn.exemple.org:3478?transport=udp ».
  // Vide : les appels essaient sans relais (ils passent mal derriere
  // certains reseaux de telephone).
  TURN_URLS: z.preprocess(
    (val) => (typeof val === 'string' ? val.split(',').map((s) => s.trim()).filter(Boolean) : []),
    z.array(z.string().regex(/^(stun|turn|turns):\S+$/, 'TURN_URLS : chaque adresse commence par stun:, turn: ou turns:, sans espace')),
  ),
  // Le secret partage avec le relais (static-auth-secret de coturn) : il sert
  // a fabriquer des mots de passe qui expirent. 32 caracteres au moins.
  TURN_SECRET: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() ? val.trim() : undefined),
    z.string().min(32, 'TURN_SECRET doit faire au moins 32 caracteres').optional(),
  ),

  // ─── Serveur ─────────────────────────────────────────
  PORT: z
    .string()
    .default('3000')
    .transform((val) => parseInt(val, 10))
    .refine((val) => val > 0 && val < 65536, 'PORT doit etre entre 1 et 65535'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  ALLOWED_ORIGINS: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() ? val : 'http://localhost:4200')
      .split(',')
      .map((s) => s.trim()),
    z.array(z.string().min(1))
  ),

  // ─── Courriel (optionnel en dev) ─────────────────────
  // `services/courriel.service.ts` prend le premier transport configure :
  // Brevo, puis un relais SMTP quelconque, puis Gmail. L'API de Brevo sort
  // sur le port 443, que les hebergeurs laissent ouvert, contrairement aux
  // ports SMTP qu'ils ferment souvent contre le pourriel.
  BREVO_API_KEY: z.string().optional(),

  // ─── IA (optionnelle) ────────────────────────────────
  // La cle de l'API Claude. Absente, la plateforme n'appelle aucune IA : la
  // lecture des factures se fait sur le serveur, gratuitement. Presente, la
  // facture (fournisseur, produits, prix - aucune donnee de patient) est lue
  // par Claude, qui lit mieux les photos (decision du 2026-11-21).
  ANTHROPIC_API_KEY: z.string().optional(),
  // L'assistant IA ouvert a tous les comptes : questions par personne et par
  // jour, pour tenir le cout. Sans cle, l'assistant n'apparait pas.
  ASSISTANT_QUESTIONS_PAR_JOUR: z.coerce.number().int().positive().max(1000).default(30),
  // Adresse d'expedition par defaut. Brevo refuse d'expedier depuis une
  // adresse qu'on n'a pas validee chez lui. Les reglages de la plateforme
  // passent devant, pour en changer sans redeployer.
  //
  // `videCommeAbsent` sur les deux lignes qui valident : une variable
  // presente mais laissee vide — le cas d'un .env recopie — arrive comme
  // une chaine vide, pas comme `undefined`. Sans cela, `.email()` echouerait
  // et `coerce.number()` lirait 0, et l'API refuserait de demarrer a cause
  // d'une ligne que personne n'a remplie.
  EMAIL_EXPEDITEUR: videCommeAbsent(z.string().email().optional()),
  // Ou arrivent les reponses. Le domaine qui expedie n'a pas forcement de
  // boite aux lettres : sans cette adresse, un patient qui repond a son code
  // ecrit dans le vide, et personne ne l'apprend.
  EMAIL_REPONSE: videCommeAbsent(z.string().email().optional()),
  // La boite de la structure par courriel (messagerie, lot 4) : le
  // sous-domaine dont Brevo recoit les courriels (ses MX menent a Brevo), et
  // le secret que Brevo joint a chaque envoi vers l'API. L'un ou l'autre
  // vide : aucune structure n'a d'adresse, et l'API refuse tout envoi.
  BOITE_DOMAINE: videCommeAbsent(z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i).optional()),
  BREVO_ENTRANT_SECRET: videCommeAbsent(z.string().optional()),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: videCommeAbsent(z.coerce.number().int().positive().optional()),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  GMAIL_USER: z.string().optional(),
  GMAIL_APP_PASSWORD: z.string().optional(),

  // ─── Limites de requetes (par fenetre de 15 minutes) ─
  // Valeurs de production par defaut. Les relever est un choix
  // d'exploitation : l'environnement E2E le fait, car un parcours de test
  // complet depasse 300 requetes en un quart d'heure.
  RATE_LIMIT_API_MAX: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(20),

  // ─── Mandataires devant l'API ───────────────────────
  // Le nombre de mandataires qui ajoutent une entree a `X-Forwarded-For`.
  // Derriere Traefik puis le nginx du site : 2. En developpement, l'API est
  // jointe directement : 0, et l'en-tete est alors ignore — ce qui est le
  // bon comportement, puisque n'importe qui pourrait l'envoyer.
  //
  // Une valeur trop haute ferait retenir une adresse fournie par le client.
  TRUST_PROXY: videCommeAbsent(z.coerce.number().int().min(0).max(10).default(0)),

  // ─── Redis (optionnel) ──────────────────────────────
  REDIS_URL: videCommeAbsent(z.string().url().optional()),

  // ─── Jobs ───────────────────────────────────────────
  ENABLE_JOBS: z
    .string()
    .optional()
    .transform((val) => val !== 'false'),
  VERBOSE_JOBS: z
    .string()
    .optional()
    .transform((val) => val === 'true'),

  // ─── Frontend URL (pour les liens dans les emails) ──
  FRONTEND_URL: z.string().default('http://localhost:4200'),
  // V2 : l'espace professionnel et le back-office (docs/V2-TROIS-ESPACES.md).
  // Vides tant qu'ils ne sont pas en ligne : les liens vont a FRONTEND_URL.
  PRO_URL: adresseFacultative('PRO_URL'),
  ADMIN_URL: adresseFacultative('ADMIN_URL'),

  // ─── Alertes de surveillance par e-mail (S7a) ────────
  // Elles partent aux super administrateurs actifs, et en plus a ces adresses
  // (separees par des virgules), facultatives.
  ALERTES_EMAILS: videCommeAbsent(z.string().optional()),
  // Les seuils sur 15 minutes (plus de N declenche l'alerte), et les exports
  // d'un meme compte sur une heure. Des points de depart, a reprendre apres
  // quelques semaines d'exploitation.
  ALERTE_SEUIL_CONNEXIONS_ECHOUEES: videCommeAbsent(z.coerce.number().int().min(1).default(30)),
  ALERTE_SEUIL_REFUS: videCommeAbsent(z.coerce.number().int().min(1).default(50)),
  ALERTE_SEUIL_ERREURS: videCommeAbsent(z.coerce.number().int().min(1).default(20)),
  ALERTE_SEUIL_EXPORTS: videCommeAbsent(z.coerce.number().int().min(1).default(5)),
  // L'etat des sauvegardes, partage en lecture seule par le service
  // sauvegarde (jamais les archives). Absent en developpement : rien n'est
  // verifie.
  ETAT_SAUVEGARDE_DIR: z.string().default('/etat-sauvegarde'),

  // ─── Anti-robot : Google reCAPTCHA v2, la case a cocher ──
  // Les deux cles se creent sur la console reCAPTCHA de Google (version 2,
  // « Je ne suis pas un robot »). Absentes : la case ne s'affiche pas et rien
  // n'est verifie (developpement, tests de parcours).
  RECAPTCHA_SITE_KEY: videCommeAbsent(z.string().min(20).max(100).optional()),
  RECAPTCHA_SECRET_KEY: videCommeAbsent(z.string().min(20).max(100).optional()),

  // ─── Connexion Google des patients (2026-12-30) ─────
  // Le client OAuth « Application Web » du projet Google Cloud d'OmniCare.
  // Absents : le bouton renvoie « indisponible », rien d'autre ne change.
  // GOOGLE_REDIRECT_URI : https://<site patient>/api/v1/auth/google/retour.
  GOOGLE_CLIENT_ID: videCommeAbsent(z.string().min(10).max(200).optional()),
  GOOGLE_CLIENT_SECRET: videCommeAbsent(z.string().min(10).max(200).optional()),
  GOOGLE_REDIRECT_URI: videCommeAbsent(z.string().url().optional()),

  // ─── Sentry (optionnel) ─────────────────────────────
  // `.env.example` promet « Vide = desactivee » depuis toujours ; le schema
  // refusait la ligne vide, et l'API ne demarrait pas.
  SENTRY_DSN: videCommeAbsent(z.string().url().optional()),

  // ─── OTP dev fallback ───────────────────────────────
  // Lu comme le lit `utils/otp-developpement.ts`, qui decide : **seul
  // « true » l'active**. Le schema disait l'inverse (« actif sauf false »), et
  // `.env.example` le repetait : une ligne absente coupait l'OTP en clair
  // alors que la documentation promettait le contraire.
  EMAIL_OTP_DEV_FALLBACK: z
    .string()
    .optional()
    .transform((val) => val === 'true'),
}).refine((e) => e.JWT_REFRESH_SECRET !== e.JWT_SECRET, {
  path: ['JWT_REFRESH_SECRET'],
  message: 'JWT_REFRESH_SECRET doit etre different de JWT_SECRET',
});

function validateEnv() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Variables d\'environnement invalides :');
    for (const issue of result.error.issues) {
      console.error(`   → ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
  }

  // S3 : en production, aucun secret publie dans le depot, ni faible, ni
  // partage entre deux usages.
  if (result.data.NODE_ENV === 'production') {
    const problemes = problemesDesSecrets(result.data);
    if (problemes.length) {
      console.error('❌ Secrets refuses en production :');
      for (const p of problemes) console.error(`   → ${p}`);
      process.exit(1);
    }
    // S3 : HTTPS partout. Corrige et signale, sans jamais arreter l'API.
    return transportDeProduction(result.data, (m) => console.warn(`⚠️  ${m}`));
  }

  return result.data;
}

export const env = validateEnv();
