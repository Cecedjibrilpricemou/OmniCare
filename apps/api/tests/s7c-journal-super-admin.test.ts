// S7c : le journal du super admin — qui, quoi, quand, d'ou.
//
// Trois lectures ajoutees a la page Journal : l'appareil de chaque ligne du
// journal, l'historique des connexions et celui des alertes de surveillance.
// Ce qu'on eprouve surtout ici : ce qui n'en sort PAS — l'identifiant tape
// lors d'un echec, la cle anti-doublon d'une alerte.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    journalAudit: { findMany: jest.fn(), count: jest.fn() },
    evenementConnexion: { findMany: jest.fn(), count: jest.fn() },
    alerteSurveillance: { findMany: jest.fn(), count: jest.fn() },
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    journalAudit: { findMany: M; count: M };
    evenementConnexion: { findMany: M; count: M };
    alerteSurveillance: { findMany: M; count: M };
  };
};

import {
  construireFiltreConnexions,
  exporterCsv,
  listerAlertes,
  rechercher,
  rechercherConnexions,
} from '../src/services/journal.service';
import { filtreAlertesSchema, filtreConnexionsSchema } from '../src/validators/api.schemas';
import { ValidationError } from '../src/utils/app-error';

const MAINTENANT = new Date('2026-12-13T12:00:00.000Z');
const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; SM-A146P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

beforeEach(() => {
  jest.resetAllMocks();
  for (const table of Object.values(prisma)) {
    table.findMany.mockResolvedValue([]);
    table.count.mockResolvedValue(0);
  }
});

// ── Le journal : d'ou ────────────────────────────────────────────────

const LIGNE = {
  id: 'j1',
  action: 'GET /:id',
  ressource: 'patients',
  idRessource: 'p1',
  statutHttp: 200,
  ipAdresse: '41.223.50.7',
  userAgent: CHROME_WINDOWS,
  creeLe: new Date('2026-12-13T10:00:00.000Z'),
  idUtilisateur: 'u1',
  idPatientConcerne: 'p1',
  utilisateur: { prenom: 'David', nom: 'Camara', role: 'MEDECIN' },
  patientConcerne: { utilisateur: { prenom: 'Maomou', nom: 'Conde' } },
};

describe('le journal dit d ou vient chaque action', () => {
  it('lit l en-tete User-Agent', async () => {
    prisma.journalAudit.findMany.mockResolvedValue([LIGNE]);
    prisma.journalAudit.count.mockResolvedValue(1);
    await rechercher({}, MAINTENANT);
    const [args] = prisma.journalAudit.findMany.mock.calls[0] as [{ select: Record<string, unknown> }];
    expect(args.select['userAgent']).toBe(true);
  });

  it('rend l adresse IP, l appareil lisible et l en-tete complet', async () => {
    prisma.journalAudit.findMany.mockResolvedValue([LIGNE]);
    prisma.journalAudit.count.mockResolvedValue(1);
    const page = await rechercher({}, MAINTENANT);
    expect(page.lignes[0]).toMatchObject({
      ipAdresse: '41.223.50.7',
      navigateur: 'Chrome',
      systeme: 'Windows',
      userAgent: CHROME_WINDOWS,
    });
  });

  it('laisse l appareil a null quand l en-tete manque', async () => {
    prisma.journalAudit.findMany.mockResolvedValue([{ ...LIGNE, userAgent: null }]);
    prisma.journalAudit.count.mockResolvedValue(1);
    const page = await rechercher({}, MAINTENANT);
    expect(page.lignes[0]).toMatchObject({ userAgent: null, navigateur: null, systeme: null });
  });

  // `metadonnees` porte la requete entiere : elle ne sert pas un tableau.
  it('ne lit toujours pas les metadonnees de la requete', async () => {
    await rechercher({}, MAINTENANT);
    const [args] = prisma.journalAudit.findMany.mock.calls[0] as [{ select: Record<string, unknown> }];
    expect(args.select['metadonnees']).toBeUndefined();
  });

  it('l export porte l appareil', async () => {
    prisma.journalAudit.count.mockResolvedValue(1);
    prisma.journalAudit.findMany.mockResolvedValue([LIGNE]);
    const csv = await exporterCsv({}, MAINTENANT);
    expect(csv).toContain('Appareil');
    expect(csv).toContain('Chrome/131');
  });
});

// ── Les connexions ───────────────────────────────────────────────────

const CONNEXION = {
  id: 'c1',
  type: 'CONNEXION_REUSSIE',
  ipAdresse: '41.223.50.7',
  userAgent: CHROME_ANDROID,
  creeLe: new Date('2026-12-13T09:00:00.000Z'),
  utilisateur: { id: 'u1', prenom: 'Aissatou', nom: 'Barry', role: 'ADMIN_STRUCTURE' },
};

describe('construireFiltreConnexions', () => {
  it('remonte 30 jours quand aucune date n est donnee', () => {
    const f = construireFiltreConnexions({}, MAINTENANT) as { creeLe: { gte: Date } };
    expect(f.creeLe.gte.toISOString()).toBe('2026-11-13T12:00:00.000Z');
  });

  it('inclut la journee entiere en borne haute', () => {
    const f = construireFiltreConnexions({ au: '2026-12-10' }, MAINTENANT) as { creeLe: { lte: Date } };
    expect(f.creeLe.lte.toISOString()).toBe('2026-12-10T23:59:59.999Z');
  });

  it('refuse un intervalle a l envers', () => {
    expect(() => construireFiltreConnexions({ du: '2026-12-10', au: '2026-12-01' }, MAINTENANT))
      .toThrow(ValidationError);
  });

  it('filtre sur la personne et sur le type', () => {
    const f = construireFiltreConnexions({ idUtilisateur: 'u1', type: 'DECONNEXION' }, MAINTENANT);
    expect(f).toMatchObject({ idUtilisateur: 'u1', type: 'DECONNEXION' });
  });

  it('« echecs seulement » garde les mots de passe et les codes faux', () => {
    const f = construireFiltreConnexions({ echecsSeulement: true }, MAINTENANT);
    expect(f.type).toEqual({ in: ['ECHEC_AUTHENTIFICATION', 'ECHEC_CODE'] });
  });

  // Les deux criteres ensemble ne doivent pas rendre une liste vide en
  // silence : le type precis l'emporte.
  it('un type precis l emporte sur « echecs seulement »', () => {
    const f = construireFiltreConnexions({ type: 'ECHEC_CODE', echecsSeulement: true }, MAINTENANT);
    expect(f.type).toBe('ECHEC_CODE');
  });
});

describe('rechercherConnexions', () => {
  it('rend qui, quand, d ou, du plus recent au plus ancien', async () => {
    prisma.evenementConnexion.findMany.mockResolvedValue([CONNEXION]);
    prisma.evenementConnexion.count.mockResolvedValue(1);
    const page = await rechercherConnexions({}, MAINTENANT);
    const [args] = prisma.evenementConnexion.findMany.mock.calls[0] as [{ orderBy: unknown }];
    expect(args.orderBy).toEqual({ creeLe: 'desc' });
    expect(page.lignes[0]).toEqual({
      id: 'c1',
      type: 'CONNEXION_REUSSIE',
      creeLe: '2026-12-13T09:00:00.000Z',
      ipAdresse: '41.223.50.7',
      userAgent: CHROME_ANDROID,
      navigateur: 'Chrome',
      systeme: 'Android',
      utilisateur: { id: 'u1', prenom: 'Aissatou', nom: 'Barry', role: 'ADMIN_STRUCTURE' },
    });
    expect(page.meta).toEqual({ total: 1, page: 1, limit: 50, totalPages: 1 });
  });

  // L'identifiant tape n'est garde qu'en empreinte, et l'empreinte ne quitte
  // pas la base : un email mal tape n'a pas a s'afficher sur un ecran.
  it('ne lit jamais l empreinte de l identifiant tape', async () => {
    await rechercherConnexions({}, MAINTENANT);
    const [args] = prisma.evenementConnexion.findMany.mock.calls[0] as [{ select: Record<string, unknown> }];
    expect(args.select['identifiantHash']).toBeUndefined();
  });

  it('un identifiant inconnu rend une personne nulle, sans rien d autre', async () => {
    prisma.evenementConnexion.findMany.mockResolvedValue([
      { ...CONNEXION, type: 'ECHEC_AUTHENTIFICATION', utilisateur: null, identifiantHash: 'abc' },
    ]);
    prisma.evenementConnexion.count.mockResolvedValue(1);
    const page = await rechercherConnexions({}, MAINTENANT);
    expect(page.lignes[0]?.utilisateur).toBeNull();
    expect(JSON.stringify(page)).not.toContain('abc');
  });

  it('ne rend ni l email ni le telephone de la personne', async () => {
    await rechercherConnexions({}, MAINTENANT);
    const [args] = prisma.evenementConnexion.findMany.mock.calls[0] as [
      { select: { utilisateur: { select: Record<string, unknown> } } },
    ];
    expect(Object.keys(args.select.utilisateur.select).sort()).toEqual(['id', 'nom', 'prenom', 'role']);
  });

  it('pagine, et plafonne la taille de page', async () => {
    prisma.evenementConnexion.count.mockResolvedValue(1000);
    const page = await rechercherConnexions({ page: 3, limit: 5000 }, MAINTENANT);
    const [args] = prisma.evenementConnexion.findMany.mock.calls[0] as [{ skip: number; take: number }];
    expect(args.take).toBe(200);
    expect(args.skip).toBe(400);
    expect(page.meta.totalPages).toBe(5);
  });
});

// ── Les alertes ──────────────────────────────────────────────────────

const ALERTE = {
  id: 'a1',
  type: 'CONNEXIONS_ECHOUEES',
  etat: 'ALERTE',
  mesure: 42,
  seuil: 30,
  details: ['42 connexions echouees en 15 minutes (seuil : 30).', 'Constate le 13/12/2026 10:05.'],
  nombreDestinataires: 2,
  creeLe: new Date('2026-12-13T10:05:00.000Z'),
};

describe('listerAlertes', () => {
  it('rend les alertes de la plus recente a la plus ancienne', async () => {
    prisma.alerteSurveillance.findMany.mockResolvedValue([ALERTE]);
    prisma.alerteSurveillance.count.mockResolvedValue(1);
    const page = await listerAlertes({}, MAINTENANT);
    const [args] = prisma.alerteSurveillance.findMany.mock.calls[0] as [{ orderBy: unknown }];
    expect(args.orderBy).toEqual({ creeLe: 'desc' });
    expect(page.lignes[0]).toEqual({ ...ALERTE, creeLe: '2026-12-13T10:05:00.000Z' });
  });

  it('ne lit pas la cle anti-doublon', async () => {
    await listerAlertes({}, MAINTENANT);
    const [args] = prisma.alerteSurveillance.findMany.mock.calls[0] as [{ select: Record<string, unknown> }];
    expect(args.select['cle']).toBeUndefined();
  });

  it('filtre sur le type et la periode', async () => {
    await listerAlertes({ type: 'SAUVEGARDE', du: '2026-12-01' }, MAINTENANT);
    const [args] = prisma.alerteSurveillance.findMany.mock.calls[0] as [{ where: Record<string, unknown> }];
    expect(args.where).toMatchObject({ type: 'SAUVEGARDE', creeLe: { gte: new Date('2026-12-01T00:00:00.000Z') } });
  });

  it('rend une liste de lignes vide quand le detail est illisible', async () => {
    prisma.alerteSurveillance.findMany.mockResolvedValue([
      { ...ALERTE, details: null },
      { ...ALERTE, id: 'a2', details: { pas: 'un tableau' } },
      { ...ALERTE, id: 'a3', details: ['texte', 12, null] },
    ]);
    prisma.alerteSurveillance.count.mockResolvedValue(3);
    const page = await listerAlertes({}, MAINTENANT);
    expect(page.lignes.map((l) => l.details)).toEqual([[], [], ['texte']]);
  });
});

// ── Les criteres recus ───────────────────────────────────────────────

describe('les criteres recus sont bornes', () => {
  it('refuse un type de connexion inconnu', () => {
    expect(filtreConnexionsSchema.safeParse({ type: 'TOUT' }).success).toBe(false);
  });

  it('refuse un critere inattendu', () => {
    expect(filtreConnexionsSchema.safeParse({ identifiant: 'x@y.gn' }).success).toBe(false);
    expect(filtreAlertesSchema.safeParse({ cle: 'x' }).success).toBe(false);
  });

  it('refuse un type d alerte qui n a pas la forme d un code', () => {
    expect(filtreAlertesSchema.safeParse({ type: "SAUVEGARDE' OR 1=1" }).success).toBe(false);
    expect(filtreAlertesSchema.safeParse({ type: 'SAUVEGARDE' }).success).toBe(true);
  });

  it('lit « echecs seulement » depuis la chaine de requete', () => {
    const r = filtreConnexionsSchema.safeParse({ echecsSeulement: 'true' });
    expect(r.success && r.data.echecsSeulement).toBe(true);
  });
});
