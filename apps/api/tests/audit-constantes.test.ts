// Lot T4 (correction du 2026-12-12) : le journal d'audit ne recopie pas en
// clair la temperature et le poids que le patient declare avant sa
// consultation en ligne (POST /patients/me/teleconsultations/:id/constantes).
//
// Decision du 2026-12-12 : toutes les constantes vitales (cabinet, infirmier,
// triage) sont masquees a l'ecriture ; les anciennes lignes sont nettoyees par
// la migration 20261227100000 (tests/audit-constantes-nettoyage.test.ts).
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
  CLES_MASQUEES_RECENTES, CONSTANTES_VITALES, SENSITIVE_KEYS, auditRequest, sanitize,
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

  it('POST /consultations/:id/vitals : toutes les constantes du cabinet sont masquees', async () => {
    const corps = {
      temperature: 37.2, poidsKg: 64, tailleCm: 170, perimetreBrachial: 26, tensionSystolique: 128,
      tensionDiastolique: 82, frequenceCardiaque: 76, frequenceRespiratoire: 16, spo2: 97, glycemie: 5.4,
    };
    const ligne = await ligneEcrite('/api/v1/consultations/c-1/vitals', '/:id/vitals', corps, 'MEDECIN');
    for (const k of Object.keys(corps)) expect(ligne.metadonnees.body[k]).toBe('[REDACTED]');
    expect(Object.keys(corps).sort()).toEqual([...CONSTANTES_VITALES].sort());
  });

  it('le passage de l infirmier : constantes masquees, le reste garde', async () => {
    const ligne = await ligneEcrite('/api/v1/infirmier/visites/v-1/soins', '/visites/:id/soins',
      { tensionSystolique: 140, spo2: 92, glycemie: 7.1 }, 'INFIRMIER');
    expect(ligne.metadonnees.body).toEqual({ tensionSystolique: '[REDACTED]', spo2: '[REDACTED]', glycemie: '[REDACTED]' });
  });

  it('le triage : les constantes imbriquees sont masquees, a tout niveau', () => {
    const garde = sanitize({ body: { ageAnnees: 40, constantes: { temperature: 39.1, frequenceCardiaque: 120 } } }) as
      { body: { ageAnnees: number; constantes: Record<string, unknown> } };
    expect(garde.body.ageAnnees).toBe(40);
    expect(garde.body.constantes).toEqual({ temperature: '[REDACTED]', frequenceCardiaque: '[REDACTED]' });
  });

  it('ces cles sont a part des listes S3 et T1', () => {
    for (const k of CONSTANTES_VITALES) {
      expect(SENSITIVE_KEYS.has(k)).toBe(false);
      expect(CLES_MASQUEES_RECENTES.has(k)).toBe(false);
    }
  });
});
