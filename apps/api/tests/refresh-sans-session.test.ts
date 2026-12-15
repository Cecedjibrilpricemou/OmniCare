// Le renouvellement de session sans session (2026-12-15).
//
// L'application tente un renouvellement a chaque ouverture de page. Un
// visiteur du site public n'a pas de cookie : ce n'est pas une erreur, et
// repondre 400 mettait une ligne rouge dans sa console.
//
// Ce que ce fichier tient :
//   - sans jeton : 200, « pas de session », aucun cookie pose, la base n'est
//     pas interrogee ;
//   - avec un jeton : le renouvellement suit son cours (un jeton faux ou
//     expire reste refuse par le service, voir jeton-refresh.test.ts).
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://127.0.0.1:5432/test';

import type { Request, Response } from 'express';

jest.mock('../src/services/auth.service', () => ({
  refreshTokens: jest.fn(async () => ({ accessToken: 'acces', refreshToken: 'renouvellement' })),
}));

import * as authService from '../src/services/auth.service';
import { refreshController } from '../src/controllers/auth.controller';

function reponse() {
  const res = { status: jest.fn(), json: jest.fn(), cookie: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  res.cookie.mockReturnValue(res);
  return res;
}

const demande = (cookies: Record<string, string>, body: Record<string, unknown> = {}) =>
  ({ cookies, body, headers: {} }) as unknown as Request;

describe('renouveler une session', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sans jeton : pas de session, sans erreur ni cookie', async () => {
    const res = reponse();
    await refreshController(demande({}), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { authenticated: false } });
    expect(res.cookie).not.toHaveBeenCalled();
    expect(authService.refreshTokens).not.toHaveBeenCalled();
  });

  it('avec le cookie : la session est renouvelee', async () => {
    const res = reponse();
    await refreshController(demande({ bb_refresh: 'un-jeton-de-renouvellement' }), res as unknown as Response);
    expect((authService.refreshTokens as jest.Mock).mock.calls[0][0]).toBe('un-jeton-de-renouvellement');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { authenticated: true } });
    expect(res.cookie).toHaveBeenCalled();
  });

  it('un jeton refuse par le service reste une erreur', async () => {
    (authService.refreshTokens as jest.Mock).mockRejectedValueOnce(new Error('expire'));
    await expect(refreshController(demande({ bb_refresh: 'un-jeton-perime-xxxx' }), reponse() as unknown as Response)).rejects.toThrow('expire');
  });
});
