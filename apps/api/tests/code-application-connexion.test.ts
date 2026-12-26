// Securite S1d (2026-12-06) : la connexion d'un compte du back-office avec
// son code d'application.
//
// Ce que ce fichier tient :
//   - le code d'application en place, aucun code ne part par courriel : la
//     reponse demande celui de l'application ;
//   - pas encore en place, le courriel sert une derniere fois ;
//   - un medecin garde son code par courriel ;
//   - le bon mot de passe seul ne remet plus a zero le compteur d'echecs :
//     seul le bon code de l'application le fait ;
//   - un code d'application faux compte dans le blocage progressif ;
//   - un compte bloque attend, meme avec le bon code.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    session: { create: jest.fn() },
    evenementConnexion: { create: jest.fn() },
    authOtp: { findFirst: jest.fn(), create: jest.fn(), deleteMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('../src/services/email.service', () => ({
  envoyerOtpConnexion: jest.fn().mockResolvedValue(undefined),
  envoyerAlerteBlocageCompte: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/appareils.service', () => ({ reconnaitreAppareil: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/code-application.service', () => ({ verifierSecondFacteur: jest.fn() }));
jest.mock('../src/utils/jwt.utils', () => ({ generateTokenPair: jest.fn(() => ({ accessToken: 'a', refreshToken: 'r' })) }));
jest.mock('../src/utils/password.utils', () => ({
  hashPassword: jest.fn().mockResolvedValue('$hashed'),
  verifyPassword: jest.fn(),
}));

import { login, verifyLoginOtp } from '../src/services/auth.service';
import { AppError, ValidationError } from '../src/utils/app-error';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; update: M; updateMany: M };
    session: { create: M };
    evenementConnexion: { create: M };
    authOtp: { findFirst: M; create: M; deleteMany: M; update: M; updateMany: M };
    $transaction: M;
  };
};
const { envoyerOtpConnexion } = jest.requireMock('../src/services/email.service') as { envoyerOtpConnexion: M };
const { verifierSecondFacteur } = jest.requireMock('../src/services/code-application.service') as { verifierSecondFacteur: M };
const { verifyPassword } = jest.requireMock('../src/utils/password.utils') as { verifyPassword: M };

const ADMIN = {
  id: 'adm-1', role: 'ADMIN_NATIONAL', email: 'mamadou@exemple.gn', estActif: true, motDePasseHash: '$h',
  prenom: 'Mamadou', nom: 'Sow', langue: 'fr', idStructure: null,
  twoFaActive: true, twoFaSecret: 'chiffre', echecsConnexion: 3, niveauBlocage: 1, bloqueJusquA: null,
};
const DEFI = { id: 'otp-1', codeHash: '', methode: 'APPLICATION', expireLe: new Date(Date.now() + 600_000), tentatives: 0, maxTentatives: 5 };
const remiseAZero = (appel: unknown[]) => (appel[0] as { data: Record<string, unknown> }).data.echecsConnexion === 0;

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.update.mockResolvedValue({ echecsConnexion: 4, niveauBlocage: 1 });
  prisma.authOtp.create.mockResolvedValue({ id: 'otp-1' });
  prisma.authOtp.updateMany.mockResolvedValue({ count: 1 });
  verifyPassword.mockResolvedValue(true);
});

describe('login d un compte du back-office', () => {
  it('code d application en place : aucun courriel, la reponse demande l application', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    const r = await login({ identifiant: 'mamadou@exemple.gn', motDePasse: 'Bon-Mot-De-Passe-2026' }, { espace: 'admin' });
    expect(r).toMatchObject({ requiresOtp: true, methode: 'APPLICATION', email: 'mamadou@exemple.gn' });
    expect(r).not.toHaveProperty('devOtp');
    expect(envoyerOtpConnexion).not.toHaveBeenCalled();
    expect(prisma.authOtp.create.mock.calls[0][0].data).toMatchObject({ methode: 'APPLICATION', codeHash: '', idUtilisateur: 'adm-1' });
  });

  it('le bon mot de passe seul ne remet pas le compteur d echecs a zero', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    await login({ identifiant: 'mamadou@exemple.gn', motDePasse: 'Bon-Mot-De-Passe-2026' }, { espace: 'admin' });
    expect(prisma.utilisateur.update.mock.calls.some(remiseAZero)).toBe(false);
  });

  it('pas encore en place : le code part par courriel, une derniere fois', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...ADMIN, twoFaActive: false, twoFaSecret: null });
    const r = await login({ identifiant: 'mamadou@exemple.gn', motDePasse: 'Bon-Mot-De-Passe-2026' }, { espace: 'admin' });
    expect(r).not.toHaveProperty('methode', 'APPLICATION');
    expect(envoyerOtpConnexion).toHaveBeenCalledTimes(1);
  });

  it('un medecin garde son code par courriel', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...ADMIN, role: 'MEDECIN', twoFaActive: false, echecsConnexion: 0, niveauBlocage: 0 });
    await login({ identifiant: 'mamadou@exemple.gn', motDePasse: 'Bon-Mot-De-Passe-2026' }, { espace: 'pro' });
    expect(envoyerOtpConnexion).toHaveBeenCalledTimes(1);
    expect(prisma.authOtp.create.mock.calls[0][0].data).not.toHaveProperty('methode');
  });
});

describe('le code de l application a la seconde etape', () => {
  beforeEach(() => {
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    prisma.authOtp.findFirst.mockResolvedValue(DEFI);
  });

  it('le bon code : la session s ouvre, et le compteur d echecs revient a zero', async () => {
    verifierSecondFacteur.mockResolvedValue(true);
    await expect(verifyLoginOtp({ email: 'mamadou@exemple.gn', code: '123456' }, { espace: 'admin' }))
      .resolves.toEqual({ accessToken: 'a', refreshToken: 'r' });
    expect(verifierSecondFacteur).toHaveBeenCalledWith(ADMIN, '123456');
    expect(verifyPassword).not.toHaveBeenCalled();
    expect(prisma.utilisateur.update.mock.calls.some(remiseAZero)).toBe(true);
  });

  it('un code de secours passe par le meme chemin', async () => {
    verifierSecondFacteur.mockResolvedValue(true);
    await verifyLoginOtp({ email: 'mamadou@exemple.gn', code: 'K7QM-3XPA' }, { espace: 'admin' });
    expect(verifierSecondFacteur).toHaveBeenCalledWith(ADMIN, 'K7QM-3XPA');
  });

  it('un code faux compte comme un mot de passe faux', async () => {
    verifierSecondFacteur.mockResolvedValue(false);
    await expect(verifyLoginOtp({ email: 'mamadou@exemple.gn', code: '000000' }, { espace: 'admin' }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(prisma.utilisateur.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'adm-1' }, data: { echecsConnexion: { increment: 1 } },
    }));
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('au seuil, le compte est bloque et le defi ferme', async () => {
    verifierSecondFacteur.mockResolvedValue(false);
    prisma.utilisateur.update.mockResolvedValue({ echecsConnexion: 5, niveauBlocage: 1 });
    prisma.utilisateur.updateMany.mockResolvedValue({ count: 1 });
    const erreur = await verifyLoginOtp({ email: 'mamadou@exemple.gn', code: '000000' }, { espace: 'admin' }).catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(AppError);
    expect((erreur as AppError).statusCode).toBe(429);
    expect((erreur as AppError).details).toMatchObject({ code: 'COMPTE_BLOQUE' });
  });

  it('un compte bloque attend, meme avec le bon code', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...ADMIN, bloqueJusquA: new Date(Date.now() + 15 * 60_000) });
    verifierSecondFacteur.mockResolvedValue(true);
    const erreur = await verifyLoginOtp({ email: 'mamadou@exemple.gn', code: '123456' }, { espace: 'admin' }).catch((e: unknown) => e);
    expect((erreur as AppError).statusCode).toBe(429);
    expect(verifierSecondFacteur).not.toHaveBeenCalled();
    expect(prisma.session.create).not.toHaveBeenCalled();
  });
});
