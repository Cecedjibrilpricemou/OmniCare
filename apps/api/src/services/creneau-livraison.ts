// L'heure de livraison choisie par le patient (EF-10-09, 2026-12-02).
//
// Le patient ne dit pas « le matin » : il choisit une heure precise, 8 h 45 ou
// 10 h 00, que le livreur et la pharmacie voient. Les regles, les memes que
// l'ecran (CRENEAU_LIVRAISON, shared-types) :
//   - par pas de 15 minutes ;
//   - entre 7 h 00 et 21 h 00 ;
//   - au moins une heure apres le choix, le temps de preparer et de trouver
//     un livreur ;
//   - au plus sept jours a l'avance.
//
// **L'heure se lit en UTC.** La Guinee vit a l'heure de Greenwich, sans heure
// d'ete : l'heure UTC est l'heure de Conakry.
import { CRENEAU_LIVRAISON } from '@baobaoheath/shared-types';
import { ValidationError } from '../utils/app-error';

function enMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Verifie l'heure demandee et la rend sous forme de date ; refuse sinon, en disant pourquoi. */
export function verifierHeureLivraison(valeur: string | undefined | null, maintenant = new Date()): Date {
  if (!valeur) throw new ValidationError('Choisissez le jour et l heure de la livraison.');
  const heure = new Date(valeur);
  if (Number.isNaN(heure.getTime())) throw new ValidationError('Heure de livraison illisible.');

  const minutes = heure.getUTCHours() * 60 + heure.getUTCMinutes();
  if (heure.getUTCSeconds() !== 0 || heure.getUTCMilliseconds() !== 0 || minutes % CRENEAU_LIVRAISON.pasMinutes !== 0) {
    throw new ValidationError(`L heure se choisit par quart d heure (8 h 45, 10 h 00...).`);
  }
  if (minutes < enMinutes(CRENEAU_LIVRAISON.debut) || minutes > enMinutes(CRENEAU_LIVRAISON.fin)) {
    throw new ValidationError(`On livre entre ${CRENEAU_LIVRAISON.debut} et ${CRENEAU_LIVRAISON.fin}.`);
  }
  const ecart = heure.getTime() - maintenant.getTime();
  if (ecart < CRENEAU_LIVRAISON.delaiMinimumMinutes * 60_000) {
    throw new ValidationError('Choisissez une heure au moins une heure plus tard : la pharmacie doit preparer et trouver un livreur.');
  }
  if (ecart > CRENEAU_LIVRAISON.joursMaximum * 24 * 3_600_000) {
    throw new ValidationError(`On ne planifie pas une livraison a plus de ${CRENEAU_LIVRAISON.joursMaximum} jours.`);
  }
  return heure;
}
