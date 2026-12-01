// L'heure de livraison (EF-10-09) : les memes regles que le serveur.
import { heuresProposees, joursProposes, jourEtHeure, libelleHeure, versIso } from './heure-livraison';

// Le 2 decembre 2026, 7 h 30 a Conakry (UTC).
const MAINTENANT = new Date('2026-12-02T07:30:00.000Z');

describe('heure de livraison', () => {
  it('propose par quart d heure, au plus tot une heure apres', () => {
    const heures = heuresProposees('2026-12-02', MAINTENANT);
    expect(heures[0]).toBe('08:30');
    expect(heures).toContain('08:45');
    expect(heures).toContain('10:00');
    expect(heures.at(-1)).toBe('21:00');
  });

  it('le lendemain commence a 7 h 00', () => {
    expect(heuresProposees('2026-12-03', MAINTENANT)[0]).toBe('07:00');
  });

  it('sept jours au plus : le huitieme jour s arrete a l heure du choix', () => {
    const jours = joursProposes(MAINTENANT);
    expect(jours[0]).toBe('2026-12-02');
    expect(jours.at(-1)).toBe('2026-12-09');
    expect(heuresProposees('2026-12-09', MAINTENANT).at(-1)).toBe('07:30');
  });

  it('un soir apres 20 h, aujourd hui n est plus propose', () => {
    expect(joursProposes(new Date('2026-12-02T20:10:00.000Z'))[0]).toBe('2026-12-03');
  });

  it('affiche 8 h 45 en francais, 8:45 en anglais', () => {
    expect(libelleHeure('08:45', 'fr')).toBe('8 h 45');
    expect(libelleHeure('08:45', 'en')).toBe('8:45');
    expect(versIso('2026-12-02', '08:45')).toBe('2026-12-02T08:45:00.000Z');
    expect(jourEtHeure('2026-12-02T10:00:00.000Z', 'fr')).toEqual({ jour: 'mercredi 2 décembre', heure: '10 h 00' });
  });
});
