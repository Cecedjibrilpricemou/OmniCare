// A2 (2026-12-26) : le texte d'une pharmacie de garde, le meme partout.
//
// Une pharmacie de garde est ouverte jusqu'a la fin de sa garde, quoi que
// disent ses horaires. On dit donc jusqu'a quand : ce soir, demain matin, ou
// tel jour pour un long week-end.
import type { EtatOuvertureView } from '@baobaoheath/shared-types';

export interface TexteGarde {
  cle: string;
  heure: string;
  /** « 29/12 », seulement quand la garde finit apres demain. */
  jour?: string;
}

export function texteGarde(o: EtatOuvertureView): TexteGarde | null {
  if (!o.garde) return null;
  const heure = o.garde.fin.slice(11, 16);
  if (o.garde.dansJours <= 0) return { cle: 'PUBLIC.MAP.ON_DUTY_UNTIL', heure };
  if (o.garde.dansJours === 1) return { cle: 'PUBLIC.MAP.ON_DUTY_UNTIL_TOMORROW', heure };
  return { cle: 'PUBLIC.MAP.ON_DUTY_UNTIL_DAY', heure, jour: `${o.garde.fin.slice(8, 10)}/${o.garde.fin.slice(5, 7)}` };
}
