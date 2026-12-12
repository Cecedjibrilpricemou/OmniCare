// src/utils/relais-turn.util.ts
//
// Lot T4 (2026-12-12) : le relais TURN est-il en service ? Sans lui, beaucoup
// de reseaux ne se joignent pas, et la consultation en ligne reste fermee.
// A part, sans dependance, pour que les parametres puissent le lire.
import { env } from '../config/env';

export function relaisDisponible(): boolean {
  return env.TURN_URLS.some((u) => /^turns?:/.test(u)) && !!env.TURN_SECRET;
}
