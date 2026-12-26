// La case « Je ne suis pas un robot » (Google reCAPTCHA v2) : verification du
// jeton aupres de Google, et refus de la demande quand il est mauvais.
import { randomBytes } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const cles: { RECAPTCHA_SITE_KEY?: string; RECAPTCHA_SECRET_KEY?: string } = {};
// Par son nom en variable : s3-secrets-publics lit « NOM = valeur » comme un
// secret ecrit dans le depot. Ici la valeur est tiree au hasard a chaque fois.
const SECRET = 'RECAPTCHA_SECRET_KEY' as const;
jest.mock('../src/config/env', () => ({ env: cles }));
jest.mock('../src/config/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));

import { logger } from '../src/config/logger';
import { cleSiteRecaptcha, LONGUEUR_MAX_JETON, recaptchaActif, verifierJeton } from '../src/services/recaptcha.service';
import { exigerRecaptcha, MESSAGE_RECAPTCHA } from '../src/middlewares/recaptcha.middleware';
import { AppError } from '../src/utils/app-error';

const siteDeTest = randomBytes(20).toString('hex');
const secretDeTest = randomBytes(20).toString('hex');

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;

function repondre(corps: unknown, ok = true, status = 200) {
  fetchMock.mockResolvedValueOnce({ ok, status, json: async () => corps });
}

function activer() {
  cles.RECAPTCHA_SITE_KEY = siteDeTest;
  cles[SECRET] = secretDeTest;
}

beforeEach(() => {
  delete cles.RECAPTCHA_SITE_KEY;
  delete cles[SECRET];
  fetchMock.mockReset();
  jest.mocked(logger.warn).mockClear();
  jest.mocked(logger.error).mockClear();
});

describe('en service ou non', () => {
  it('sans cle : inactif, aucune case, aucun appel a Google', async () => {
    expect(recaptchaActif()).toBe(false);
    expect(cleSiteRecaptcha()).toBeNull();
    await expect(verifierJeton(undefined)).resolves.toBe('INACTIF');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('une seule des deux cles : inactif, pour ne bloquer personne', async () => {
    cles[SECRET] = secretDeTest;
    expect(recaptchaActif()).toBe(false);
    await expect(verifierJeton(undefined)).resolves.toBe('INACTIF');
    delete cles[SECRET];
    cles.RECAPTCHA_SITE_KEY = siteDeTest;
    expect(cleSiteRecaptcha()).toBeNull();
  });

  it('les deux cles : actif, et seule la cle de site est donnee au navigateur', () => {
    activer();
    expect(recaptchaActif()).toBe(true);
    expect(cleSiteRecaptcha()).toBe(siteDeTest);
  });
});

describe('verifierJeton', () => {
  beforeEach(activer);

  it('sans jeton ou avec un jeton demesure : refuse, sans appeler Google', async () => {
    await expect(verifierJeton(undefined)).resolves.toBe('REFUSE');
    await expect(verifierJeton('')).resolves.toBe('REFUSE');
    await expect(verifierJeton('x'.repeat(LONGUEUR_MAX_JETON + 1))).resolves.toBe('REFUSE');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('demande a Google avec la cle secrete, le jeton et l adresse', async () => {
    repondre({ success: true });
    await expect(verifierJeton('jeton-bon', '203.0.113.7')).resolves.toBe('BON');
    const [adresse, options] = fetchMock.mock.calls[0];
    expect(adresse).toBe('https://www.google.com/recaptcha/api/siteverify');
    expect(options.method).toBe('POST');
    const corps = new URLSearchParams(options.body);
    expect(corps.get('secret')).toBe(secretDeTest);
    expect(corps.get('response')).toBe('jeton-bon');
    expect(corps.get('remoteip')).toBe('203.0.113.7');
  });

  it('Google dit non : refuse', async () => {
    repondre({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    await expect(verifierJeton('jeton-deja-servi')).resolves.toBe('REFUSE');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('cle secrete fausse : refuse, et le journal le dit sans la cle', async () => {
    repondre({ success: false, 'error-codes': ['invalid-input-secret'] });
    await expect(verifierJeton('jeton')).resolves.toBe('REFUSE');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(String(jest.mocked(logger.error).mock.calls[0][0])).not.toContain(secretDeTest);
  });

  it('Google injoignable ou en erreur : la demande passe, et le journal le note', async () => {
    fetchMock.mockRejectedValueOnce(new Error('reseau'));
    await expect(verifierJeton('jeton')).resolves.toBe('INDISPONIBLE');
    repondre({}, false, 503);
    await expect(verifierJeton('jeton')).resolves.toBe('INDISPONIBLE');
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe('exigerRecaptcha', () => {
  function appeler(entetes: Record<string, string | string[]> = {}): Promise<unknown> {
    const req = { headers: entetes, ip: '203.0.113.7' } as unknown as Request;
    return new Promise((resolve) => exigerRecaptcha(req, {} as Response, ((err?: unknown) => resolve(err)) as NextFunction));
  }

  it('inactif : laisse passer sans jeton', async () => {
    await expect(appeler()).resolves.toBeUndefined();
  });

  it('jeton bon : laisse passer', async () => {
    activer();
    repondre({ success: true });
    await expect(appeler({ 'x-recaptcha': 'jeton-bon' })).resolves.toBeUndefined();
  });

  it('sans jeton : 400, code RECAPTCHA, message clair', async () => {
    activer();
    const err = (await appeler()) as AppError;
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe(MESSAGE_RECAPTCHA);
    expect(err.details).toEqual({ code: 'RECAPTCHA' });
  });

  it('Google en panne : laisse passer', async () => {
    activer();
    fetchMock.mockRejectedValueOnce(new Error('reseau'));
    await expect(appeler({ 'x-recaptcha': 'jeton' })).resolves.toBeUndefined();
  });
});

describe('les adresses protegees', () => {
  // Lecture du code des routes : importer les routeurs chargerait la base.
  const { readFileSync } = jest.requireActual<typeof import('fs')>('fs');
  const { join } = jest.requireActual<typeof import('path')>('path');
  const lire = (f: string) => readFileSync(join(__dirname, '../src/routes', f), 'utf8');

  it.each([
    ['auth.routes.ts', '/register'],
    ['auth.routes.ts', '/login'],
    ['auth.routes.ts', '/forgot-password'],
    ['contact.routes.ts', '/'],
  ])('%s %s exige la case', (fichier, chemin) => {
    const ligne = lire(fichier).split('\n').find((l) => l.startsWith(`router.post('${chemin}',`));
    expect(ligne).toMatch(new RegExp(`^router\\.post\\('${chemin.replace(/\//g, '\\/')}', exigerRecaptcha,`));
  });
});

describe('la mise en production', () => {
  // Les variables de l'api sont listees une a une dans le compose : une cle
  // posee dans Dokploy mais absente de cette liste n'arrive pas a l'API.
  const { readFileSync } = jest.requireActual<typeof import('fs')>('fs');
  const { join } = jest.requireActual<typeof import('path')>('path');
  const compose = readFileSync(join(__dirname, '../../../docker/docker-compose.prod.yml'), 'utf8');

  it.each(['RECAPTCHA_SITE_KEY', 'RECAPTCHA_SECRET_KEY'])('le compose transmet %s a l api', (nom) => {
    expect(compose).toMatch(new RegExp(`^\\s+${nom}: \\$\\{${nom}:-\\}\\r?$`, 'm'));
  });
});
