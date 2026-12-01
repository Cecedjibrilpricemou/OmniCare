// L'heure de livraison (EF-10-09) : les choix proposes au patient et
// l'affichage de l'heure choisie, pour le patient, la pharmacie et le livreur.
//
// Les regles sont celles du serveur (CRENEAU_LIVRAISON). **Tout se calcule en
// UTC** : Conakry vit a l'heure de Greenwich, sans heure d'ete, donc l'heure
// UTC est l'heure affichee — quel que soit le fuseau du telephone.
import { CRENEAU_LIVRAISON } from '@baobaoheath/shared-types';

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;

function enMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** L'instant envoye au serveur pour un jour (AAAA-MM-JJ) et une heure (HH:MM). */
export function versIso(jour: string, heure: string): string {
  return `${jour}T${heure}:00.000Z`;
}

/** Les heures possibles ce jour-la, par quart d'heure, dans la fenetre permise. */
export function heuresProposees(jour: string, maintenant = new Date()): string[] {
  const plusTot = maintenant.getTime() + CRENEAU_LIVRAISON.delaiMinimumMinutes * MINUTE;
  const plusTard = maintenant.getTime() + CRENEAU_LIVRAISON.joursMaximum * JOUR;
  const heures: string[] = [];
  for (let m = enMinutes(CRENEAU_LIVRAISON.debut); m <= enMinutes(CRENEAU_LIVRAISON.fin); m += CRENEAU_LIVRAISON.pasMinutes) {
    const instant = new Date(versIso(jour, hhmm(m))).getTime();
    if (instant >= plusTot && instant <= plusTard) heures.push(hhmm(m));
  }
  return heures;
}

/** Les jours ou il reste au moins une heure possible, aujourd'hui compris. */
export function joursProposes(maintenant = new Date()): string[] {
  const jours: string[] = [];
  for (let i = 0; i <= CRENEAU_LIVRAISON.joursMaximum; i++) {
    const jour = new Date(maintenant.getTime() + i * JOUR).toISOString().slice(0, 10);
    if (heuresProposees(jour, maintenant).length > 0) jours.push(jour);
  }
  return jours;
}

/** « mardi 2 décembre » / « Tuesday, December 2 ». */
export function libelleJour(jour: string, langue: string): string {
  return new Intl.DateTimeFormat(langue === 'en' ? 'en-GB' : 'fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  }).format(new Date(`${jour}T12:00:00.000Z`));
}

/** « 8 h 45 » en francais, « 8:45 » en anglais. */
export function libelleHeure(heure: string, langue: string): string {
  const [h, m] = heure.split(':');
  return langue === 'en' ? `${Number(h)}:${m}` : `${Number(h)} h ${m}`;
}

/** Le jour et l'heure d'un instant renvoye par l'API, separes pour l'affichage. */
export function jourEtHeure(iso: string | Date, langue: string): { jour: string; heure: string } {
  const instant = new Date(iso).toISOString();
  return { jour: libelleJour(instant.slice(0, 10), langue), heure: libelleHeure(instant.slice(11, 16), langue) };
}
