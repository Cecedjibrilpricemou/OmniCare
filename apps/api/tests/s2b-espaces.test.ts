// S2b, règle 5 : chaque espace n'accepte que ses propres comptes.
//
// `espace.test.ts` vérifie la table et les petites fonctions. Ici, on vérifie
// la porte elle-même : `authenticate`, que traverse chaque demande. Si une
// modification la contourne ou l'oublie, ce test bloque la CI.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

import { readFileSync } from 'fs';
import { join } from 'path';
import { ESPACE_DU_ROLE, type EspacePlateforme } from '@baobaoheath/shared-types';
import { Role } from '../src/config/generated/client/client';
import { authenticate } from '../src/middlewares/auth.middleware';
import { HorsEspaceError } from '../src/utils/espace';

jest.mock('../src/config/prisma', () => ({ prisma: { session: { findUnique: jest.fn() } } }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/utils/jwt.utils', () => ({ verifyAccessToken: jest.fn() }));

const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { session: { findUnique: jest.Mock } } };
const { verifyAccessToken } = jest.requireMock('../src/utils/jwt.utils') as { verifyAccessToken: jest.Mock };

const ESPACES: EspacePlateforme[] = ['front', 'pro', 'admin'];
const ROLES = Object.values(Role) as string[];

/** Une session valide pour ce rôle ; le code d'application est en place. */
function sessionDe(role: string): void {
  verifyAccessToken.mockReturnValue({ userId: 'u-1', role, sessionId: 's-1' });
  prisma.session.findUnique.mockResolvedValue({
    id: 's-1', idUtilisateur: 'u-1', expireLe: new Date(Date.now() + 60_000),
    utilisateur: { id: 'u-1', role, estActif: true, twoFaActive: true },
  });
}

async function passer(espace: EspacePlateforme | null): Promise<unknown> {
  const next = jest.fn();
  const headers: Record<string, string> = { authorization: 'Bearer x' };
  if (espace) headers['x-espace'] = espace;
  await authenticate({ headers, cookies: {}, method: 'GET', originalUrl: '/api/v1/auth/me' } as never, {} as never, next);
  return next.mock.calls[0]?.[0];
}

describe('chaque espace n accepte que ses comptes', () => {
  it('chaque role de la base a un espace, et un seul', () => {
    for (const role of ROLES) {
      expect({ role, espace: ESPACES.includes(ESPACE_DU_ROLE[role as keyof typeof ESPACE_DU_ROLE]) }).toEqual({ role, espace: true });
    }
  });

  it.each(ROLES)('%s : entre dans son espace, refuse dans les deux autres', async (role) => {
    sessionDe(role);
    const sien = ESPACE_DU_ROLE[role as keyof typeof ESPACE_DU_ROLE];
    for (const espace of ESPACES) {
      const resultat = await passer(espace);
      if (espace === sien) expect({ espace, resultat }).toEqual({ espace, resultat: undefined });
      else expect(resultat).toBeInstanceOf(HorsEspaceError);
    }
  });

  it('le site unique d avant la bascule (aucun en-tete) laisse entrer', async () => {
    sessionDe('PATIENT');
    expect(await passer(null)).toBeUndefined();
  });

  // Le temps reel ne passe pas par `authenticate` : sa poignee de main doit
  // poser le meme controle, sinon un compte suivrait en direct un espace
  // ou il ne peut pas entrer.
  it('la poignee de main du temps reel pose le meme controle', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'realtime', 'socket.server.ts'), 'utf8');
    expect(source).toMatch(/roleDansLEspace\(espaceDeLaDemande\(socket\.handshake\.headers\)/);
  });
});
