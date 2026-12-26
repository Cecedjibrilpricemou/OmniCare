import { ceWeekEnd, cetteNuit, versChamp } from './gardes.component';

describe('gardes : les raccourcis', () => {
  it('versChamp donne le format du champ et de l API', () => {
    expect(versChamp(new Date('2026-12-27T20:00:00Z'))).toBe('2026-12-27T20:00');
  });

  it('cette nuit : 20 h ce soir jusqu a 8 h demain', () => {
    expect(cetteNuit(new Date('2026-12-26T10:00:00Z'))).toEqual({ debut: '2026-12-26T20:00', fin: '2026-12-27T08:00' });
  });

  it('cette nuit, deja apres 20 h : maintenant, au quart d heure suivant', () => {
    expect(cetteNuit(new Date('2026-12-26T21:07:00Z'))).toEqual({ debut: '2026-12-26T21:15', fin: '2026-12-27T08:00' });
  });

  it('ce week-end : samedi 20 h jusqu au lundi 8 h', () => {
    // Mercredi 23/12 -> samedi 26/12 ; samedi 26/12 -> le meme jour ; dimanche 27/12 -> le samedi suivant.
    expect(ceWeekEnd(new Date('2026-12-23T10:00:00Z'))).toEqual({ debut: '2026-12-26T20:00', fin: '2026-12-28T08:00' });
    expect(ceWeekEnd(new Date('2026-12-26T10:00:00Z'))).toEqual({ debut: '2026-12-26T20:00', fin: '2026-12-28T08:00' });
    expect(ceWeekEnd(new Date('2026-12-27T10:00:00Z'))).toEqual({ debut: '2027-01-02T20:00', fin: '2027-01-04T08:00' });
  });
});
