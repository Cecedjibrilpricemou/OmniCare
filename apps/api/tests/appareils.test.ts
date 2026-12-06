// Securite S1c (2026-12-06) : appareils connectes et alerte de nouvelle connexion.
//
// Ce que ce fichier tient :
//   - l'appareil est decrit pour la personne (« Chrome sur Android ») ;
//   - un appareil deja vu ne declenche rien ; le tout premier non plus ;
//   - un appareil nouveau, quand il y en avait deja, previent le titulaire
//     dans la plateforme et par courriel ;
//   - la reconnaissance ne fait jamais echouer une connexion ;
//   - on ne voit et ne ferme que ses propres sessions.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    appareilConnu: { updateMany: jest.fn(), count: jest.fn(), create: jest.fn() },
    utilisateur: { findUnique: jest.fn() },
    session: { findMany: jest.fn(), deleteMany: jest.fn() },
  },
}));
jest.mock('../src/services/email.service', () => ({ envoyerAlerteNouvelleConnexion: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn().mockResolvedValue(undefined) }));

import { Prisma } from '../src/config/generated/client/client';
import { prisma } from '../src/config/prisma';
import {
  dateLisible, fermerLesAutresSessions, fermerSession, mesSessions, reconnaitreAppareil,
} from '../src/services/appareils.service';
import { decrireAppareil, empreinteAppareil, jetonAppareil, libelleAppareil } from '../src/utils/appareil';
import { NotFoundError, ValidationError } from '../src/utils/app-error';

const p = prisma as unknown as {
  appareilConnu: { updateMany: jest.Mock; count: jest.Mock; create: jest.Mock };
  utilisateur: { findUnique: jest.Mock };
  session: { findMany: jest.Mock; deleteMany: jest.Mock };
};
const { envoyerAlerteNouvelleConnexion } = jest.requireMock('../src/services/email.service') as { envoyerAlerteNouvelleConnexion: jest.Mock };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: jest.Mock };

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const EDGE_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
const SAMSUNG = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36';
const JETON = 'a'.repeat(64);
const CONTEXTE = { ipAdresse: '197.149.0.10', userAgent: CHROME_ANDROID };
const attendreLesAlertes = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  jest.clearAllMocks();
  p.utilisateur.findUnique.mockResolvedValue({ email: 'awa@exemple.gn', prenom: 'Awa', nom: 'Bah', langue: 'fr' });
});

describe('decrire un appareil', () => {
  it.each([
    [CHROME_ANDROID, 'Chrome', 'Android'],
    [SAFARI_IPHONE, 'Safari', 'iOS'],
    [EDGE_WINDOWS, 'Edge', 'Windows'],
    [FIREFOX_LINUX, 'Firefox', 'Linux'],
    [SAMSUNG, 'Samsung Internet', 'Android'],
  ])('%#', (ua, navigateur, systeme) => {
    expect(decrireAppareil(ua)).toEqual({ navigateur, systeme });
  });

  it('un en-tete absent ou inconnu', () => {
    expect(decrireAppareil(null)).toEqual({ navigateur: null, systeme: null });
    expect(libelleAppareil('curl/8.0')).toBe('un appareil inconnu');
    expect(libelleAppareil(CHROME_ANDROID, 'en')).toBe('Chrome on Android');
  });
});

describe('le jeton de l appareil', () => {
  it('garde un jeton bien forme, remplace tout autre', () => {
    expect(jetonAppareil(JETON)).toBe(JETON);
    for (const mauvais of [undefined, '', 'abc', 'Z'.repeat(64), { x: 1 }]) {
      expect(jetonAppareil(mauvais)).toMatch(/^[a-f0-9]{64}$/);
      expect(jetonAppareil(mauvais)).not.toBe(JETON);
    }
  });

  it('seule une empreinte est gardee, jamais le jeton', () => {
    expect(empreinteAppareil(JETON)).toMatch(/^[a-f0-9]{64}$/);
    expect(empreinteAppareil(JETON)).not.toBe(JETON);
  });

  it('l heure est celle de Conakry (UTC)', () => {
    expect(dateLisible(new Date('2026-12-06T14:05:00Z'), 'fr')).toBe('6 déc. 2026 à 14:05');
  });
});

describe('reconnaitre l appareil a la connexion', () => {
  it('un appareil deja vu : sa date bouge, rien d autre', async () => {
    p.appareilConnu.updateMany.mockResolvedValue({ count: 1 });
    await reconnaitreAppareil('u-1', JETON, CONTEXTE);
    expect(p.appareilConnu.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { idUtilisateur: 'u-1', jetonHash: empreinteAppareil(JETON) },
    }));
    expect(p.appareilConnu.create).not.toHaveBeenCalled();
    await attendreLesAlertes();
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('le tout premier appareil est retenu sans alerte', async () => {
    p.appareilConnu.updateMany.mockResolvedValue({ count: 0 });
    p.appareilConnu.count.mockResolvedValue(0);
    await reconnaitreAppareil('u-1', JETON, CONTEXTE);
    expect(p.appareilConnu.create).toHaveBeenCalledWith({
      data: { idUtilisateur: 'u-1', jetonHash: empreinteAppareil(JETON), libelle: 'Chrome sur Android' },
    });
    await attendreLesAlertes();
    expect(notifierSansBloquer).not.toHaveBeenCalled();
    expect(envoyerAlerteNouvelleConnexion).not.toHaveBeenCalled();
  });

  it('un nouvel appareil quand il y en avait deja : le titulaire est prevenu', async () => {
    p.appareilConnu.updateMany.mockResolvedValue({ count: 0 });
    p.appareilConnu.count.mockResolvedValue(2);
    await reconnaitreAppareil('u-1', JETON, CONTEXTE);
    await attendreLesAlertes();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'u-1', type: 'SECURITE_COMPTE', titre: 'Nouvelle connexion à votre compte',
    }));
    expect(envoyerAlerteNouvelleConnexion).toHaveBeenCalledWith(expect.objectContaining({
      destinataire: 'awa@exemple.gn', appareil: 'Chrome sur Android', ipAdresse: '197.149.0.10',
    }));
  });

  it('sans adresse e-mail, l alerte reste dans la plateforme', async () => {
    p.appareilConnu.updateMany.mockResolvedValue({ count: 0 });
    p.appareilConnu.count.mockResolvedValue(1);
    p.utilisateur.findUnique.mockResolvedValue({ email: null, prenom: 'Awa', nom: 'Bah', langue: 'fr' });
    await reconnaitreAppareil('u-1', JETON, CONTEXTE);
    await attendreLesAlertes();
    expect(notifierSansBloquer).toHaveBeenCalled();
    expect(envoyerAlerteNouvelleConnexion).not.toHaveBeenCalled();
  });

  it('deux connexions simultanees du meme appareil : une seule le retient, pas d alerte en double', async () => {
    p.appareilConnu.updateMany.mockResolvedValue({ count: 0 });
    p.appareilConnu.count.mockResolvedValue(1);
    p.appareilConnu.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'x' }));
    await reconnaitreAppareil('u-1', JETON, CONTEXTE);
    await attendreLesAlertes();
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('une panne ne fait jamais echouer la connexion', async () => {
    p.appareilConnu.updateMany.mockRejectedValue(new Error('base indisponible'));
    await expect(reconnaitreAppareil('u-1', JETON, CONTEXTE)).resolves.toBeUndefined();
  });

  it('sans jeton, rien', async () => {
    await reconnaitreAppareil('u-1', null, CONTEXTE);
    expect(p.appareilConnu.updateMany).not.toHaveBeenCalled();
  });
});

describe('ses sessions ouvertes', () => {
  it('decrites, et celle de la demande reconnue', async () => {
    p.session.findMany.mockResolvedValue([
      { id: 's-ici', ipAdresse: '10.0.0.1', userAgent: CHROME_ANDROID, ouverteLe: new Date('2026-12-01T08:00:00Z'), creeLe: new Date('2026-12-06T10:00:00Z') },
      { id: 's-pc', ipAdresse: null, userAgent: EDGE_WINDOWS, ouverteLe: new Date('2026-12-02T08:00:00Z'), creeLe: new Date('2026-12-05T10:00:00Z') },
    ]);
    const vues = await mesSessions('u-1', 's-ici');
    expect(p.session.findMany.mock.calls[0][0].where).toMatchObject({ idUtilisateur: 'u-1' });
    expect(vues[0]).toEqual({
      id: 's-ici', navigateur: 'Chrome', systeme: 'Android', ipAdresse: '10.0.0.1',
      ouverteLe: '2026-12-01T08:00:00.000Z', derniereActivite: '2026-12-06T10:00:00.000Z', courante: true,
    });
    expect(vues[1]).toMatchObject({ navigateur: 'Edge', systeme: 'Windows', courante: false });
  });

  it('fermer une autre session : seulement si elle est a soi', async () => {
    p.session.deleteMany.mockResolvedValue({ count: 1 });
    await fermerSession('u-1', 's-pc', 's-ici');
    expect(p.session.deleteMany).toHaveBeenCalledWith({ where: { id: 's-pc', idUtilisateur: 'u-1' } });

    p.session.deleteMany.mockResolvedValue({ count: 0 });
    await expect(fermerSession('u-1', 's-d-un-autre', 's-ici')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('la session de la demande se ferme par « Se deconnecter »', async () => {
    await expect(fermerSession('u-1', 's-ici', 's-ici')).rejects.toBeInstanceOf(ValidationError);
    expect(p.session.deleteMany).not.toHaveBeenCalled();
  });

  it('fermer toutes les autres garde celle de la demande', async () => {
    p.session.deleteMany.mockResolvedValue({ count: 3 });
    await expect(fermerLesAutresSessions('u-1', 's-ici')).resolves.toBe(3);
    expect(p.session.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'u-1', id: { not: 's-ici' } } });
  });
});
