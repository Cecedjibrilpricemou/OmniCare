// S3, point 4 : la connexion. HTTPS partout, HSTS, cookies de connexion,
// CORS limite a nos propres sites.
//
// Les regles se jugent seules (transport-production.ts) ; le reste se juge
// sur les fichiers eux-memes : un en-tete retire de nginx ou une option
// retiree de helmet ne casserait aucun autre test.
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../src/config/env', () => ({
  env: { NODE_ENV: 'production', JWT_SECRET: 'x', JWT_REFRESH_SECRET: 'y' },
}));
jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/utils/jwt.utils', () => ({ verifyAccessToken: jest.fn() }));
jest.mock('../src/services/audience.service', () => ({ noterCompteActif: jest.fn() }));

import {
  adresseSure,
  HSTS,
  originesSures,
  transportDeProduction,
} from '../src/config/transport-production';
import { clearAuthCookies, setAppareilCookie, setAuthCookies } from '../src/utils/auth-cookies';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

describe('S3 transport : origines du CORS en production', () => {
  it('garde les origines https et les adresses locales', () => {
    const avertir = jest.fn();
    expect(
      originesSures(
        ['https://omnicare.example', 'https://pro.omnicare.example', 'http://localhost:4200', 'http://127.0.0.1:8080'],
        avertir,
      ),
    ).toEqual(['https://omnicare.example', 'https://pro.omnicare.example', 'http://localhost:4200', 'http://127.0.0.1:8080']);
    expect(avertir).not.toHaveBeenCalled();
  });

  it('retire une origine en clair, `*` et une adresse illisible, en le disant', () => {
    const avertir = jest.fn();
    expect(
      originesSures(['http://omnicare.example', '*', 'omnicare.example', 'https://omnicare.example'], avertir),
    ).toEqual(['https://omnicare.example']);
    expect(avertir).toHaveBeenCalledTimes(3);
    expect(avertir.mock.calls[0][0]).toContain('http://omnicare.example');
  });

  it('ne prend pas un faux hote local pour un vrai', () => {
    expect(originesSures(['http://localhost.attaquant.example'], jest.fn())).toEqual([]);
  });
});

describe('S3 transport : adresses des liens en production', () => {
  it('remplace http:// par https:// pour un site public, en le disant', () => {
    const avertir = jest.fn();
    expect(adresseSure('FRONTEND_URL', 'http://omnicare.example', avertir)).toBe('https://omnicare.example');
    expect(avertir).toHaveBeenCalledTimes(1);
  });

  it('laisse une adresse https, locale ou absente telle quelle', () => {
    const avertir = jest.fn();
    expect(adresseSure('FRONTEND_URL', 'https://omnicare.example', avertir)).toBe('https://omnicare.example');
    expect(adresseSure('FRONTEND_URL', 'http://localhost:4200', avertir)).toBe('http://localhost:4200');
    expect(adresseSure('PRO_URL', undefined, avertir)).toBeUndefined();
    expect(avertir).not.toHaveBeenCalled();
  });

  it('applique les deux regles a la configuration, sans toucher au reste', () => {
    const config = transportDeProduction(
      {
        ALLOWED_ORIGINS: ['http://omnicare.example', 'https://omnicare.example'],
        FRONTEND_URL: 'http://omnicare.example',
        PRO_URL: 'http://pro.omnicare.example',
        ADMIN_URL: undefined,
        PORT: 3000,
      },
      jest.fn(),
    );
    expect(config).toEqual({
      ALLOWED_ORIGINS: ['https://omnicare.example'],
      FRONTEND_URL: 'https://omnicare.example',
      PRO_URL: 'https://pro.omnicare.example',
      ADMIN_URL: undefined,
      PORT: 3000,
    });
  });

  it('est branche au demarrage, en production seulement, sans arreter l API', () => {
    const source = lire('apps/api/src/config/env.ts');
    const production = source.slice(source.indexOf("if (result.data.NODE_ENV === 'production')"));
    expect(production).toMatch(/return transportDeProduction\(result\.data,/);
  });
});

describe('S3 transport : cookies de connexion en production', () => {
  type Appel = { nom: string; options: Record<string, unknown> };
  function fausseReponse() {
    const appels: Appel[] = [];
    const res = {
      cookie: (nom: string, _v: string, options: Record<string, unknown>) => appels.push({ nom, options }),
      clearCookie: (nom: string, options: Record<string, unknown>) => appels.push({ nom, options }),
    };
    return { res: res as never, appels };
  }

  it('portent Secure et SameSite=Strict ; seul le jeton CSRF est lisible par la page', () => {
    const { res, appels } = fausseReponse();
    setAuthCookies(res, { accessToken: 'a.b.c', refreshToken: 'r' } as never);
    setAppareilCookie(res, 'jeton');
    clearAuthCookies(res);

    expect(appels.length).toBe(7);
    for (const { nom, options } of appels) {
      expect({ nom, secure: options.secure, sameSite: options.sameSite }).toEqual({ nom, secure: true, sameSite: 'strict' });
      expect({ nom, httpOnly: options.httpOnly }).toEqual({ nom, httpOnly: nom !== 'bb_csrf' });
    }
  });

  it('n envoie le jeton de renouvellement et l appareil qu aux routes de connexion', () => {
    const { res, appels } = fausseReponse();
    setAuthCookies(res, { accessToken: 'a.b.c', refreshToken: 'r' } as never);
    setAppareilCookie(res, 'jeton');
    const chemins = Object.fromEntries(appels.map((a) => [a.nom, a.options.path]));
    expect(chemins).toEqual({
      bb_refresh: '/api/v1/auth',
      bb_access: '/api/v1',
      bb_csrf: '/',
      bb_appareil: '/api/v1/auth',
    });
  });
});

describe('S3 transport : en-tetes HTTP', () => {
  const index = lire('apps/api/src/index.ts');

  it('l API pose HSTS avec la valeur ecrite, un an et sous-domaines, sans preload', () => {
    expect(index).toContain('app.use(helmet({ strictTransportSecurity: HSTS }));');
    expect(HSTS).toEqual({ maxAge: 31_536_000, includeSubDomains: true, preload: false });
  });

  it('le CORS n accepte que les origines declarees, avec les en-tetes attendus', () => {
    const cors = index.slice(index.indexOf('const corsOptions = {'), index.indexOf('app.use(cors(corsOptions));'));
    expect(cors).toContain('origin: env.ALLOWED_ORIGINS,');
    expect(cors).toContain('credentials: true,');
    // X-Recaptcha : le jeton de la case « Je ne suis pas un robot ».
    expect(cors).toContain("allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Recaptcha'],");
    expect(cors).not.toMatch(/origin:\s*(true|'\*'|"\*")/);
  });

  it('nginx pose sur les pages le meme HSTS que l API, et les autres en-tetes', () => {
    const securite = lire('apps/web/nginx-securite.conf');
    const attendu = `max-age=${HSTS.maxAge}${HSTS.includeSubDomains ? '; includeSubDomains' : ''}${HSTS.preload ? '; preload' : ''}`;
    expect(securite).toContain(`add_header Strict-Transport-Security "${attendu}" always;`);
    expect(securite).toContain('add_header X-Content-Type-Options "nosniff" always;');
    expect(securite).toContain('add_header Referrer-Policy "strict-origin-when-cross-origin" always;');
    expect(securite).toContain('add_header X-Frame-Options "SAMEORIGIN" always;');
  });

  it('nginx inclut ces en-tetes dans chaque location qui pose un add_header', () => {
    // Un seul add_header dans une location fait oublier ceux du niveau
    // au-dessus : chaque location doit donc les inclure elle-meme.
    const nginx = lire('apps/web/nginx.conf');
    const blocs = nginx.split(/\n    location /).slice(1);
    const avecEnTete = blocs.filter((b) => b.slice(0, b.indexOf('\n    }')).includes('add_header'));
    expect(avecEnTete.length).toBeGreaterThanOrEqual(5);
    for (const bloc of avecEnTete) {
      const corps = bloc.slice(0, bloc.indexOf('\n    }'));
      expect({ location: corps.split('\n')[0], inclus: corps.includes('include /etc/nginx/securite.conf;') }).toEqual({
        location: corps.split('\n')[0],
        inclus: true,
      });
    }
    expect(nginx).toContain('server_tokens off;');
  });

  it('l image web copie le fichier des en-tetes la ou nginx.conf le cherche', () => {
    expect(lire('apps/web/Dockerfile')).toContain('COPY apps/web/nginx-securite.conf /etc/nginx/securite.conf');
  });
});
