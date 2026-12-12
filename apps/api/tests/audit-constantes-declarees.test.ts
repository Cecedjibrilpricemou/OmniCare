// Lot T4 (correction du 2026-12-12) : le journal d'audit ne recopie pas en
// clair la temperature et le poids que le patient declare avant sa
// consultation en ligne (POST /patients/me/teleconsultations/:id/constantes).
//
// Les memes cles arrivent aussi des constantes saisies au cabinet et par
// l'infirmier : elles sont donc deja en clair dans d'anciennes lignes. Ces
// anciennes lignes ne sont PAS nettoyees sans l'accord du responsable : les
// cles restent hors de la liste de la migration S3 (20261222100000).
import type { AuthRequest } from '../src/middlewares/auth.middleware';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    journalAudit: { create: jest.fn().mockResolvedValue({}) },
    patientProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    consultation: { findUnique: jest.fn().mockResolvedValue(null) },
    episodeSoins: { findUnique: jest.fn().mockResolvedValue(null) },
    rendezVous: { findUnique: jest.fn().mockResolvedValue(null) },
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('../src/utils/request-context', () => ({ getRequestId: () => 'req-test' }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { journalAudit: { create: M } };
};

import {
  CLES_MASQUEES_RECENTES, CLES_MASQUEES_SANS_NETTOYAGE, SENSITIVE_KEYS, auditRequest, sanitize,
} from '../src/services/audit.service';

async function ligneEcrite(originalUrl: string, path: string, body: Record<string, unknown>, role = 'PATIENT') {
  const ecouteurs: (() => void)[] = [];
  const req = {
    method: 'POST', originalUrl, path, route: { path }, params: { id: 'rdv-1' }, query: {}, body,
    get: () => undefined, ip: '10.0.0.1',
    user: { userId: 'u1', role, sessionId: 's1' },
  } as unknown as AuthRequest;
  const res = {
    statusCode: 200,
    on: (evenement: string, f: () => void) => { if (evenement === 'finish') ecouteurs.push(f); },
  } as unknown as Parameters<typeof auditRequest>[1];
  auditRequest(req, res, () => undefined);
  for (const f of ecouteurs) f();
  await new Promise((r) => setImmediate(r));
  return prisma.journalAudit.create.mock.calls[0]![0].data as { metadonnees: { body: Record<string, unknown> } };
}

beforeEach(() => jest.clearAllMocks());

describe('les constantes declarees par le patient ne vont pas en clair au journal', () => {
  it('POST /me/teleconsultations/:id/constantes : temperature et poids masques', async () => {
    const ligne = await ligneEcrite(
      '/api/v1/patients/me/teleconsultations/rdv-1/constantes',
      '/me/teleconsultations/:id/constantes',
      { temperature: 38.5, poidsKg: 70 },
    );
    expect(ligne.metadonnees.body).toEqual({ temperature: '[REDACTED]', poidsKg: '[REDACTED]' });
    expect(JSON.stringify(ligne)).not.toMatch(/38\.5|"poidsKg":70/);
  });

  it('les nouvelles constantes du cabinet sont masquees de la meme facon', () => {
    const garde = sanitize({ body: { temperature: 37.2, poidsKg: 64, tailleCm: 170 } }) as { body: Record<string, unknown> };
    expect(garde.body['temperature']).toBe('[REDACTED]');
    expect(garde.body['poidsKg']).toBe('[REDACTED]');
  });

  it('ces cles restent hors de la liste nettoyee par la migration S3 : les anciennes lignes ne sont pas touchees', () => {
    for (const k of CLES_MASQUEES_SANS_NETTOYAGE) {
      expect(SENSITIVE_KEYS.has(k)).toBe(false);
      expect(CLES_MASQUEES_RECENTES.has(k)).toBe(false);
    }
  });
});
