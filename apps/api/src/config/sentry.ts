import * as Sentry from '@sentry/node';
import type { Event } from '@sentry/node';
import { logger } from './logger';
import { causeSeule } from '../utils/erreur-journal';

const sansRequete = (url: string) => url.split('?')[0]!;

/**
 * S3 (2026-12-07) : ce qui part chez Sentry, hors de la plateforme, ne porte
 * aucune donnee personnelle ni medicale.
 *
 * - Une erreur de la base recopie la requete et ses valeurs : on n'envoie que
 *   sa cause (la derniere ligne).
 * - De la requete HTTP, on ne garde que la methode et l'adresse sans ses
 *   parametres : ni corps, ni cookies, ni en-tetes, ni parametres de recherche.
 * - Les fils d'Ariane (breadcrumbs) perdent eux aussi leurs parametres.
 */
export function nettoyerEvenement<T extends Event>(evenement: T): T {
  const e = evenement;
  if (e.request) {
    e.request = {
      method: e.request.method,
      ...(e.request.url ? { url: sansRequete(e.request.url) } : {}),
    };
  }
  if (e.message) e.message = causeSeule(e.message);
  for (const valeur of e.exception?.values ?? []) {
    if (valeur.value) valeur.value = causeSeule(valeur.value);
  }
  if (e.extra && typeof e.extra['url'] === 'string') e.extra['url'] = sansRequete(e.extra['url']);
  if (e.user) e.user = e.user.id ? { id: e.user.id } : undefined;
  if (e.transaction) e.transaction = sansRequete(e.transaction);
  for (const miette of e.breadcrumbs ?? []) {
    if (miette.message) miette.message = causeSeule(miette.message);
    const url = miette.data?.['url'];
    if (typeof url === 'string' && miette.data) miette.data['url'] = sansRequete(url);
  }
  return evenement;
}

export function initSentry(dsn: string | undefined): void {
  if (!dsn) return;

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 0,
    // Ni adresse IP, ni cookies, ni utilisateur : c'est deja la valeur par
    // defaut, on l'ecrit pour qu'elle ne change pas avec une mise a jour.
    sendDefaultPii: false,
    beforeSend: (evenement) => nettoyerEvenement(evenement),
    beforeSendTransaction: (evenement) => nettoyerEvenement(evenement),
  });

  logger.info('Sentry error tracking initialise');
}

export function captureError(err: unknown, context?: Record<string, unknown>): void {
  if (Sentry.isInitialized()) {
    Sentry.withScope((scope) => {
      if (context) scope.setExtras(context);
      Sentry.captureException(err);
    });
  }
}

export { Sentry };
