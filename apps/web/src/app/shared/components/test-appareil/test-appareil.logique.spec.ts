// Lot T1 (2026-12-11) : les regles du test de l'appareil, sans camera ni reseau.
import { aUnRelais, debitFaible, niveauSonore, resultatDuTest } from './test-appareil.logique';

describe('test de l’appareil : les règles', () => {
  it('le premier point en échec donne le résultat, la caméra d’abord', () => {
    expect(resultatDuTest({ camera: 'ok', micro: 'ok', connexion: 'ok' })).toBe('OK');
    expect(resultatDuTest({ camera: 'ko', micro: 'ko', connexion: 'ko' })).toBe('CAMERA_KO');
    expect(resultatDuTest({ camera: 'ok', micro: 'ko', connexion: 'ko' })).toBe('MICRO_KO');
    expect(resultatDuTest({ camera: 'ok', micro: 'ok', connexion: 'ko' })).toBe('CONNEXION_FAIBLE');
  });

  it('au-delà de 3 secondes pour 256 Ko, la connexion est faible', () => {
    expect(debitFaible(800)).toBe(false);
    expect(debitFaible(3000)).toBe(false);
    expect(debitFaible(3001)).toBe(true);
    expect(debitFaible(Number.NaN)).toBe(true);
  });

  it('le silence vaut 0, un signal fort approche 1', () => {
    expect(niveauSonore(new Uint8Array(512).fill(128))).toBe(0);
    const fort = new Uint8Array(512).map((_, i) => (i % 2 ? 255 : 0));
    expect(niveauSonore(fort)).toBeGreaterThan(0.9);
    expect(niveauSonore([])).toBe(0);
  });

  it('le relais ne s’essaie que s’il y en a un', () => {
    expect(aUnRelais([])).toBe(false);
    expect(aUnRelais([{ urls: ['stun:stun.exemple.org:3478'] }])).toBe(false);
    expect(aUnRelais([{ urls: 'turn:relais.exemple.org:3478', username: 'u', credential: 'c' }])).toBe(true);
  });
});
