// Les horaires d'ouverture d'une structure (officine, clinique, hopital,
// laboratoire), et l'etat qui en decoule.
//
// Le visiteur se deplace : savoir si c'est ouvert lui evite de traverser la
// ville pour trouver porte close. C'est la seule raison d'etre de ce fichier.
//
// **Un creneau par jour, ou ferme.** Les officines qui ferment a midi ne sont
// pas representables ici, et c'est assume : la saisie doublerait pour un cas
// minoritaire. Si le besoin se confirme, le format accepte un second creneau
// sans migration, puisqu'il vit en JSON.
//
// **Un creneau peut passer minuit (2026-12-16).** Le creneau commence le jour
// ou il est saisi, a l'heure d'ouverture :
//   - fermeture plus tard que l'ouverture : il finit le meme jour ;
//   - fermeture plus tot que l'ouverture : il finit le lendemain (une
//     pharmacie de nuit, 20:00 -> 08:00) ;
//   - fermeture egale a l'ouverture : il dure 24 heures (00:00 -> 00:00 :
//     les urgences d'un hopital, ouvertes toute la journee).
// Des creneaux qui se suivent sans trou ne ferment pas entre eux : sept jours
// a 24 heures, c'est « ouvert 24 h/24 ».
//
// **Le jour suit `Date.getDay()`** : 0 = dimanche, 6 = samedi. Toute autre
// convention obligerait a convertir a chaque lecture, et c'est la que se
// glissent les decalages d'un jour.

/** Un creneau, en heures locales : « 08:00 » a « 20:00 ». */
export interface Creneau {
  ouvre: string;
  ferme: string;
}

/** Les sept jours. Une entree absente ou nulle veut dire ferme. */
export type Horaires = Record<string, Creneau | null>;

export interface EtatOuverture {
  /** Null quand la structure n'a jamais saisi ses horaires : on ne devine pas. */
  ouvert: boolean | null;
  /**
   * L'heure de fermeture, quand c'est ouvert : celle du jour, ou celle du
   * lendemain matin pour un creneau de nuit. Nulle quand rien ne ferme.
   */
  fermeA: string | null;
  /** Ouvert sans interruption, toute la semaine : « ouvert 24 h/24 ». */
  permanent: boolean;
  /** Le prochain creneau, quand c'est ferme : « 0 » pour aujourd'hui. */
  prochaine: { dansJours: number; heure: string } | null;
  /**
   * A2 (2026-12-26) : la pharmacie est de garde. Elle est alors ouverte
   * jusqu'a `fin`, quoi que disent ses horaires ; `dansJours` : 0 si la garde
   * finit aujourd'hui, 1 demain.
   */
  garde?: { fin: string; dansJours: number } | null;
}

const HEURE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const JOUR = 24 * 60;
const SEMAINE = 7 * JOUR;

/** Les minutes depuis minuit, ou null si le format n'est pas une heure. */
export function enMinutes(heure: string): number | null {
  const m = HEURE.exec(heure.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** « 08:00 » depuis des minutes, ramenees dans la journee. */
function enHeure(minutes: number): string {
  const m = ((minutes % JOUR) + JOUR) % JOUR;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * Le debut et la duree d'un creneau, en minutes ; null s'il est illisible.
 * Une fermeture plus tot que l'ouverture finit le lendemain ; une fermeture
 * egale, 24 heures plus tard.
 */
function etendue(creneau: Creneau | null | undefined): { debut: number; duree: number } | null {
  if (!creneau) return null;
  const debut = enMinutes(creneau.ouvre);
  const fin = enMinutes(creneau.ferme);
  if (debut === null || fin === null) return null;
  const duree = fin > debut ? fin - debut : fin - debut + JOUR;
  return { debut, duree };
}

/**
 * Les horaires sont-ils utilisables ? Leve la liste des jours fautifs.
 *
 * Seule une heure illisible est fautive : depuis le 2026-12-16, une
 * fermeture plus tot que l'ouverture est un creneau de nuit, et une
 * fermeture egale, une journee entiere.
 */
export function joursInvalides(horaires: Horaires): string[] {
  const fautifs: string[] = [];
  for (const [jour, creneau] of Object.entries(horaires)) {
    if (creneau === null || creneau === undefined) continue;
    if (!etendue(creneau)) fautifs.push(jour);
  }
  return fautifs;
}

/** Les horaires d'un jour, en tolerant une entree absente. */
function creneauDu(horaires: Horaires, jour: number): Creneau | null {
  const c = horaires[String(((jour % 7) + 7) % 7)];
  return c ?? null;
}

/**
 * Ouvert maintenant ? Et sinon, quand ?
 *
 * `maintenant` est pris dans le fuseau du serveur, qui est celui du pays
 * installe : la plateforme sert un pays a la fois, et le visiteur est sur
 * place. Le jour de reference vient de la meme date, jamais d'ailleurs, sans
 * quoi « ferme le dimanche » tomberait un samedi soir.
 *
 * Les minutes se comptent depuis minuit aujourd'hui : le creneau d'hier
 * commence a -1440 + son ouverture, et peut deborder sur ce matin.
 */
export function etatOuverture(
  horaires: Horaires | null | undefined,
  maintenant: Date = new Date(),
): EtatOuverture {
  // Pas d'horaires saisis : on ne dit ni ouvert ni ferme. Afficher « ferme »
  // ferait fuir les clients d'une structure qui n'a rien rempli.
  if (!horaires || Object.keys(horaires).length === 0) {
    return { ouvert: null, fermeA: null, permanent: false, prochaine: null };
  }

  const jour = maintenant.getDay();
  const minutes = maintenant.getHours() * 60 + maintenant.getMinutes();

  /** Le creneau du jour `dans` (−1 : hier), en minutes depuis minuit aujourd'hui. */
  const plage = (dans: number): { debut: number; fin: number } | null => {
    const e = etendue(creneauDu(horaires, jour + dans));
    return e ? { debut: dans * JOUR + e.debut, fin: dans * JOUR + e.debut + e.duree } : null;
  };

  // Ouvert : par le creneau de la nuit d'hier, ou par celui d'aujourd'hui.
  // Le plus ancien d'abord : c'est de lui que part la chaine jusqu'a la fermeture.
  let dansOuvert: number | null = null;
  for (const dans of [-1, 0]) {
    const p = plage(dans);
    if (dansOuvert === null && p && minutes >= p.debut && minutes < p.fin) dansOuvert = dans;
  }

  if (dansOuvert !== null) {
    // L'heure de fermeture : la fin du creneau, prolongee tant que le jour
    // suivant ouvre avant (ou pile quand) celui-ci ferme.
    let fin = (plage(dansOuvert) as { fin: number }).fin;
    for (let dans = dansOuvert + 1; dans <= dansOuvert + 7; dans += 1) {
      const suivant = plage(dans);
      if (!suivant || suivant.debut > fin) break;
      fin = Math.max(fin, suivant.fin);
    }
    if (fin - minutes >= SEMAINE) {
      return { ouvert: true, fermeA: null, permanent: true, prochaine: null };
    }
    return { ouvert: true, fermeA: enHeure(fin), permanent: false, prochaine: null };
  }

  // Ferme : le prochain creneau, une semaine au plus. Au-dela, la structure
  // n'ouvre jamais et le dire serait plus juste que d'annoncer une date.
  for (let dans = 0; dans <= 7; dans += 1) {
    const p = plage(dans);
    if (!p || p.debut <= minutes) continue;
    return { ouvert: false, fermeA: null, permanent: false, prochaine: { dansJours: dans, heure: enHeure(p.debut) } };
  }

  return { ouvert: false, fermeA: null, permanent: false, prochaine: null };
}

/**
 * Les horaires tels qu'ils sortent de la base : du JSON, donc rien de sur.
 * Une forme inattendue est ignoree plutot que servie, sinon l'ecran afficherait
 * « ouvert » sur la foi de n'importe quoi.
 */
export function horairesDepuisLaBase(valeur: unknown): Horaires | null {
  if (!valeur || typeof valeur !== 'object' || Array.isArray(valeur)) return null;
  const propres: Horaires = {};
  for (const [jour, creneau] of Object.entries(valeur as Record<string, unknown>)) {
    if (!/^[0-6]$/.test(jour)) continue;
    if (creneau === null) {
      propres[jour] = null;
      continue;
    }
    if (typeof creneau !== 'object') continue;
    const { ouvre, ferme } = creneau as { ouvre?: unknown; ferme?: unknown };
    if (typeof ouvre !== 'string' || typeof ferme !== 'string') continue;
    if (enMinutes(ouvre) === null || enMinutes(ferme) === null) continue;
    propres[jour] = { ouvre, ferme };
  }
  return Object.keys(propres).length > 0 ? propres : null;
}
