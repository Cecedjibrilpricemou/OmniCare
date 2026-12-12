// Lot M7 (2026-12-06) : les appels audio et video de la messagerie.
//
// Ce que ce fichier tient :
//   - un appel sonne chez l'autre (tous ses onglets) ; absent ou occupe, il
//     est tout de suite « manque » et la conversation le garde ;
//   - decrocher previent l'appelant ; les autres onglets arretent de sonner ;
//   - sans reponse en 45 secondes, ou refuse : manque ;
//   - raccrocher ou perdre le reseau : la duree reste dans la conversation ;
//   - la mise en relation ne passe qu'entre les deux onglets en appel, et
//     seulement si elle a la forme attendue ;
//   - le relais recoit un mot de passe qui expire, fabrique avec le secret.
jest.mock('../src/realtime/socket.server', () => ({ emitToUser: jest.fn(), emitToSocket: jest.fn(), estConnecte: jest.fn() }));
jest.mock('../src/services/messagerie.service', () => ({ preparerAppel: jest.fn(), tracerAppel: jest.fn() }));

import { createHmac } from 'crypto';
import { env } from '../src/config/env';
import {
  appelsEnCours, deconnexion, lancer, lancerSeance, oublierLesAppels, raccrocher, refuser, relayer, repondre, serveursAppel,
  terminerAppelsDeLaSeance,
} from '../src/services/appels.service';

type M = jest.Mock;
const socket = jest.requireMock('../src/realtime/socket.server') as { emitToUser: M; emitToSocket: M; estConnecte: M };
const messagerie = jest.requireMock('../src/services/messagerie.service') as { preparerAppel: M; tracerAppel: M };

const FANTA = { userId: 'u-fanta', role: 'AGENT_ACCUEIL' } as never;
const AWA = { userId: 'u-awa', role: 'CAISSIER' } as never;
const APPELANT = { id: 'u-fanta', prenom: 'Fanta', nom: 'Camara', photoUrl: null };

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  oublierLesAppels();
  messagerie.preparerAppel.mockResolvedValue({ idConversation: 'c-1', appelant: APPELANT, idAppele: 'u-awa' });
  messagerie.tracerAppel.mockResolvedValue({});
  socket.estConnecte.mockResolvedValue(true);
});
afterEach(() => jest.useRealTimers());

async function appelEnCours(video = true): Promise<string> {
  const r = await lancer(FANTA, 's-fanta', 'c-1', video);
  if (!r.ok) throw new Error('appel refuse');
  expect(repondre(AWA, 's-awa', r.idAppel)).toBe(true);
  return r.idAppel;
}

describe('lancer un appel', () => {
  it('sonne chez l autre, avec qui appelle', async () => {
    const r = await lancer(FANTA, 's-fanta', 'c-1', true);
    expect(r).toEqual({ ok: true, idAppel: expect.stringMatching(/^[0-9a-f]{24}$/) });
    expect(socket.emitToUser).toHaveBeenCalledWith('u-awa', 'appel:entrant', {
      idAppel: (r as { idAppel: string }).idAppel, idConversation: 'c-1', video: true, appelant: APPELANT,
    });
    expect(messagerie.tracerAppel).not.toHaveBeenCalled();
  });

  it('l autre n a pas la plateforme ouverte : manque tout de suite, et la conversation le garde', async () => {
    socket.estConnecte.mockResolvedValue(false);
    const r = await lancer(FANTA, 's-fanta', 'c-1', false);
    expect(r).toEqual(expect.objectContaining({ ok: false, raison: 'absent' }));
    expect(socket.emitToUser).not.toHaveBeenCalled();
    expect(messagerie.tracerAppel).toHaveBeenCalledWith(FANTA, 'c-1', { video: false, issue: 'MANQUE', duree: null });
    expect(appelsEnCours()).toBe(0);
  });

  it('l autre est deja en appel : occupe, et manque', async () => {
    await appelEnCours();
    messagerie.preparerAppel.mockResolvedValue({ idConversation: 'c-2', appelant: { ...APPELANT, id: 'u-ibra' }, idAppele: 'u-awa' });
    const r = await lancer({ userId: 'u-ibra', role: 'CAISSIER' } as never, 's-ibra', 'c-2', false);
    expect(r).toEqual(expect.objectContaining({ ok: false, raison: 'occupe' }));
    expect(messagerie.tracerAppel).toHaveBeenCalledWith(expect.anything(), 'c-2', { video: false, issue: 'MANQUE', duree: null });
  });

  it('deja en appel soi-meme : on ne lance pas un second appel', async () => {
    await lancer(FANTA, 's-fanta', 'c-1', false);
    await expect(lancer(FANTA, 's-fanta-2', 'c-1', false)).resolves.toEqual(expect.objectContaining({ ok: false, raison: 'occupe' }));
  });

  it('une conversation ou l on ne peut pas ecrire : refuse avec la raison, sans trace', async () => {
    messagerie.preparerAppel.mockRejectedValue(new Error("On n'appelle qu'un collegue, pas toute l'equipe."));
    await expect(lancer(FANTA, 's-fanta', 'c-e', false)).resolves.toEqual({
      ok: false, raison: 'interdit', message: "On n'appelle qu'un collegue, pas toute l'equipe.",
    });
    expect(messagerie.tracerAppel).not.toHaveBeenCalled();
  });
});

describe('decrocher, refuser, laisser sonner', () => {
  it('decrocher previent l appelant, et ses autres onglets arretent de sonner', async () => {
    const id = await appelEnCours();
    expect(socket.emitToSocket).toHaveBeenCalledWith('s-fanta', 'appel:accepte', { idAppel: id });
    expect(socket.emitToUser).toHaveBeenCalledWith('u-awa', 'appel:fin', { idAppel: id, raison: 'ailleurs' });
  });

  it('seul l appele decroche, et une seule fois', async () => {
    const r = await lancer(FANTA, 's-fanta', 'c-1', false);
    const id = (r as { idAppel: string }).idAppel;
    expect(repondre(FANTA, 's-fanta', id)).toBe(false);
    expect(repondre(AWA, 's-awa', id)).toBe(true);
    expect(repondre(AWA, 's-awa-2', id)).toBe(false);
  });

  it('refuse : les deux le savent, et c est un appel manque', async () => {
    const r = await lancer(FANTA, 's-fanta', 'c-1', true);
    const id = (r as { idAppel: string }).idAppel;
    refuser(AWA, id);
    expect(socket.emitToSocket).toHaveBeenCalledWith('s-fanta', 'appel:fin', { idAppel: id, raison: 'refuse' });
    expect(socket.emitToUser).toHaveBeenCalledWith('u-awa', 'appel:fin', { idAppel: id, raison: 'refuse' });
    expect(messagerie.tracerAppel).toHaveBeenCalledWith(FANTA, 'c-1', { video: true, issue: 'MANQUE', duree: null });
  });

  it('sans reponse en 45 secondes : manque', async () => {
    const r = await lancer(FANTA, 's-fanta', 'c-1', false);
    jest.advanceTimersByTime(44_000);
    expect(appelsEnCours()).toBe(1);
    jest.advanceTimersByTime(1_000);
    expect(appelsEnCours()).toBe(0);
    expect(socket.emitToSocket).toHaveBeenCalledWith('s-fanta', 'appel:fin', { idAppel: (r as { idAppel: string }).idAppel, raison: 'sans_reponse' });
    expect(messagerie.tracerAppel).toHaveBeenCalledWith(FANTA, 'c-1', { video: false, issue: 'MANQUE', duree: null });
  });

  it('l appelant renonce avant qu on decroche : manque', async () => {
    const r = await lancer(FANTA, 's-fanta', 'c-1', false);
    raccrocher(FANTA, 's-fanta', (r as { idAppel: string }).idAppel);
    expect(messagerie.tracerAppel).toHaveBeenCalledWith(FANTA, 'c-1', expect.objectContaining({ issue: 'MANQUE' }));
  });
});

describe('pendant l appel', () => {
  it('raccrocher : la duree reste dans la conversation, au nom de l appelant', async () => {
    const id = await appelEnCours(true);
    jest.advanceTimersByTime(185_000);
    raccrocher(AWA, 's-awa', id);
    expect(socket.emitToSocket).toHaveBeenCalledWith('s-fanta', 'appel:fin', { idAppel: id, raison: 'raccroche' });
    expect(socket.emitToSocket).toHaveBeenCalledWith('s-awa', 'appel:fin', { idAppel: id, raison: 'raccroche' });
    expect(messagerie.tracerAppel).toHaveBeenCalledWith(FANTA, 'c-1', { video: true, issue: 'TERMINE', duree: 185 });
    expect(appelsEnCours()).toBe(0);
  });

  it('un autre onglet, ou un tiers, ne raccroche pas l appel', async () => {
    const id = await appelEnCours();
    raccrocher(AWA, 's-awa-autre-onglet', id);
    raccrocher({ userId: 'u-ibra', role: 'CAISSIER' } as never, 's-ibra', id);
    expect(appelsEnCours()).toBe(1);
  });

  it('un onglet ferme ou sans reseau : l appel s arrete', async () => {
    const id = await appelEnCours(false);
    jest.advanceTimersByTime(30_000);
    deconnexion('s-fanta');
    expect(socket.emitToSocket).toHaveBeenCalledWith('s-awa', 'appel:fin', { idAppel: id, raison: 'coupe' });
    expect(messagerie.tracerAppel).toHaveBeenCalledWith(FANTA, 'c-1', { video: false, issue: 'TERMINE', duree: 30 });
  });

  it('la mise en relation passe a l autre onglet en appel, telle quelle', async () => {
    const id = await appelEnCours();
    const offre = { type: 'offre', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1' };
    expect(relayer(FANTA, 's-fanta', id, offre)).toBe(true);
    expect(socket.emitToSocket).toHaveBeenLastCalledWith('s-awa', 'appel:signal', { idAppel: id, donnees: offre });
    const ice = { type: 'ice', candidat: { candidate: 'candidate:1 1 udp 2122260223 192.0.2.1 54400 typ host', sdpMid: '0', sdpMLineIndex: 0 } };
    expect(relayer(AWA, 's-awa', id, ice)).toBe(true);
    expect(socket.emitToSocket).toHaveBeenLastCalledWith('s-fanta', 'appel:signal', { idAppel: id, donnees: ice });
  });

  it.each([
    ['un tiers', { userId: 'u-ibra', role: 'CAISSIER' }, 's-ibra', { type: 'offre', sdp: 'v=0' }],
    ['un autre onglet', { userId: 'u-awa', role: 'CAISSIER' }, 's-awa-2', { type: 'offre', sdp: 'v=0' }],
    ['une forme inconnue', { userId: 'u-fanta', role: 'AGENT_ACCUEIL' }, 's-fanta', { type: 'script', code: 'x' }],
    ['une offre geante', { userId: 'u-fanta', role: 'AGENT_ACCUEIL' }, 's-fanta', { type: 'offre', sdp: 'x'.repeat(100_001) }],
  ])('rien ne passe pour %s', async (_cas, qui, s, donnees) => {
    const id = await appelEnCours();
    socket.emitToSocket.mockClear();
    expect(relayer(qui as never, s, id, donnees)).toBe(false);
    expect(socket.emitToSocket).not.toHaveBeenCalled();
  });

  it('avant qu on decroche, rien ne passe', async () => {
    const r = await lancer(FANTA, 's-fanta', 'c-1', false);
    expect(relayer(FANTA, 's-fanta', (r as { idAppel: string }).idAppel, { type: 'offre', sdp: 'v=0' })).toBe(false);
  });
});

describe('le relais', () => {
  const avant = { urls: env.TURN_URLS, secret: env.TURN_SECRET };
  const e = env as { TURN_URLS: string[]; TURN_SECRET?: string };
  afterEach(() => { e.TURN_URLS = avant.urls; e.TURN_SECRET = avant.secret; });

  it('sans adresse : aucun serveur', () => {
    e.TURN_URLS = [];
    expect(serveursAppel()).toEqual({ iceServers: [] });
  });

  it('un mot de passe qui expire dans 12 heures, fabrique avec le secret qui, lui, ne sort pas', () => {
    jest.setSystemTime(new Date('2026-12-06T10:00:00Z'));
    e.TURN_URLS = ['stun:turn.exemple.org:3478', 'turn:turn.exemple.org:3478?transport=udp'];
    e.TURN_SECRET = 's'.repeat(40);
    const { iceServers } = serveursAppel();
    expect(iceServers[0]).toEqual({ urls: ['stun:turn.exemple.org:3478'] });
    const relais = iceServers[1]!;
    expect(relais.urls).toEqual(['turn:turn.exemple.org:3478?transport=udp']);
    const [expire] = relais.username!.split(':');
    expect(Number(expire)).toBe(Date.parse('2026-12-06T22:00:00Z') / 1000);
    expect(relais.credential).toBe(createHmac('sha1', 's'.repeat(40)).update(relais.username!).digest('base64'));
    expect(JSON.stringify(iceServers)).not.toContain('s'.repeat(40));
  });

  it('un relais sans secret n est pas annonce', () => {
    e.TURN_URLS = ['turn:turn.exemple.org:3478'];
    e.TURN_SECRET = undefined;
    expect(serveursAppel()).toEqual({ iceServers: [] });
  });
});

// Lot T4 (2026-12-12) : l'appel d'une seance en ligne. Strictement entre le
// medecin et le patient ; pas de trace dans une conversation ; le premier
// decroche marque le debut de la seance.
describe('l appel d une seance en ligne (lot T4)', () => {
  const MEDECIN = { userId: 'u-med', role: 'MEDECIN' } as never;
  const PATIENT = { userId: 'u-pat', role: 'PATIENT' } as never;
  const DR = { id: 'u-med', prenom: 'Dr Diallo', nom: '', photoUrl: null };

  async function lancerSeanceTest(surDecroche = jest.fn().mockResolvedValue(undefined)) {
    const r = await lancerSeance(MEDECIN, 's-med', {
      idAppele: 'u-pat', appelant: DR, video: true, absent: 'absent', crochets: { idRendezVous: 'rdv-1', surDecroche },
    });
    return { r, surDecroche };
  }

  it('sonne chez le patient seul, avec la seance', async () => {
    const { r } = await lancerSeanceTest();
    expect(r.ok).toBe(true);
    expect(socket.emitToUser).toHaveBeenCalledWith('u-pat', 'appel:entrant', {
      idAppel: (r as { idAppel: string }).idAppel, idConversation: null, idRendezVous: 'rdv-1', video: true, appelant: DR,
    });
  });

  it('le patient decroche : la seance commence ; raccrocher ne laisse aucune trace de conversation', async () => {
    const { r, surDecroche } = await lancerSeanceTest();
    const idAppel = (r as { idAppel: string }).idAppel;
    expect(repondre(PATIENT, 's-pat', idAppel)).toBe(true);
    expect(surDecroche).toHaveBeenCalledTimes(1);
    raccrocher(MEDECIN, 's-med', idAppel);
    expect(messagerie.tracerAppel).not.toHaveBeenCalled();
    expect(appelsEnCours()).toBe(0);
  });

  it('personne d autre ne peut decrocher ni passer de signal', async () => {
    const { r } = await lancerSeanceTest();
    const idAppel = (r as { idAppel: string }).idAppel;
    expect(repondre({ userId: 'u-intrus', role: 'MEDECIN' } as never, 's-x', idAppel)).toBe(false);
    expect(repondre(PATIENT, 's-pat', idAppel)).toBe(true);
    expect(relayer({ userId: 'u-intrus', role: 'MEDECIN' } as never, 's-x', idAppel, { type: 'offre', sdp: 'v=0' })).toBe(false);
  });

  it('le patient n a pas la plateforme ouverte : absent, rien ne sonne', async () => {
    socket.estConnecte.mockResolvedValue(false);
    const { r } = await lancerSeanceTest();
    expect(r).toEqual({ ok: false, raison: 'absent', message: 'absent' });
    expect(socket.emitToUser).not.toHaveBeenCalled();
  });

  it('terminer la seance arrete son appel', async () => {
    const { r } = await lancerSeanceTest();
    terminerAppelsDeLaSeance('rdv-1');
    expect(appelsEnCours()).toBe(0);
    expect(socket.emitToSocket).toHaveBeenCalledWith('s-med', 'appel:fin', { idAppel: (r as { idAppel: string }).idAppel, raison: 'raccroche' });
  });
});
