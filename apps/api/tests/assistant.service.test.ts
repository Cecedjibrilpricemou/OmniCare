// L'assistant IA ouvert a tous les comptes (decision du 2026-11-22).
//
// Ce que ce fichier tient :
//   - sans cle d'IA, l'assistant n'existe pas, et rien n'est appele ;
//   - l'IA ne recoit que la conversation, le guide du role et la langue :
//     ni nom, ni identifiant, ni donnee de sante venue de la base ;
//   - on ne garde ni la question ni la reponse : qui, quand, combien de jetons ;
//   - la limite par jour est tenue, et une question sans reponse est rendue ;
//   - un refus de l'IA donne une reponse prudente, dans la langue du compte ;
//   - la consigne interdit l'avis medical et renvoie vers les urgences ;
//   - le validateur borne la conversation.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn() },
    usageAssistant: { count: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  },
}));
jest.mock('../src/config/env', () => ({ env: { ASSISTANT_QUESTIONS_PAR_JOUR: 3 } }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock('../src/services/ia.service', () => ({
  MODELE_IA: 'claude-opus-5-5',
  iaDisponible: jest.fn(),
  clientIa: jest.fn(),
}));

import Anthropic from '@anthropic-ai/sdk';
import { consigneSysteme, etatAssistant, repondre } from '../src/services/assistant.service';
import { CONSIGNE_COMMUNE, GUIDE_PAR_ROLE } from '../src/services/assistant-guide';
import { questionAssistantSchema } from '../src/validators/api.schemas';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: { findUnique: M }; usageAssistant: Record<string, M> };
};
const { logger } = jest.requireMock('../src/config/logger') as { logger: Record<string, M> };
const ia = jest.requireMock('../src/services/ia.service') as { iaDisponible: M; clientIa: M };
const usage = prisma.usageAssistant;
const creer = jest.fn();

const PATIENT = { userId: 'u-pat', role: 'PATIENT', sessionId: 's' } as JwtPayload;
const QUESTION = [{ role: 'user' as const, contenu: 'Comment voir mon ordonnance ?' }];
const reponseIa = (o: Record<string, unknown> = {}) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Ouvrez « Mes ordonnances » dans le menu.' }],
  usage: { input_tokens: 1200, output_tokens: 40 },
  ...o,
});

beforeEach(() => {
  jest.clearAllMocks();
  ia.iaDisponible.mockReturnValue(true);
  ia.clientIa.mockReturnValue({ beta: { messages: { create: creer } } });
  creer.mockResolvedValue(reponseIa());
  prisma.utilisateur.findUnique.mockResolvedValue({ langue: 'fr' });
  usage['count']!.mockResolvedValue(0);
  usage['create']!.mockResolvedValue({ id: 'ua-1' });
  usage['update']!.mockResolvedValue({});
  usage['delete']!.mockResolvedValue({});
});

describe("l'etat de l'assistant", () => {
  it("sans cle d'IA, l'assistant n'existe pas et rien n'est compte", async () => {
    ia.iaDisponible.mockReturnValue(false);
    await expect(etatAssistant(PATIENT)).resolves.toEqual({ disponible: false, restantes: 0, limiteParJour: 3 });
    expect(usage['count']).not.toHaveBeenCalled();
  });

  it('dit combien de questions restent aujourd hui, depuis minuit', async () => {
    usage['count']!.mockResolvedValue(2);
    await expect(etatAssistant(PATIENT)).resolves.toEqual({ disponible: true, restantes: 1, limiteParJour: 3 });
    const debut: Date = usage['count']!.mock.calls[0][0].where.creeLe.gte;
    expect(debut.getUTCHours() + debut.getUTCMinutes()).toBe(0);
  });
});

describe('repondre', () => {
  it("sans cle d'IA, refuse proprement sans rien appeler", async () => {
    ia.iaDisponible.mockReturnValue(false);
    await expect(repondre(PATIENT, QUESTION)).rejects.toMatchObject({ statusCode: 503 });
    expect(ia.clientIa).not.toHaveBeenCalled();
  });

  it("n'envoie a l'IA que la conversation, le guide du role et la langue", async () => {
    await repondre(PATIENT, QUESTION);
    const req = creer.mock.calls[0][0];
    expect(req).toMatchObject({
      model: 'claude-opus-5-5', betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Comment voir mon ordonnance ?' }],
    });
    expect(req.system[0].text).toContain(GUIDE_PAR_ROLE.PATIENT);
    // La base n'a ete lue que pour la langue : rien du compte ne part.
    expect(prisma.utilisateur.findUnique).toHaveBeenCalledWith({ where: { id: 'u-pat' }, select: { langue: true } });
    expect(JSON.stringify(req)).not.toContain('u-pat');
  });

  it('ne garde ni la question ni la reponse : seulement qui et combien de jetons', async () => {
    const r = await repondre(PATIENT, QUESTION);
    expect(r).toEqual({ reponse: 'Ouvrez « Mes ordonnances » dans le menu.', restantes: 2 });
    expect(usage['create']).toHaveBeenCalledWith({ data: { idUtilisateur: 'u-pat' }, select: { id: true } });
    expect(usage['update']).toHaveBeenCalledWith({ where: { id: 'ua-1' }, data: { jetonsEntree: 1200, jetonsSortie: 40 } });
    const ecrit = JSON.stringify([usage['create']!.mock.calls, usage['update']!.mock.calls, logger['info']!.mock.calls]);
    expect(ecrit).not.toContain('ordonnance');
  });

  it('la limite du jour atteinte, rien ne part et rien ne se compte', async () => {
    usage['count']!.mockResolvedValue(3);
    await expect(repondre(PATIENT, QUESTION)).rejects.toMatchObject({ statusCode: 429 });
    expect(creer).not.toHaveBeenCalled();
    expect(usage['create']).not.toHaveBeenCalled();
  });

  it("l'IA ne repond pas : la question est rendue, et la conversation n'est pas journalisee", async () => {
    creer.mockRejectedValue(new Error('reseau'));
    await expect(repondre(PATIENT, QUESTION)).rejects.toMatchObject({ statusCode: 503 });
    expect(usage['delete']).toHaveBeenCalledWith({ where: { id: 'ua-1' } });
    expect(JSON.stringify(logger['warn']!.mock.calls)).not.toContain('ordonnance');
  });

  it("l'IA tres demandee : le message le dit", async () => {
    creer.mockRejectedValue(Object.create(Anthropic.RateLimitError.prototype));
    await expect(repondre(PATIENT, QUESTION)).rejects.toThrow(/très demandé/);
  });

  it("la langue de l'ecran passe devant celle du compte", async () => {
    await repondre(PATIENT, QUESTION, 'en');
    expect(prisma.utilisateur.findUnique).not.toHaveBeenCalled();
    expect(creer.mock.calls[0][0].system[1].text).toMatch(/English/);
  });

  it('un refus de l IA donne une reponse prudente, dans la langue du compte', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ langue: 'en' });
    creer.mockResolvedValue(reponseIa({ stop_reason: 'refusal', content: [] }));
    const r = await repondre(PATIENT, QUESTION);
    expect(r.reponse).toMatch(/health professional/);
    expect(creer.mock.calls[0][0].system[1].text).toMatch(/English/);
  });
});

describe('la consigne', () => {
  it('interdit l avis medical, renvoie vers les urgences, ne voit aucune donnee', () => {
    expect(CONSIGNE_COMMUNE).toMatch(/AUCUN avis medical/);
    expect(CONSIGNE_COMMUNE).toMatch(/AUCUNE donnee/);
    expect(CONSIGNE_COMMUNE).toMatch(/hopital le plus proche/);
    expect(CONSIGNE_COMMUNE).toMatch(/mot de passe/);
  });

  it('chaque role a son guide, et la partie stable est mise en cache', () => {
    for (const [role, guide] of Object.entries(GUIDE_PAR_ROLE)) {
      expect(guide.length).toBeGreaterThan(40);
      const s = consigneSysteme(role as JwtPayload['role'], 'fr');
      expect(s[0]!.cache_control).toEqual({ type: 'ephemeral' });
      expect(s[1]!.text).toBe('Reponds en francais.');
    }
    expect(Object.keys(GUIDE_PAR_ROLE)).toHaveLength(16);
  });
});

describe('le validateur', () => {
  const ok = (messages: unknown) => questionAssistantSchema.safeParse({ messages }).success;
  it('une conversation qui commence et finit par une question, en alternance', () => {
    expect(ok([{ role: 'user', contenu: 'a' }, { role: 'assistant', contenu: 'b' }, { role: 'user', contenu: 'c' }])).toBe(true);
    expect(ok([{ role: 'assistant', contenu: 'b' }, { role: 'user', contenu: 'c' }])).toBe(false);
    expect(ok([{ role: 'user', contenu: 'a' }, { role: 'assistant', contenu: 'b' }])).toBe(false);
    expect(ok([{ role: 'user', contenu: 'a' }, { role: 'user', contenu: 'c' }])).toBe(false);
  });
  it('bornee en longueur et en nombre de messages, sans champ inconnu', () => {
    expect(ok([{ role: 'user', contenu: 'x'.repeat(2001) }])).toBe(false);
    expect(ok(Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', contenu: 'x' })))).toBe(false);
    expect(ok([{ role: 'user', contenu: '   ' }])).toBe(false);
    expect(questionAssistantSchema.safeParse({ messages: [{ role: 'user', contenu: 'a' }], idPatient: 'p' }).success).toBe(false);
  });
});
