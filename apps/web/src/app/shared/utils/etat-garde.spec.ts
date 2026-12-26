import { texteGarde } from './etat-garde';

const base = { ouvert: true, fermeA: '08:00', permanent: false, prochaine: null };

describe('texteGarde', () => {
  it('rien sans garde', () => {
    expect(texteGarde(base)).toBeNull();
    expect(texteGarde({ ...base, garde: null })).toBeNull();
  });
  it('ce soir, demain, ou tel jour', () => {
    expect(texteGarde({ ...base, garde: { fin: '2026-12-26T22:00:00.000Z', dansJours: 0 } })).toEqual({ cle: 'PUBLIC.MAP.ON_DUTY_UNTIL', heure: '22:00' });
    expect(texteGarde({ ...base, garde: { fin: '2026-12-27T08:00:00.000Z', dansJours: 1 } })).toEqual({ cle: 'PUBLIC.MAP.ON_DUTY_UNTIL_TOMORROW', heure: '08:00' });
    expect(texteGarde({ ...base, garde: { fin: '2026-12-29T08:00:00.000Z', dansJours: 3 } })).toEqual({ cle: 'PUBLIC.MAP.ON_DUTY_UNTIL_DAY', heure: '08:00', jour: '29/12' });
  });
});
