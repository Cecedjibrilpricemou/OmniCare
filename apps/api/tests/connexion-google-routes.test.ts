// La connexion Google des patients (2026-12-30) : ce que voient le navigateur
// et Google, c'est-a-dire les cookies et les redirections.
jest.mock('../src/config/env', () => ({ env: { NODE_ENV: 'production', FRONTEND_URL: 'https://omnicare.test/' } }));
jest.mock('../src/config/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/services/auth.service', () => ({}));
jest.mock('../src/services/appareils.service', () => ({}));
jest.mock('../src/utils/auth-cookies', () => ({
  setAuthCookies: jest.fn(),
  clearAuthCookies: jest.fn(),
  setAppareilCookie: jest.fn(),
  REFRESH_COOKIE: 'bb_refresh',
}));
jest.mock('../src/services/connexion-google.service', () => {
  class ErreurGoogle extends Error {
    constructor(public readonly code: string) { super(code); }
  }
  return {
    COOKIE_GOOGLE: 'bb_google',
    COOKIE_GOOGLE_INSCRIPTION: 'bb_google_inscription',
    DUREE_ETAT_MS: 600_000,
    DUREE_INSCRIPTION_MS: 1_800_000,
    ErreurGoogle,
    preparerRedirection: jest.fn(),
    lireEtat: jest.fn(),
    echangerCode: jest.fn(),
    traiterRetour: jest.fn(),
    lireInscription: jest.fn(),
    terminerInscription: jest.fn(),
    detacherGoogle: jest.fn(),
  };
});

import type { Request, Response } from 'express';
import { redirectionGoogleController, retourGoogleController } from '../src/controllers/auth.controller';

const google = jest.requireMock('../src/services/connexion-google.service') as Record<string, jest.Mock> & {
  ErreurGoogle: new (code: string) => Error;
};
const cookies = jest.requireMock('../src/utils/auth-cookies') as Record<string, jest.Mock>;

function reponse() {
  const res = { cookie: jest.fn(), clearCookie: jest.fn(), redirect: jest.fn(), json: jest.fn(), status: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

function requete(query: Record<string, string>, avecCookies: Record<string, string> = {}): Request {
  return { query, cookies: avecCookies, ip: '1.2.3.4', get: () => 'Navigateur', headers: {} } as unknown as Request;
}

const APPAREIL = 'a'.repeat(64);

beforeEach(() => {
  jest.clearAllMocks();
  google['lireEtat'].mockReturnValue({ intention: 'connexion', appareil: APPAREIL });
  google['echangerCode'].mockResolvedValue({ sub: 's', email: 'e@x.gn', prenom: 'A', nom: 'B' });
});

describe('le depart vers Google', () => {
  it('pose le cookie de la demande en Lax, sous /api/v1/auth/google, et emporte le jeton de l appareil', () => {
    google['preparerRedirection'].mockReturnValue({ url: 'https://accounts.google.com/o/oauth2/v2/auth?x', cookie: 'chiffre' });
    const res = reponse();
    redirectionGoogleController(requete({}, { bb_appareil: APPAREIL }), res as unknown as Response);
    expect(google['preparerRedirection']).toHaveBeenCalledWith('connexion', { appareil: expect.any(String) });
    expect(res.cookie).toHaveBeenCalledWith('bb_google', 'chiffre', expect.objectContaining({
      httpOnly: true, secure: true, sameSite: 'lax', path: '/api/v1/auth/google', maxAge: 600_000,
    }));
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://accounts.google.com/o/oauth2/v2/auth?x');
  });

  it('renvoie a la connexion quand Google n est pas configure', () => {
    google['preparerRedirection'].mockImplementation(() => { throw new google.ErreurGoogle('indisponible'); });
    const res = reponse();
    redirectionGoogleController(requete({}), res as unknown as Response);
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://omnicare.test/auth/login?google=indisponible');
  });
});

describe('le retour de Google', () => {
  it('efface toujours le cookie de la demande', async () => {
    google['traiterRetour'].mockResolvedValue({ type: 'lie' });
    const res = reponse();
    await retourGoogleController(requete({ code: 'c', state: 's' }, { bb_google: 'x' }), res as unknown as Response);
    expect(res.clearCookie).toHaveBeenCalledWith('bb_google', expect.objectContaining({ path: '/api/v1/auth/google' }));
  });

  it('patient lie : ouvre la session avec le meme appareil, puis la page qui relit le compte', async () => {
    google['traiterRetour'].mockResolvedValue({ type: 'connecte', jetons: { accessToken: 'a', refreshToken: 'r' } });
    const res = reponse();
    await retourGoogleController(requete({ code: 'c', state: 's' }, { bb_google: 'x' }), res as unknown as Response);
    expect(google['traiterRetour']).toHaveBeenCalledWith(
      { intention: 'connexion', appareil: APPAREIL },
      expect.anything(),
      expect.objectContaining({ jetonAppareil: APPAREIL }),
    );
    expect(cookies['setAuthCookies']).toHaveBeenCalledWith(res, { accessToken: 'a', refreshToken: 'r' });
    expect(cookies['setAppareilCookie']).toHaveBeenCalledWith(res, APPAREIL);
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://omnicare.test/auth/login?google=connecte');
  });

  it('compte inconnu : cookie de l identite en Strict, puis la fin de l inscription', async () => {
    google['traiterRetour'].mockResolvedValue({ type: 'inscription', cookie: 'identite-chiffree' });
    const res = reponse();
    await retourGoogleController(requete({ code: 'c', state: 's' }), res as unknown as Response);
    expect(res.cookie).toHaveBeenCalledWith('bb_google_inscription', 'identite-chiffree', expect.objectContaining({
      httpOnly: true, sameSite: 'strict', path: '/api/v1/auth/google', maxAge: 1_800_000,
    }));
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://omnicare.test/auth/register?google=1');
    expect(cookies['setAuthCookies']).not.toHaveBeenCalled();
  });

  it('le patient a annule chez Google', async () => {
    const res = reponse();
    await retourGoogleController(requete({ error: 'access_denied', state: 's' }), res as unknown as Response);
    expect(google['echangerCode']).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://omnicare.test/auth/login?google=annule');
  });

  it('un etat faux ne va pas plus loin', async () => {
    google['lireEtat'].mockImplementation(() => { throw new google.ErreurGoogle('expire'); });
    const res = reponse();
    await retourGoogleController(requete({ code: 'c', state: 'faux' }), res as unknown as Response);
    expect(google['echangerCode']).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://omnicare.test/auth/login?google=expire');
  });

  it('une erreur pendant la liaison revient au profil', async () => {
    google['lireEtat'].mockReturnValue({ intention: 'liaison', userId: 'u1' });
    google['traiterRetour'].mockResolvedValue({ type: 'erreur', code: 'deja_lie' });
    const res = reponse();
    await retourGoogleController(requete({ code: 'c', state: 's' }), res as unknown as Response);
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://omnicare.test/patient/profil?google=deja_lie');
  });

  it('une panne imprevue dit echec, sans detail', async () => {
    google['traiterRetour'].mockRejectedValue(new Error('base indisponible'));
    const res = reponse();
    await retourGoogleController(requete({ code: 'c', state: 's' }), res as unknown as Response);
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://omnicare.test/auth/login?google=echec');
  });
});

describe('la production transmet les variables Google a l API', () => {
  // Le compose de production liste une a une les variables de l'API : une
  // variable posee dans Dokploy mais absente de cette liste n'arrive pas. Le
  // 2026-12-30, le bouton disait « indisponible » en production pour ca.
  const { readFileSync } = jest.requireActual<typeof import('fs')>('fs');
  const { join } = jest.requireActual<typeof import('path')>('path');
  const compose = readFileSync(join(__dirname, '../../../docker/docker-compose.prod.yml'), 'utf8');

  it.each(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'])('le compose transmet %s', (nom) => {
    expect(compose).toMatch(new RegExp(`^\\s+${nom}: \\$\\{${nom}:-\\}\\r?$`, 'm'));
  });
});
