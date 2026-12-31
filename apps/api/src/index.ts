import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import path from 'path';
import { env } from './config/env';
import { HSTS } from './config/transport-production';

import authRoutes from './routes/auth.routes';
import patientRoutes from './routes/patient.routes';
import consultationRoutes from './routes/consultation.routes';
import ordonnanceRoutes from './routes/ordonnance.routes';
import commandeRoutes from './routes/commande.routes';
import courseRoutes from './routes/course.routes';
import medicamentRoutes from './routes/medicament.routes';
import ascRoutes from './routes/asc.routes';
import medecinRoutes from './routes/medecin.routes';
import infirmierRoutes from './routes/infirmier.routes';
import paiementRoutes from './routes/paiement.routes';
import webhookChapChapRoutes from './routes/webhook-chapchap.routes';
import vaccinationRoutes from './routes/vaccination.routes';
import notificationRoutes from './routes/notification.routes';
import analyticsRoutes from './routes/analytics.routes';
import adminStructureRoutes from './routes/admin-structure.routes';
import pharmacienRoutes from './routes/pharmacien.routes';
import syncRoutes from './routes/sync.routes';
import fhirRoutes from './routes/fhir.routes';
import triageRoutes from './routes/triage.routes';
import privacyRoutes from './routes/privacy.routes';
import consentementRoutes from './routes/consentement.routes';
import brisDeGlaceRoutes from './routes/bris-de-glace.routes';
import ussdRoutes from './routes/ussd.routes';
import statsRoutes from './routes/stats.routes';
import uploadRoutes from './routes/upload.routes';
import parametresRoutes from './routes/parametres.routes';
import apparenceRoutes from './routes/apparence.routes';
import notificationsStructureRoutes from './routes/notifications-structure.routes';
import appareilsPersonnelRoutes from './routes/appareils-personnel.routes';
import exportStructureRoutes from './routes/export-structure.routes';
import enteteDocumentsRoutes from './routes/entete-documents.routes';
import profilStructureRoutes from './routes/profil-structure.routes';
import messagerieRoutes from './routes/messagerie.routes';
import boiteStructureRoutes from './routes/boite-structure.routes';
import hopitalRoutes from './routes/hopital.routes';
import caisseCliniqueRoutes from './routes/caisse-clinique.routes';
import litsRoutes from './routes/lits.routes';
import metiersRoutes from './routes/metiers.routes';
import hospitalisationRoutes from './routes/hospitalisation.routes';
import laboratoireRoutes from './routes/laboratoire.routes';
import resultatsRoutes from './routes/resultats.routes';
import assuranceRoutes from './routes/assurance.routes';
import referentielRoutes from './routes/referentiel.routes';
import geographieRoutes from './routes/geographie.routes';
import journalRoutes from './routes/journal.routes';
import envoisRoutes from './routes/envois.routes';
import rapprochementRoutes from './routes/rapprochement.routes';
import remboursementSeanceRoutes from './routes/remboursement-seance.routes';
import contactRoutes from './routes/contact.routes';
import visitesRoutes from './routes/visites.routes';
import suggestionsRechercheRoutes from './routes/suggestions-recherche.routes';
import qrRoutes from './routes/qr.routes';
import stockCliniqueRoutes from './routes/stock-clinique.routes';
import gardesPharmaciesRoutes from './routes/gardes-pharmacies.routes';
import documentsMedicauxRoutes from './routes/documents-medicaux.routes';
import materniteRoutes from './routes/maternite.routes';
import argentRoutes from './routes/argent.routes';
import demandeProduitRoutes from './routes/demande-produit.routes';
import demandeNomRoutes from './routes/demande-nom.routes';
import assistantRoutes from './routes/assistant.routes';
import rechercheRoutes from './routes/recherche.routes';
import compteRoutes from './routes/compte.routes';
import rgpdRoutes from './routes/rgpd.routes';
import demandeAgrementRoutes from './routes/demande-agrement.routes';
import candidatureLivreurRoutes from './routes/candidature-livreur.routes';
import identiteRoutes from './routes/identite.routes';
import santeRoutes from './routes/sante.routes';
import planDuSiteRoutes from './routes/plan-du-site.routes';
import { setupSwagger } from './config/swagger';
import { getIdentitePlateforme } from './services/parametres.service';
import { logger } from './config/logger';
import { toutVaBien, verifierDependances } from './services/sante.service';
import { initSentry, captureError } from './config/sentry';
import { initRedis, getRedis } from './config/redis';
import { auditRequest } from './services/audit.service';
import { startBackgroundJobs } from './services/job.service';
import { surveillerReponses } from './middlewares/surveillance.middleware';
import { globalErrorHandler } from './middlewares/error.middleware';
import { requestContextMiddleware } from './middlewares/request-context.middleware';
import { sansCache } from './middlewares/sans-cache.middleware';
import { entetesFichiersPublics, OPTIONS_FICHIERS_PUBLICS } from './middlewares/fichiers-publics.middleware';
import { createServer } from 'http';
import { initSocketServer } from './realtime/socket.server';
import { brancherMessagerie } from './realtime/messagerie.events';
import { brancherAppels } from './realtime/appels.events';

initSentry(env.SENTRY_DSN);

process.on('uncaughtException', (err) => {
  captureError(err, { type: 'uncaughtException' });
  logger.error('uncaughtException — shutting down', { error: err, stack: err.stack });
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  captureError(reason, { type: 'unhandledRejection' });
  logger.error('unhandledRejection — shutting down', { reason });
  process.exit(1);
});

const app = express();

// Combien de mandataires se trouvent devant l'API, et donc combien d'entrees
// de `X-Forwarded-For` viennent d'eux. En production : Traefik, puis le nginx
// qui sert le site — deux.
//
// Sans ce reglage, Express ignore l'en-tete et `req.ip` vaut l'adresse du
// dernier mandataire, la meme pour tout le monde. Trois consequences, toutes
// constatees au premier deploiement :
//   - la limite de debit compte les requetes de tous les visiteurs sur un
//     seul compteur : quelques officines qui travaillent ensemble se
//     bloquent mutuellement ;
//   - le journal des connexions et le journal d'audit enregistrent l'adresse
//     du mandataire, ce qui vide la tracabilite des acces aux dossiers ;
//   - le filtrage USSD par adresse compare la mauvaise adresse.
//
// Un nombre, et non `true` : Express remonte alors exactement ce nombre
// d'entrees depuis la fin de l'en-tete. Une adresse ajoutee par le client
// lui-meme se retrouve avant celles des mandataires et n'est jamais retenue,
// donc l'usurpation echoue. `true` ferait confiance a la premiere entree,
// celle que le client controle.
app.set('trust proxy', env.TRUST_PROXY);

// Shared Redis client (rate limiting + cache)
if (env.REDIS_URL) {
  initRedis(env.REDIS_URL);
}
const redisClient = getRedis();

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.RATE_LIMIT_API_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:api:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.RATE_LIMIT_AUTH_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:auth:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * Le depot d'une demande d'agrement.
 *
 * **La seule porte de l'API qui ecrive en base et sur le disque sans aucun
 * compte derriere.** Un depot accepte pese jusqu'a dix fichiers de cinq
 * megaoctets : le limiteur general de l'API, pense pour des requetes de
 * lecture, serait ici une invitation a remplir le disque.
 *
 * Dix par heure et par adresse, et non un ou deux : en Guinee, un quartier
 * entier peut sortir par la meme adresse chez l'operateur. Trop serre, le
 * limiteur bloquerait la deuxieme officine du quartier au lieu de l'abus.
 * Le service refuse par ailleurs une seconde demande tant que la premiere est
 * en cours d'examen, ce qui limite plus surement qu'un compteur d'adresses.
 */
const depotAgrementLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de demandes déposées depuis cette connexion. Réessayez dans une heure.',
  },
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:agrement:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * Le depot d'une candidature de livreur : meme logique, memes bornes que
 * celui des demandes d'agrement - six fichiers de cinq megaoctets sans aucun
 * compte derriere. Le service refuse en outre un second dossier pour un
 * telephone dont le premier est en cours d'examen.
 */
const depotLivreurLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de candidatures déposées depuis cette connexion. Réessayez dans une heure.',
  },
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:livreur:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * Le formulaire de contact de la page d'accueil : ecrit en base sans compte
 * derriere, donc une cible a spam. Cinq messages par heure et par adresse :
 * assez pour un visiteur qui se reprend, trop peu pour remplir la boite du
 * super administrateur.
 */
/**
 * Le compteur de visites (2026-12-07) : une page vue par navigation. Il a sa
 * propre limite et passe avant celle de l'API : sans cela, chaque page vue
 * mangerait le quota des requetes utiles, partage par tous ceux qui sortent
 * par la meme adresse. Au-dela, la page vue n'est simplement pas comptee.
 */
const visitesLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:visites:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * Les propositions pendant la frappe (2026-12-26) : une demande par lettre,
 * espacees par le site. Leur propre limite, avant celle de l'API, comme les
 * visites : 90 par minute laissent taper vite, pas aspirer le catalogue.
 */
const suggestionsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 90,
  standardHeaders: true,
  legacyHeaders: false,
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:suggestions:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de messages envoyés depuis cette connexion. Réessayez dans une heure.',
  },
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:contact:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * Le formulaire « Ecrire a la structure » (messagerie, lot 3) : meme cible a
 * spam que celui de contact, memes cinq messages par heure et par adresse.
 * Le service ajoute un plafond par structure et par jour.
 */
const boiteStructureLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de messages envoyés depuis cette connexion. Réessayez dans une heure.',
  },
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:boite-structure:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * Les pages ouvertes par un QR code (2026-12-04) : publiques. Un telephone
 * qui scanne en fait quelques-unes ; une rafale cherche a deviner des codes.
 */
const qrLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Trop de vérifications depuis cette connexion. Réessayez dans une minute.' },
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:qr:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * L'assistant IA : chaque question est payante. La limite par personne et
 * par jour est tenue par le service ; celle-ci retient les rafales.
 */
const assistantLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de questions en peu de temps. Patientez une minute.',
  },
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:assistant:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

/**
 * Lot T1 (2026-12-11) : le test de la connexion avant une consultation en
 * ligne. Chaque appel envoie 256 Ko : on retient les rafales, pas le patient
 * qui relance son test quelques fois.
 */
const testDebitLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de tests en peu de temps. Patientez quelques minutes.',
  },
  ...(redisClient && {
    store: new RedisStore({
      prefix: 'rl:test-debit:',
      sendCommand: async (...args: string[]) => redisClient!.call(args[0], ...args.slice(1)) as any,
    }),
  }),
});

// S3 (transport) : HSTS ecrit en clair plutot que laisse au defaut de helmet,
// pour qu'une mise a jour ne le change pas sans qu'on le voie. Un an, avec les
// sous-domaines (pro., admin.) ; pas de `preload`, qui ne se retire pas.
app.use(helmet({ strictTransportSecurity: HSTS }));

const corsOptions = {
  origin: env.ALLOWED_ORIGINS,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  // X-Recaptcha : le jeton de la case « Je ne suis pas un robot ».
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Recaptcha'],
  // Le front tourne sur une autre origine que l'API : sans cette ligne, un
  // `fetch` ne voit **aucun** en-tete hors de la liste sure du navigateur, et
  // un telechargement lance en XHR perd le nom du fichier propose par le
  // serveur (export du journal d'audit, comptes rendus). Constate le
  // 2026-10-03 : `Content-Disposition` arrivait a `null` cote navigateur
  // alors que le serveur l'envoyait correctement.
  exposedHeaders: ['Content-Disposition'],
};
app.use(cors(corsOptions));
app.use(requestContextMiddleware);
app.use(cookieParser());

// S3 : aucune reponse de l'API gardee par le navigateur, sauf les listes
// publiques (middlewares/sans-cache). En tete, pour couvrir toutes les routes.
app.use('/api/v1', sansCache);
// S7a : les refus, les erreurs et les exports, comptes pour les alertes.
app.use('/api/v1', surveillerReponses);

// Les rappels de la passerelle de paiement, **avant l'analyseur JSON global**.
// Leur signature porte sur les octets exacts du corps : laisser `express.json()`
// le remplacer par un objet rendrait la verification impossible, puisque
// re-serialiser produit d'autres octets. Cette route lit le corps brut
// elle-meme.
app.use('/api/v1/webhooks', webhookChapChapRoutes);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Fichiers uploadés : en-têtes de sécurité dans middlewares/fichiers-publics.
app.use(
  '/uploads',
  entetesFichiersPublics,
  express.static(path.join(process.cwd(), 'uploads'), OPTIONS_FICHIERS_PUBLICS),
);

app.use('/api/v1/visites', visitesLimiter, visitesRoutes);
app.use('/api/v1/recherche/suggestions', suggestionsLimiter, suggestionsRechercheRoutes);
// S7b : la sante publique, pour la surveillance de disponibilite. Avant le
// quota general : elle a le sien, et ne consomme pas celui des personnes.
app.use('/api/v1/sante', santeRoutes);
app.use('/api/v1', apiLimiter);
// Le plan du site du front-office (/sitemap.xml, 2026-12-28) : public, garde
// une heure. Avant le journal : une lecture de Google n'a rien a y faire.
app.use('/api/v1/plan-du-site', planDuSiteRoutes);

// La sante interne, pour le controle de Docker. Elle n'est pas joignable de
// l'exterieur (nginx ne relaie que /api/) : la surveillance de disponibilite
// lit /api/v1/sante.
app.get('/health', async (_req: Request, res: Response) => {
  const checks = await verifierDependances();
  const allOk = toutVaBien(checks);
  // Le nom vient des parametres ; si la base est injoignable on ne bloque
  // pas la reponse de sante pour autant.
  const nom = allOk ? await getIdentitePlateforme().then((i) => i.nom).catch(() => 'API') : 'API';
  res.status(allOk ? 200 : 503).json({
    success: allOk,
    message: allOk ? `${nom} API operationnelle` : 'Degraded',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
    checks,
  });
});

setupSwagger(app);

app.use('/api/v1', auditRequest);

// Le quota anti-force brute ne vise que les routes qui verifient un secret.
// Applique a tout /auth, il etait consomme par /refresh et /me — appelees a
// chaque chargement de page — et bloquait la connexion apres une dizaine de
// navigations. Les routes de session restent couvertes par apiLimiter.
const ROUTES_SENSIBLES = [
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/verify-otp',
  '/api/v1/auth/forgot-password',
  // Couvre aussi /reset-password/verify-code : app.use agit par prefixe.
  '/api/v1/auth/reset-password',
  '/api/v1/auth/change-password',
  // S1d : les deux routes qui verifient un code d'application.
  '/api/v1/auth/code-application/activer',
  '/api/v1/auth/code-application/codes-secours',
  // 2026-12-30 : tout le parcours Google (depart, retour, inscription).
  '/api/v1/auth/google',
  '/api/v1/pharmacien/ventes/:id/annuler',
];
for (const route of ROUTES_SENSIBLES) {
  app.use(route, authLimiter);
}

app.use('/api/v1/auth', authRoutes);
app.get('/api/v1/patients/me/teleconsultation/test-debit', testDebitLimiter);
app.use('/api/v1/patients', patientRoutes);
app.use('/api/v1/consultations', consultationRoutes);
app.use('/api/v1/ordonnances', ordonnanceRoutes);
app.use('/api/v1/commandes', commandeRoutes);
app.use('/api/v1/courses', courseRoutes);
app.use('/api/v1/medicaments', medicamentRoutes);
app.use('/api/v1/asc', ascRoutes);
app.use('/api/v1/medecin', medecinRoutes);
app.use('/api/v1/infirmier', infirmierRoutes);
app.use('/api/v1/paiements', paiementRoutes);
app.use('/api/v1/vaccinations', vaccinationRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/analytics', analyticsRoutes);
app.use('/api/v1/admin-structure', adminStructureRoutes);
app.use('/api/v1/pharmacien', pharmacienRoutes);
app.use('/api/v1/sync', syncRoutes);
app.use('/api/v1/fhir', fhirRoutes);
app.use('/api/v1/triage', triageRoutes);
app.use('/api/v1/privacy', privacyRoutes);
app.use('/api/v1/textes-consentement', consentementRoutes);
app.use('/api/v1/bris-de-glace', brisDeGlaceRoutes);
app.use('/api/v1/ussd', ussdRoutes);
app.use('/api/v1/stats', statsRoutes);
app.use('/api/v1/uploads', uploadRoutes);
app.use('/api/v1/parametres', parametresRoutes);
app.use('/api/v1/apparence', apparenceRoutes);
// Lot B des parametres (2026-12-15) : ce que la structure recoit par courriel.
app.use('/api/v1/notifications-structure', notificationsStructureRoutes);
// Lot C des parametres (2026-12-15) : les appareils connectes du personnel.
app.use('/api/v1/appareils-personnel', appareilsPersonnelRoutes);
// Lot C des parametres (2026-12-15) : les donnees de la structure en CSV.
app.use('/api/v1/export-structure', exportStructureRoutes);
// Lot C des parametres (2026-12-15) : l'en-tete des documents imprimes.
app.use('/api/v1/entete-documents', enteteDocumentsRoutes);
// Le profil de la structure (2026-12-05), par son responsable.
app.use('/api/v1/profil-structure', profilStructureRoutes);
// La messagerie interne d'une structure (2026-12-05).
app.use('/api/v1/messagerie', messagerieRoutes);
// Le limiteur serre ne couvre que l'envoi public, pas la lecture par l'equipe.
app.post('/api/v1/boite-structure/public/:id', boiteStructureLimiter);
app.use('/api/v1/boite-structure', boiteStructureRoutes);
// A1 : sans authentification, comme /parametres/publics.
app.use('/api/v1/recherche', rechercheRoutes);
app.use('/api/v1/hopital', hopitalRoutes);
// L argent des cliniques, lot 3 (2026-12-02) : la caisse.
app.use('/api/v1/caisse-clinique', caisseCliniqueRoutes);
// Lot 6b (2026-12-04) : le plan des lits, pour le personnel.
app.use('/api/v1/lits', litsRoutes);
// Les metiers de l'etablissement (2026-12-04) : ce que peut le compte connecte.
app.use('/api/v1/metiers', metiersRoutes);
// Lot 7a (2026-12-04) : l'hospitalisation.
app.use('/api/v1/hospitalisations', hospitalisationRoutes);
app.use('/api/v1/laboratoire', laboratoireRoutes);
app.use('/api/v1/resultats', resultatsRoutes);
app.use('/api/v1/assurance', assuranceRoutes);
app.use('/api/v1/referentiels', referentielRoutes);
app.use('/api/v1/geographie', geographieRoutes);
app.use('/api/v1/journal', journalRoutes);
app.use('/api/v1/envois', envoisRoutes);
app.use('/api/v1/rapprochement', rapprochementRoutes);
app.use('/api/v1/remboursements-seance', remboursementSeanceRoutes);
// Le limiteur serre ne couvre que l'envoi public, pas la lecture par l'admin.
app.post('/api/v1/contact', contactLimiter);
app.post('/api/v1/assistant/questions', assistantLimiter);
app.use('/api/v1/contact', contactRoutes);
app.use('/api/v1/qr', qrLimiter, qrRoutes);
app.use('/api/v1/stock-clinique', stockCliniqueRoutes);
// A2 (2026-12-26) : les gardes des pharmacies, vues par l'administration nationale.
app.use('/api/v1/gardes-pharmacies', gardesPharmaciesRoutes);
// A3 (2026-12-26) : compte rendu de sortie, certificats, arrets de travail.
app.use('/api/v1/documents-medicaux', documentsMedicauxRoutes);
app.use('/api/v1/maternite', materniteRoutes);
app.use('/api/v1/argent', argentRoutes);
app.use('/api/v1/demandes-produits', demandeProduitRoutes);
app.use('/api/v1/demandes-nom', demandeNomRoutes);
app.use('/api/v1/assistant', assistantRoutes);
app.use('/api/v1/comptes', compteRoutes);
app.use('/api/v1/demandes-rgpd', rgpdRoutes);
// Le limiteur serre ne couvre que le depot public, poste sur ce chemin exact.
// Monte sur le routeur entier, il aurait aussi compte les consultations de
// l'administration, qui ouvre des dizaines de dossiers dans une matinee.
app.post('/api/v1/demandes-agrement', depotAgrementLimiter);
app.use('/api/v1/demandes-agrement', demandeAgrementRoutes);
// Comme pour l'agrement, le limiteur serre ne couvre que le depot public.
app.post('/api/v1/livreurs/candidatures', depotLivreurLimiter);
app.use('/api/v1/livreurs/candidatures', candidatureLivreurRoutes);
app.use('/api/v1/identites', identiteRoutes);

// Route 404
app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'Route non trouvee' });
});

// Middleware global de gestion des erreurs
app.use(globalErrorHandler);

const httpServer = createServer(app);
initSocketServer(httpServer);
brancherMessagerie();
brancherAppels();

httpServer.listen(env.PORT, () => {
  logger.info(`Documentation API : http://localhost:${env.PORT}/api/docs`);
  logger.info(`API : http://localhost:${env.PORT}`);
  logger.info(`Environnement   : ${env.NODE_ENV}`);
  logger.info(`CORS origins    : ${env.ALLOWED_ORIGINS.join(', ')}`);
  logger.info(`WebSocket       : ws://localhost:${env.PORT}`);
  startBackgroundJobs();
});

export default app;
