import Redis from 'ioredis';
import { detecterEtPersisterAlertesEpidemiques } from './analytics.service';
import { verifierRappelsAEnvoyer } from './notification.service';
import { expirerSessionsUssd } from './ussd.service';
import { traiterAlertesCritiques } from './laboratoire.service';
import { conclureCommandesExpirees, elargirCommandesEnAttente, expirerPropositionsPartielles } from './commande.service';
import { conclureCoursesExpirees, elargirCoursesEnAttente } from './course.service';
import { getValeursParametres } from './parametres.service';
import { purgerEnvois, relancerEnvois } from './relance-envois.service';
import { rapprocherJoursManquants } from './rapprochement.service';
import { envoyerRappelsTeleconsultation } from './teleconsultation-accueil.service';
import { interrompreSeancesNonFaites } from './seance-video.service';
import { expirerSecondesChances, marquerAbsents, rembourserSansChoix } from './annulations-teleconsultation.service';
import { verifierSurveillance } from './alertes-surveillance.service';
import { expirerVentesEnAttente } from './vente.service';
import { envoyerResumesStock } from './notifications-structure.service';
import { envoyerRappelsGarde } from './gardes-pharmacie.service';
import { logger } from '../config/logger';

let started = false;
let redis: Redis | undefined;

function isVerboseJobsEnabled(): boolean {
  return process.env.VERBOSE_JOBS === 'true';
}

async function withOptionalRedisLock<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
  if (!redis) return fn();

  const lockKey = `baobaohealth:job-lock:${key}`;
  const acquired = await redis.set(lockKey, '1', 'EX', 60, 'NX');
  if (!acquired) return undefined;

  try {
    return await fn();
  } finally {
    await redis.del(lockKey);
  }
}

export function startBackgroundJobs() {
  if (started || process.env.ENABLE_JOBS === 'false') return;
  started = true;

  if (process.env.REDIS_URL) {
    redis = new Redis(process.env.REDIS_URL, { lazyConnect: true });
    redis.connect().catch((error: unknown) => {
      logger.warn('Redis indisponible, jobs en mode local', { error });
      redis = undefined;
    });
  }

  const runRappels = () => {
    void withOptionalRedisLock('rappels', async () => {
      const result = await verifierRappelsAEnvoyer();
      const hasWork = result.rendezVousARappeler > 0 || result.vaccinationsARappeler > 0;
      if (hasWork || isVerboseJobsEnabled()) {
        logger.info('[JOB] rappels verifies', result);
      }
    }).catch((error: unknown) => logger.error('[JOB] rappels failed', { error }));
  };

  const runAlertes = () => {
    void withOptionalRedisLock('alertes-epidemiques', async () => {
      const result = await detecterEtPersisterAlertesEpidemiques();
      if (result.total > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] alertes epidemiques', { total: result.total });
      }
    }).catch((error: unknown) => logger.error('[JOB] alertes failed', { error }));
  };

  const runUssdCleanup = () => {
    void withOptionalRedisLock('ussd-cleanup', async () => {
      const result = await expirerSessionsUssd();
      if (result.count > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] sessions ussd expirees', { count: result.count });
      }
    }).catch((error: unknown) => logger.error('[JOB] ussd cleanup failed', { error }));
  };

  // P9 : les SMS et courriels qui ne sont pas partis sont relances (1 min,
  // 10 min, 1 h), puis abandonnes et laisses a l'administration.
  const runEnvois = () => {
    void withOptionalRedisLock('relance-envois', async () => {
      const result = await relancerEnvois();
      if (result.partis > 0 || result.echecs > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] envois relances', result);
      }
    }).catch((error: unknown) => logger.error('[JOB] relance envois failed', { error }));
  };

  // Le registre des envois ne garde rien au-dela de 90 jours.
  const runPurgeEnvois = () => {
    void withOptionalRedisLock('purge-envois', async () => {
      const result = await purgerEnvois();
      if (result.supprimes > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] registre des envois purge', result);
      }
    }).catch((error: unknown) => logger.error('[JOB] purge envois failed', { error }));
  };

  // Resultats : escalade des alertes critiques sans accuse (EF-04-08), et
  // relance des medecins qui n'ont pas libere leurs resultats au patient
  // (addendum du 2026-09-28). Ce job ne rend jamais un resultat visible.
  const runCritiques = () => {
    void withOptionalRedisLock('resultats-critiques', async () => {
      const result = await traiterAlertesCritiques();
      if (result.escaladees > 0 || result.relancees > 0 || result.escaladesLiberation > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] resultats critiques', result);
      }
    }).catch((error: unknown) => logger.error('[JOB] resultats critiques failed', { error }));
  };

  // M5 : les appels restes sans preneur dans leur commune s'ouvrent a toute
  // la prefecture, au-dela du delai administrable (Parametres > Zones).
  const runElargissement = () => {
    void withOptionalRedisLock('elargissement', async () => {
      const { zones } = await getValeursParametres();
      const commandes = await elargirCommandesEnAttente(zones.delaiElargissementCommandeMinutes);
      const courses = await elargirCoursesEnAttente(zones.delaiElargissementCourseMinutes);
      if (commandes.elargies > 0 || courses.elargies > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] appels elargis a la prefecture', { commandes: commandes.elargies, courses: courses.elargies });
      }
      // R1 : au-dela du delai final, l'appel s'arrete au lieu d'attendre sans fin.
      const commandesConclues = await conclureCommandesExpirees(zones.delaiFinalCommandeMinutes);
      const coursesConclues = await conclureCoursesExpirees(zones.delaiFinalCourseMinutes);
      if (commandesConclues.conclues > 0 || coursesConclues.conclues > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] appels arretes au delai final', {
          commandes: commandesConclues.conclues, courses: coursesConclues.conclues,
        });
      }
      // Une proposition partielle sans reponse du patient sous deux heures :
      // la commande retourne au quartier, comme apres un refus. Apres la
      // conclusion des appels : une erreur ici ne la bloque pas.
      const propositions = await expirerPropositionsPartielles();
      if (propositions.expirees > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] propositions partielles expirees', propositions);
      }
    }).catch((error: unknown) => logger.error('[JOB] elargissement failed', { error }));
  };

  runRappels();
  runAlertes();
  runUssdCleanup();
  runCritiques();
  runElargissement();
  runEnvois();
  runPurgeEnvois();
  setInterval(runElargissement, 2 * 60 * 1000).unref();
  setInterval(runCritiques, 5 * 60 * 1000).unref();
  setInterval(runRappels, 60 * 60 * 1000).unref();
  setInterval(runAlertes, 6 * 60 * 60 * 1000).unref();
  setInterval(runUssdCleanup, 10 * 60 * 1000).unref();
  setInterval(runEnvois, 60 * 1000).unref();
  setInterval(runPurgeEnvois, 24 * 60 * 60 * 1000).unref();

  // Le rapprochement quotidien des paiements (EF-08-08) : chaque heure, la
  // veille et l'avant-veille si elles ne sont pas encore rapprochees. Un jour
  // rapproche ne se refait pas ; un serveur arrete une nuit rattrape le jour.
  const runRapprochement = () => {
    void withOptionalRedisLock('rapprochement', async () => {
      const faits = await rapprocherJoursManquants();
      if (faits > 0 || isVerboseJobsEnabled()) logger.info('[JOB] rapprochement des paiements', { jours: faits });
    }).catch((error: unknown) => logger.error('[JOB] rapprochement failed', { error }));
  };
  setInterval(runRapprochement, 60 * 60 * 1000).unref();

  // Lot B des parametres (2026-12-15) : le resume du stock, chaque matin a
  // partir de 7 h, aux pharmacies qui l'ont demande. Chaque heure : une
  // pharmacie ne le recoit qu'une fois par jour (la ligne est prise avant).
  const runResumesStock = () => {
    void withOptionalRedisLock('resumes-stock', async () => {
      const r = await envoyerResumesStock();
      if (r.envoyes > 0 || isVerboseJobsEnabled()) logger.info('[JOB] resumes du stock', r);
    }).catch((error: unknown) => logger.error('[JOB] resumes du stock failed', { error }));
  };
  setInterval(runResumesStock, 60 * 60 * 1000).unref();

  // A2 (2026-12-26) : la veille d'une garde, un rappel au titulaire de la
  // pharmacie. Chaque heure ; une garde n'a qu'un rappel (la ligne est prise avant).
  const runRappelsGarde = () => {
    void withOptionalRedisLock('rappels-garde', async () => {
      const r = await envoyerRappelsGarde();
      if (r.envoyes > 0 || isVerboseJobsEnabled()) logger.info('[JOB] rappels de garde', r);
    }).catch((error: unknown) => logger.error('[JOB] rappels de garde failed', { error }));
  };
  setInterval(runRappelsGarde, 60 * 60 * 1000).unref();

  // A1 (2026-12-13) : une vente mobile non payee en 30 minutes rend ses
  // boites au stock, apres une derniere relecture chez l'operateur.
  const runVentesEnAttente = () => {
    void withOptionalRedisLock('ventes-en-attente', async () => {
      const r = await expirerVentesEnAttente();
      if (r.payees > 0 || r.annulees > 0 || r.reportees > 0 || isVerboseJobsEnabled()) {
        logger.info('[JOB] ventes mobiles en attente', r);
      }
    }).catch((error: unknown) => logger.error('[JOB] ventes en attente failed', { error }));
  };
  setInterval(runVentesEnAttente, 5 * 60 * 1000).unref();

  // Lot T2 : les rappels des consultations en ligne, la veille et une heure
  // avant. Par e-mail et dans l'espace du patient, jamais par SMS.
  const runRappelsTeleconsultation = () => {
    void withOptionalRedisLock('rappels-teleconsultation', async () => {
      const r = await envoyerRappelsTeleconsultation();
      if (r.veille > 0 || r.uneHeure > 0 || isVerboseJobsEnabled()) logger.info('[JOB] rappels de teleconsultation', r);
      // Lot T4 : passee la fin prevue + 10 min, une seance jamais commencee
      // est interrompue ; l'accueil la reprogramme sans nouvelle facture.
      const interrompues = await interrompreSeancesNonFaites();
      if (interrompues > 0 || isVerboseJobsEnabled()) logger.info('[JOB] seances en ligne non faites', { interrompues });
      // Lot T6 : a H+15, jamais entre dans la salle : « Absent ».
      const absents = await marquerAbsents();
      if (absents > 0 || isVerboseJobsEnabled()) logger.info('[JOB] seances en ligne manquees', { absents });
      // Lot T6 : annulee par la clinique, payee, sans choix en 7 jours : remboursement entier.
      const sansChoix = await rembourserSansChoix();
      if (sansChoix > 0 || isVerboseJobsEnabled()) logger.info('[JOB] remboursements sans choix du patient', { sansChoix });
      // Seconde chance : pas de disponibilites en 7 jours, la regle d'absence s'applique.
      const expirees = await expirerSecondesChances();
      if (expirees > 0 || isVerboseJobsEnabled()) logger.info('[JOB] secondes chances expirees', { expirees });
    }).catch((error: unknown) => logger.error('[JOB] rappels de teleconsultation failed', { error }));
  };
  setInterval(runRappelsTeleconsultation, 5 * 60 * 1000).unref();

  // S7a (2026-12-13) : les alertes de surveillance, par e-mail aux super
  // administrateurs. Une seule copie de l'API les envoie (verrou Redis).
  const runSurveillance = () => {
    void withOptionalRedisLock('surveillance', () => verifierSurveillance())
      .catch((error: unknown) => logger.error('[JOB] alertes de surveillance failed', { error }));
  };
  setInterval(runSurveillance, 5 * 60 * 1000).unref();
}
