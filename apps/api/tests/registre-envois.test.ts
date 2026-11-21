// Le registre des envois (P9) : chaque SMS et chaque courriel y laisse une
// ligne, et un echec y attend sa relance.
//
// Ce que ce fichier tient :
//   - l'appelant ne voit aucune difference : meme resultat, meme erreur ;
//   - le registre ne fait jamais echouer un envoi, meme quand il ne peut pas
//     ecrire ;
//   - le contenu n'est garde que pour un echec a renvoyer, et jamais pour un
//     message sensible - ni son sujet, qui porte le code de connexion ;
//   - le calendrier des relances : 1 min, 10 min, 1 h, puis abandon.
jest.mock('../src/config/prisma', () => ({ prisma: { envoiSortant: { create: jest.fn() } } }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('../src/realtime/socket.server', () => ({ emitToUser: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nomCourt: 'KENEYA' }),
}));

import { apresEchec, journaliserEnvoi, TENTATIVES_MAX } from '../src/services/registre-envois.service';
import { envoyerSms, envoyerSmsSimule } from '../src/services/notification.service';

const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { envoiSortant: { create: jest.Mock } } };
const { logger } = jest.requireMock('../src/config/logger') as { logger: { warn: jest.Mock } };

/** La ligne ecrite par le dernier envoi. */
const ligne = () => prisma.envoiSortant.create.mock.calls.at(-1)![0].data as Record<string, unknown>;

const COURRIEL = { canal: 'EMAIL' as const, destinataire: 'awa@exemple.gn', sujet: 'Dossier D-12', contenu: '<p>corps</p>' };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.envoiSortant.create.mockResolvedValue({});
});

describe('journaliserEnvoi : un message parti', () => {
  it("rend le resultat de l'envoi et note un envoi reussi, sans son contenu", async () => {
    const r = await journaliserEnvoi(COURRIEL, async () => 'ok');
    expect(r).toBe('ok');
    expect(ligne()).toEqual(expect.objectContaining({
      canal: 'EMAIL', destinataire: 'awa@exemple.gn', sujet: 'Dossier D-12', statut: 'ENVOYE', contenu: null, sensible: false,
    }));
    expect(ligne()['envoyeLe']).toBeInstanceOf(Date);
  });

  it("d'un message sensible, ne garde meme pas le sujet", async () => {
    await journaliserEnvoi({ ...COURRIEL, sujet: 'Code de verification : 482913', sensible: true }, async () => undefined);
    expect(ligne()).toEqual(expect.objectContaining({ sujet: null, contenu: null, sensible: true, statut: 'ENVOYE' }));
    expect(JSON.stringify(ligne())).not.toContain('482913');
  });
});

describe('journaliserEnvoi : un message qui ne part pas', () => {
  it("relance l'erreur telle quelle, et garde le contenu pour une relance dans une minute", async () => {
    const avant = Date.now();
    const panne = new Error('Brevo indisponible');
    await expect(journaliserEnvoi(COURRIEL, async () => { throw panne; })).rejects.toBe(panne);
    expect(ligne()).toEqual(expect.objectContaining({
      statut: 'ECHEC', contenu: '<p>corps</p>', derniereErreur: 'Brevo indisponible',
    }));
    const prochaine = (ligne()['prochaineTentativeLe'] as Date).getTime();
    expect(prochaine - avant).toBeGreaterThanOrEqual(60_000);
    expect(prochaine - avant).toBeLessThan(61_000);
  });

  it("un message sensible est abandonne d'emblee, sans contenu : il se redemande", async () => {
    await expect(
      journaliserEnvoi({ ...COURRIEL, contenu: '<p>Mot de passe : Tmp-9x</p>', sensible: true }, async () => { throw new Error('panne'); }),
    ).rejects.toThrow('panne');
    expect(ligne()).toEqual(expect.objectContaining({ statut: 'ABANDONNE', contenu: null, sujet: null, prochaineTentativeLe: null }));
    expect(JSON.stringify(ligne())).not.toContain('Tmp-9x');
  });

  it("une erreur trop longue n'est gardee qu'en partie", async () => {
    await expect(journaliserEnvoi(COURRIEL, async () => { throw new Error('x'.repeat(2000)); })).rejects.toThrow();
    expect((ligne()['derniereErreur'] as string).length).toBeLessThanOrEqual(501);
  });
});

describe("journaliserEnvoi : le registre ne fait jamais echouer l'envoi", () => {
  it("un registre en panne laisse passer le message, et le dit dans les journaux", async () => {
    prisma.envoiSortant.create.mockRejectedValue(new Error('base indisponible'));
    await expect(journaliserEnvoi(COURRIEL, async () => 'parti')).resolves.toBe('parti');
    expect(logger.warn).toHaveBeenCalledWith('[ENVOIS] registre indisponible', expect.anything());
  });

  it("un registre en panne ne masque pas l'erreur d'envoi", async () => {
    prisma.envoiSortant.create.mockRejectedValue(new Error('base indisponible'));
    await expect(journaliserEnvoi(COURRIEL, async () => { throw new Error('Brevo'); })).rejects.toThrow('Brevo');
  });
});

describe('apresEchec : le calendrier des relances', () => {
  const t0 = new Date('2026-11-22T10:00:00Z');
  const dans = (n: number) => apresEchec(n, t0).prochaineTentativeLe!.getTime() - t0.getTime();

  it('1 minute, puis 10 minutes, puis 1 heure', () => {
    expect(dans(1)).toBe(60_000);
    expect(dans(2)).toBe(10 * 60_000);
    expect(dans(3)).toBe(60 * 60_000);
    expect(apresEchec(3, t0).statut).toBe('ECHEC');
  });

  it('au quatrieme essai rate, le message est abandonne', () => {
    expect(TENTATIVES_MAX).toBe(4);
    expect(apresEchec(4, t0)).toEqual({ statut: 'ABANDONNE', prochaineTentativeLe: null });
  });
});

describe('les SMS passent par le registre', () => {
  it('un SMS simule laisse une ligne SMS, partie', async () => {
    await envoyerSmsSimule('620000001', 'KENEYA: rendez-vous le 12 octobre.');
    expect(ligne()).toEqual(expect.objectContaining({ canal: 'SMS', destinataire: '620000001', statut: 'ENVOYE', contenu: null }));
  });

  it("un code envoye par SMS est sensible : le registre n'en garde rien", async () => {
    await envoyerSms({ telephone: '620000002', message: 'Votre code : 123456' }, { sensible: true });
    expect(ligne()).toEqual(expect.objectContaining({ canal: 'SMS', sensible: true, contenu: null }));
    expect(JSON.stringify(ligne())).not.toContain('123456');
  });
});
