// src/services/ia.service.ts
//
// Le point d'acces unique a l'IA (Claude) pour toute la plateforme.
//
// **Optionnel par construction** : sans `ANTHROPIC_API_KEY`, rien n'appelle
// l'IA et chaque usage a son chemin gratuit (la lecture des factures se fait
// sur le serveur). C'est l'exploitant qui decide de l'activer, en posant la
// cle ; c'est payant a l'usage, et ce qui est envoye sort de la plateforme.
// Chaque usage doit donc dire ce qu'il envoie.
//
// Le chat avec l'IA prevu pour les utilisateurs passera par ici aussi.
import Anthropic from '@anthropic-ai/sdk';

import { env } from '../config/env';

/** Le modele utilise par defaut. */
export const MODELE_IA = 'claude-opus-5-5';

let client: Anthropic | null = null;

export function iaDisponible(): boolean {
  return !!env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim() !== '';
}

/** Le client, cree a la premiere demande. A n'appeler qu'apres `iaDisponible()`. */
export function clientIa(): Anthropic {
  if (!iaDisponible()) throw new Error("L'IA n'est pas configuree (ANTHROPIC_API_KEY absente)");
  if (!client) client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY!.trim(), timeout: 90_000, maxRetries: 2 });
  return client;
}
