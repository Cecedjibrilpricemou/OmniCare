// Les horaires d'une officine : ce qu'on affiche a quelqu'un qui va se
// deplacer. Une erreur ici lui fait traverser la ville pour rien.
//
// Les dates des tests sont ecrites avec leur jour en commentaire : c'est la
// que se glissent les decalages d'un jour, et une date nue ne se relit pas.
import {
  enMinutes,
  etatOuverture,
  horairesDepuisLaBase,
  joursInvalides,
} from '../src/utils/horaires';
import type { Horaires } from '../src/utils/horaires';

// 0 = dimanche, comme Date.getDay(). Ouvert du lundi au samedi, ferme le
// dimanche : l'horaire d'une officine de quartier.
const SEMAINE: Horaires = {
  '0': null,
  '1': { ouvre: '08:00', ferme: '20:00' },
  '2': { ouvre: '08:00', ferme: '20:00' },
  '3': { ouvre: '08:00', ferme: '20:00' },
  '4': { ouvre: '08:00', ferme: '20:00' },
  '5': { ouvre: '08:00', ferme: '20:00' },
  '6': { ouvre: '09:00', ferme: '14:00' },
};

/** Une date locale, pour que les heures du test soient celles du serveur. */
const le = (iso: string) => new Date(iso);

describe('enMinutes', () => {
  it('lit une heure du jour', () => {
    expect(enMinutes('00:00')).toBe(0);
    expect(enMinutes('08:30')).toBe(510);
    expect(enMinutes('23:59')).toBe(1439);
  });

  it('refuse ce qui n est pas une heure', () => {
    for (const faux of ['24:00', '08:60', '8:00', '0800', '', 'midi', '08:0a', '08:00:00', 'vers 08:00']) {
      expect(enMinutes(faux)).toBeNull();
    }
  });
});

describe('joursInvalides', () => {
  it('accepte une semaine coherente', () => {
    expect(joursInvalides(SEMAINE)).toEqual([]);
  });

  it('accepte une fermeture avant l ouverture : un creneau de nuit', () => {
    // 2026-12-16 : la pharmacie de nuit, 20h -> 8h le lendemain.
    expect(joursInvalides({ '1': { ouvre: '20:00', ferme: '08:00' } })).toEqual([]);
  });

  it('accepte une fermeture egale a l ouverture : 24 heures', () => {
    expect(joursInvalides({ '1': { ouvre: '00:00', ferme: '00:00' } })).toEqual([]);
  });

  it('refuse une heure mal ecrite', () => {
    expect(joursInvalides({ '3': { ouvre: '8h', ferme: '20:00' } })).toEqual(['3']);
  });

  it('un jour ferme n est pas une erreur', () => {
    expect(joursInvalides({ '0': null })).toEqual([]);
  });
});

describe('etatOuverture : sans horaires saisis', () => {
  it('ne dit ni ouvert ni ferme', () => {
    // Afficher « ferme » ferait fuir les clients d'une officine qui n'a
    // simplement rien rempli.
    expect(etatOuverture(null).ouvert).toBeNull();
    expect(etatOuverture(undefined).ouvert).toBeNull();
    expect(etatOuverture({}).ouvert).toBeNull();
  });
});

describe('etatOuverture : pendant la journee', () => {
  it('ouvert en pleine journee, avec l heure de fermeture', () => {
    const e = etatOuverture(SEMAINE, le('2026-11-10T10:30:00')); // mardi
    expect(e.ouvert).toBe(true);
    expect(e.fermeA).toBe('20:00');
    expect(e.prochaine).toBeNull();
  });

  it('ouvert des la minute d ouverture', () => {
    expect(etatOuverture(SEMAINE, le('2026-11-10T08:00:00')).ouvert).toBe(true);
  });

  it('ferme a la minute de fermeture : la porte est close a 20h00', () => {
    const e = etatOuverture(SEMAINE, le('2026-11-10T20:00:00'));
    expect(e.ouvert).toBe(false);
  });

  it('avant l ouverture, renvoie a aujourd hui et non a demain', () => {
    const e = etatOuverture(SEMAINE, le('2026-11-10T06:00:00')); // mardi matin
    expect(e.ouvert).toBe(false);
    expect(e.prochaine).toEqual({ dansJours: 0, heure: '08:00' });
  });

  it('apres la fermeture, renvoie au lendemain', () => {
    const e = etatOuverture(SEMAINE, le('2026-11-10T21:00:00')); // mardi soir
    expect(e.prochaine).toEqual({ dansJours: 1, heure: '08:00' });
  });
});

describe('etatOuverture : les jours fermes', () => {
  it('le dimanche, renvoie au lundi', () => {
    const e = etatOuverture(SEMAINE, le('2026-11-15T11:00:00')); // dimanche
    expect(e.ouvert).toBe(false);
    expect(e.prochaine).toEqual({ dansJours: 1, heure: '08:00' });
  });

  it('le samedi soir, saute le dimanche ferme et vise le lundi', () => {
    // Le cas qui attrape les decalages d'un jour : samedi 15h, deja ferme
    // (14h), dimanche ferme, donc lundi — deux jours plus loin.
    const e = etatOuverture(SEMAINE, le('2026-11-14T15:00:00')); // samedi
    expect(e.prochaine).toEqual({ dansJours: 2, heure: '08:00' });
  });

  it('le samedi matin, l officine ouvre plus tard que les autres jours', () => {
    const e = etatOuverture(SEMAINE, le('2026-11-14T08:30:00')); // samedi
    expect(e.ouvert).toBe(false);
    expect(e.prochaine).toEqual({ dansJours: 0, heure: '09:00' });
    expect(etatOuverture(SEMAINE, le('2026-11-14T09:30:00')).ouvert).toBe(true);
  });

  it('une semaine entierement fermee ne promet aucune ouverture', () => {
    const fermee: Horaires = { '0': null, '1': null, '2': null, '3': null, '4': null, '5': null, '6': null };
    const e = etatOuverture(fermee, le('2026-11-10T10:00:00'));
    expect(e.ouvert).toBe(false);
    expect(e.prochaine).toBeNull();
  });

  it('un creneau illisible n est pas propose comme prochaine ouverture', () => {
    // Mercredi est mal saisi (en base, avant toute verification). Le proposer
    // enverrait quelqu'un devant une porte close : on passe au jour suivant.
    const bancale: Horaires = {
      '3': { ouvre: '8h', ferme: '20:00' },
      '4': { ouvre: '08:00', ferme: '20:00' },
    };
    const e = etatOuverture(bancale, le('2026-11-10T21:00:00')); // mardi soir
    expect(e.prochaine).toEqual({ dansJours: 2, heure: '08:00' });
  });

  it('un creneau illisible est ignore plutot que de dire « ouvert »', () => {
    const e = etatOuverture({ '2': { ouvre: 'matin', ferme: '20:00' } }, le('2026-11-10T10:00:00'));
    expect(e.ouvert).toBe(false);
  });
});

// 2026-12-16 : les creneaux qui passent minuit. Une pharmacie de nuit, les
// urgences d'un hopital : avant, ils ne se saisissaient pas.
describe('etatOuverture : la nuit et le 24 h/24', () => {
  // Une pharmacie de nuit : mardi 20h -> mercredi 8h, rien d'autre.
  const NUIT_DU_MARDI: Horaires = { '2': { ouvre: '20:00', ferme: '08:00' } };

  it('ouvert le soir meme, fermeture annoncee le lendemain matin', () => {
    const e = etatOuverture(NUIT_DU_MARDI, le('2026-11-10T23:00:00')); // mardi soir
    expect(e).toEqual({ ouvert: true, fermeA: '08:00', permanent: false, prochaine: null });
  });

  it('toujours ouvert apres minuit, par le creneau de la veille', () => {
    const e = etatOuverture(NUIT_DU_MARDI, le('2026-11-11T03:00:00')); // mercredi 3h
    expect(e.ouvert).toBe(true);
    expect(e.fermeA).toBe('08:00');
  });

  it('ferme a 8h le lendemain, et renvoie a la semaine suivante', () => {
    const e = etatOuverture(NUIT_DU_MARDI, le('2026-11-11T08:00:00')); // mercredi 8h
    expect(e.ouvert).toBe(false);
    expect(e.prochaine).toEqual({ dansJours: 6, heure: '20:00' });
  });

  it('avant le creneau de nuit, renvoie a ce soir', () => {
    const e = etatOuverture(NUIT_DU_MARDI, le('2026-11-10T15:00:00')); // mardi 15h
    expect(e.prochaine).toEqual({ dansJours: 0, heure: '20:00' });
  });

  it('sept jours de 00:00 a 00:00 : ouvert 24 h/24, sans heure de fermeture', () => {
    const toujours: Horaires = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((j) => [j, { ouvre: '00:00', ferme: '00:00' }]));
    for (const quand of ['2026-11-10T00:00:00', '2026-11-12T13:37:00', '2026-11-15T23:59:00']) {
      expect(etatOuverture(toujours, le(quand))).toEqual({ ouvert: true, fermeA: null, permanent: true, prochaine: null });
    }
  });

  it('24 h du lundi au samedi : ferme a minuit le samedi', () => {
    const semaine: Horaires = Object.fromEntries(['1', '2', '3', '4', '5', '6'].map((j) => [j, { ouvre: '00:00', ferme: '00:00' }]));
    const e = etatOuverture(semaine, le('2026-11-12T10:00:00')); // jeudi
    expect(e).toEqual({ ouvert: true, fermeA: '00:00', permanent: false, prochaine: null });
    expect(etatOuverture(semaine, le('2026-11-15T10:00:00')).prochaine).toEqual({ dansJours: 1, heure: '00:00' }); // dimanche
  });

  it('des creneaux qui se chevauchent ne ferment pas entre eux', () => {
    // Lundi 8h -> mardi 8h (24 h), puis mardi 6h -> 22h : ouvert jusqu'a mardi 22h.
    const relais: Horaires = { '1': { ouvre: '08:00', ferme: '08:00' }, '2': { ouvre: '06:00', ferme: '22:00' } };
    const e = etatOuverture(relais, le('2026-11-10T07:00:00')); // mardi 7h
    expect(e).toEqual({ ouvert: true, fermeA: '22:00', permanent: false, prochaine: null });
  });

  it('un creneau qui finit a minuit enchaine avec celui qui ouvre a minuit', () => {
    // Lundi 8h -> minuit, puis mardi minuit -> 8h : ouvert jusqu'a mardi 8h.
    const enchaine: Horaires = { '1': { ouvre: '08:00', ferme: '00:00' }, '2': { ouvre: '00:00', ferme: '08:00' } };
    expect(etatOuverture(enchaine, le('2026-11-09T19:00:00')).fermeA).toBe('08:00'); // lundi soir
  });

  it('un trou entre deux creneaux ferme bien la porte', () => {
    // Lundi 8h -> 20h, mardi minuit -> 8h : ferme a 20h le lundi.
    const trou: Horaires = { '1': { ouvre: '08:00', ferme: '20:00' }, '2': { ouvre: '00:00', ferme: '08:00' } };
    expect(etatOuverture(trou, le('2026-11-09T19:00:00')).fermeA).toBe('20:00');
    expect(etatOuverture(trou, le('2026-11-09T21:00:00')).prochaine).toEqual({ dansJours: 1, heure: '00:00' });
  });
});

describe('horairesDepuisLaBase', () => {
  it('garde ce qui est exploitable', () => {
    expect(horairesDepuisLaBase({ '1': { ouvre: '08:00', ferme: '20:00' }, '0': null })).toEqual({
      '1': { ouvre: '08:00', ferme: '20:00' },
      '0': null,
    });
  });

  it('ecarte un jour hors de la semaine', () => {
    expect(horairesDepuisLaBase({ '9': { ouvre: '08:00', ferme: '20:00' } })).toBeNull();
  });

  it('ecarte une heure qui n en est pas une', () => {
    expect(horairesDepuisLaBase({ '1': { ouvre: 'matin', ferme: '20:00' } })).toBeNull();
  });

  it('ecarte ce qui n est pas un objet de jours', () => {
    expect(horairesDepuisLaBase(null)).toBeNull();
    expect(horairesDepuisLaBase('08:00-20:00')).toBeNull();
    expect(horairesDepuisLaBase([{ ouvre: '08:00', ferme: '20:00' }])).toBeNull();
  });
});
