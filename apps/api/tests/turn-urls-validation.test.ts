// TURN_URLS : la regle de validation refusait toute adresse contenant la
// lettre « s » (`[^s]` au lieu d'un « pas d'espace »). L'adresse du mode
// d'emploi (« ?transport=udp ») empechait donc l'API de demarrer.
process.env['DATABASE_URL'] ??= 'postgresql://u:p@localhost:5432/test';
process.env['JWT_SECRET'] ??= 'secret-de-test-au-moins-32-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'autre-secret-de-test-au-moins-32-car';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);

import { envSchema } from '../src/config/env';

const turnUrls = envSchema.shape.TURN_URLS;

describe('TURN_URLS', () => {
  it('accepte les adresses du mode d emploi, transport compris', () => {
    const r = turnUrls.safeParse(
      'stun:179.0.2.10:3478,turn:179.0.2.10:3478?transport=udp,turn:179.0.2.10:3478?transport=tcp',
    );
    expect(r.success).toBe(true);
    expect(r.data).toEqual([
      'stun:179.0.2.10:3478',
      'turn:179.0.2.10:3478?transport=udp',
      'turn:179.0.2.10:3478?transport=tcp',
    ]);
  });

  it('accepte un nom de domaine qui contient des « s »', () => {
    expect(turnUrls.safeParse('turns:relais.sante.example.org:5349').success).toBe(true);
  });

  it('vide : aucune adresse', () => {
    expect(turnUrls.safeParse('').data).toEqual([]);
    expect(turnUrls.safeParse(undefined).data).toEqual([]);
  });

  it('refuse un autre schema ou une adresse avec un espace', () => {
    expect(turnUrls.safeParse('http://relais.example.org').success).toBe(false);
    expect(turnUrls.safeParse('turn:relais example.org:3478').success).toBe(false);
  });
});
