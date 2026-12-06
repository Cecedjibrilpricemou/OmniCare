// Mot de passe oublie : un code a 6 chiffres par courriel, sans lien
// (decision du 2026-11-23).
//
// Ce que ce fichier tient :
//   - la demande repond pareil, que l'adresse ait un compte ou non ;
//   - le courriel porte le code, pas de lien ; le code est garde hache ;
//   - le code : 15 minutes, 5 essais, une seule fois ; tout echec donne le
//     meme message, qui ne dit pas si l'adresse a un compte ;
//   - le bon code ouvre un jeton de 10 minutes, accepte par /reset-password ;
//   - un jeton refuse porte son propre code d'erreur : l'ecran le distingue
//     d'un mot de passe refuse par la regle.
import { createHash } from 'crypto';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn(), update: jest.fn() },
    motDePasseReset: {
      findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(),
      update: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn(),
    },
    session: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/email.service', () => ({
  envoyerOtpConnexion: jest.fn(), envoyerEmailResetMotDePasse: jest.fn(),
}));
jest.mock('../src/services/privacy.service', () => ({ initialiserConsentementsParDefaut: jest.fn() }));
// Hachage lisible : le test voit ce qui est garde, et le bon code se reconnait.
jest.mock('../src/utils/password.utils', () => ({
  hashPassword: jest.fn(async (v: string) => `hache:${v}`),
  verifyPassword: jest.fn(async (v: string, h: string) => h === `hache:${v}`),
}));
jest.mock('../src/utils/otp-developpement', () => ({ peutRenvoyerOtpEnClair: jest.fn(() => false) }));

import {
  demanderResetMotDePasse,
  reinitialiserMotDePasse,
  verifierCodeReset,
} from '../src/services/auth.service';
import { AppError } from '../src/utils/app-error';

const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: jest.Mock; update: jest.Mock };
    motDePasseReset: {
      findUnique: jest.Mock; findFirst: jest.Mock; create: jest.Mock;
      update: jest.Mock; updateMany: jest.Mock; deleteMany: jest.Mock;
    };
    session: { deleteMany: jest.Mock };
    $transaction: jest.Mock;
  };
};
const { envoyerEmailResetMotDePasse } = jest.requireMock('../src/services/email.service') as {
  envoyerEmailResetMotDePasse: jest.Mock;
};
const { peutRenvoyerOtpEnClair } = jest.requireMock('../src/utils/otp-developpement') as {
  peutRenvoyerOtpEnClair: jest.Mock;
};

const AWA = {
  id: 'u-1', email: 'awa@exemple.gn', prenom: 'Awa', nom: 'Diallo', estActif: true, role: 'PHARMACIEN',
};
const dans = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** L'erreur levee, avec son code. */
async function echec(p: Promise<unknown>): Promise<AppError> {
  try { await p; } catch (e) { return e as AppError; }
  throw new Error("aucune erreur levee");
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.motDePasseReset.updateMany.mockResolvedValue({ count: 1 });
  peutRenvoyerOtpEnClair.mockReturnValue(false);
});

describe('etape 1 : demander un code', () => {
  it("adresse sans compte : meme reponse, rien n'est cree ni envoye", async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);
    await expect(demanderResetMotDePasse({ email: 'inconnu@exemple.gn' })).resolves.toEqual({ expireDansMinutes: 15 });
    expect(prisma.motDePasseReset.create).not.toHaveBeenCalled();
    expect(envoyerEmailResetMotDePasse).not.toHaveBeenCalled();
  });

  it('compte desactive : meme reponse, rien envoye', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...AWA, estActif: false });
    await expect(demanderResetMotDePasse({ email: AWA.email })).resolves.toEqual({ expireDansMinutes: 15 });
    expect(envoyerEmailResetMotDePasse).not.toHaveBeenCalled();
  });

  it('compte actif : remplace la demande en cours, garde le code hache, envoie le code', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(AWA);
    const r = await demanderResetMotDePasse({ email: ' AWA@exemple.gn ' });

    expect(r).toEqual({ expireDansMinutes: 15 });
    expect(prisma.utilisateur.findUnique).toHaveBeenCalledWith({ where: { email: 'awa@exemple.gn' } });
    expect(prisma.motDePasseReset.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'u-1' } });

    const envoi = envoyerEmailResetMotDePasse.mock.calls[0][0] as { code: string; expireDansMinutes: number };
    expect(envoi.code).toMatch(/^\d{6}$/);
    expect(envoi.expireDansMinutes).toBe(15);
    expect(envoi).not.toHaveProperty('lienReset');

    const cree = prisma.motDePasseReset.create.mock.calls[0][0].data;
    expect(cree.codeHash).toBe(`hache:${envoi.code}`);
    expect(cree).not.toHaveProperty('tokenHash');
    const minutes = (cree.expireLe.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
  });

  it("courriel en echec : rien ne le dit, sauf en developpement ou le code revient a l'ecran", async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(AWA);
    envoyerEmailResetMotDePasse.mockRejectedValue(new Error('smtp'));
    await expect(demanderResetMotDePasse({ email: AWA.email })).resolves.toEqual({ expireDansMinutes: 15 });

    peutRenvoyerOtpEnClair.mockReturnValue(true);
    const r = await demanderResetMotDePasse({ email: AWA.email });
    expect(r.devCode).toMatch(/^\d{6}$/);
  });
});

describe('etape 2 : verifier le code', () => {
  const demande = (champs: Record<string, unknown> = {}) => ({
    id: 'r-1', idUtilisateur: 'u-1', codeHash: 'hache:123456', tokenHash: null,
    tentatives: 0, utiliseLe: null, expireLe: dans(10), ...champs,
  });

  beforeEach(() => prisma.utilisateur.findUnique.mockResolvedValue(AWA));

  it('le bon code ouvre un jeton de 10 minutes et ne sert plus', async () => {
    prisma.motDePasseReset.findFirst.mockResolvedValue(demande());
    const r = await verifierCodeReset({ email: AWA.email, code: '123456' });

    expect(r.jeton).toMatch(/^[0-9a-f]{64}$/);
    expect(r.expireDansMinutes).toBe(10);
    const maj = prisma.motDePasseReset.update.mock.calls.at(-1)![0];
    expect(maj.where).toEqual({ id: 'r-1' });
    expect(maj.data.codeHash).toBeNull();
    expect(maj.data.tokenHash).toBe(createHash('sha256').update(r.jeton).digest('hex'));
    // On ne cherche qu'une demande dont le code n'a pas encore servi.
    expect(prisma.motDePasseReset.findFirst.mock.calls[0][0].where).toMatchObject({ utiliseLe: null, tokenHash: null });
  });

  it("chaque essai est compte, d'une seule ecriture conditionnelle", async () => {
    prisma.motDePasseReset.findFirst.mockResolvedValue(demande());
    await echec(verifierCodeReset({ email: AWA.email, code: '000000' }));
    expect(prisma.motDePasseReset.updateMany).toHaveBeenCalledWith({
      where: { id: 'r-1', utiliseLe: null, tentatives: { lt: 5 } },
      data: { tentatives: { increment: 1 } },
    });
  });

  it('le cinquieme mauvais code met fin a la demande', async () => {
    prisma.motDePasseReset.findFirst.mockResolvedValue(demande({ tentatives: 4 }));
    const e = await echec(verifierCodeReset({ email: AWA.email, code: '000000' }));
    expect(e.details).toEqual({ code: 'CODE_RESET_INVALIDE' });
    expect(prisma.motDePasseReset.update).toHaveBeenCalledWith({
      where: { id: 'r-1' }, data: { utiliseLe: expect.any(Date) },
    });
  });

  it('plus aucun essai disponible : refuse, meme le bon code', async () => {
    prisma.motDePasseReset.findFirst.mockResolvedValue(demande({ tentatives: 5 }));
    prisma.motDePasseReset.updateMany.mockResolvedValue({ count: 0 });
    const e = await echec(verifierCodeReset({ email: AWA.email, code: '123456' }));
    expect(e.details).toEqual({ code: 'CODE_RESET_INVALIDE' });
  });

  it('code expire : refuse et met fin a la demande', async () => {
    prisma.motDePasseReset.findFirst.mockResolvedValue(demande({ expireLe: dans(-1) }));
    const e = await echec(verifierCodeReset({ email: AWA.email, code: '123456' }));
    expect(e.details).toEqual({ code: 'CODE_RESET_INVALIDE' });
    expect(prisma.motDePasseReset.updateMany).not.toHaveBeenCalled();
  });

  it("le meme message partout : adresse sans compte, pas de demande, mauvais code", async () => {
    prisma.utilisateur.findUnique.mockResolvedValueOnce(null);
    const sansCompte = await echec(verifierCodeReset({ email: 'x@exemple.gn', code: '123456' }));

    prisma.motDePasseReset.findFirst.mockResolvedValueOnce(null);
    const sansDemande = await echec(verifierCodeReset({ email: AWA.email, code: '123456' }));

    prisma.motDePasseReset.findFirst.mockResolvedValueOnce(demande());
    const mauvais = await echec(verifierCodeReset({ email: AWA.email, code: '654321' }));

    for (const e of [sansCompte, sansDemande, mauvais]) {
      expect(e.statusCode).toBe(400);
      expect(e.message).toBe(sansCompte.message);
      expect(e.details).toEqual({ code: 'CODE_RESET_INVALIDE' });
    }
  });
});

describe('etape 3 : le nouveau mot de passe', () => {
  it('un jeton inconnu, deja utilise ou expire porte son propre code', async () => {
    for (const enregistrement of [
      null,
      { id: 'r-1', idUtilisateur: 'u-1', utiliseLe: new Date(), expireLe: dans(5) },
      { id: 'r-1', idUtilisateur: 'u-1', utiliseLe: null, expireLe: dans(-1) },
    ]) {
      prisma.motDePasseReset.findUnique.mockResolvedValueOnce(enregistrement);
      const e = await echec(reinitialiserMotDePasse({ token: 'a'.repeat(64), nouveauMotDePasse: 'Kola-Bleue-8314' }));
      expect(e.details).toEqual({ code: 'JETON_RESET_INVALIDE' });
    }
  });

  it('un mot de passe refuse par la regle ne porte pas ce code', async () => {
    prisma.motDePasseReset.findUnique.mockResolvedValue({ id: 'r-1', idUtilisateur: 'u-1', utiliseLe: null, expireLe: dans(5) });
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_NATIONAL' });
    const e = await echec(reinitialiserMotDePasse({ token: 'a'.repeat(64), nouveauMotDePasse: 'abcd2345' }));
    expect(e.details).toBeUndefined();
  });

  it('le bon jeton change le mot de passe, sert une fois et ferme les sessions', async () => {
    prisma.motDePasseReset.findUnique.mockResolvedValue({ id: 'r-1', idUtilisateur: 'u-1', utiliseLe: null, expireLe: dans(5) });
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'PHARMACIEN' });
    await reinitialiserMotDePasse({ token: 'a'.repeat(64), nouveauMotDePasse: 'Kola-Bleue-8314' });
    expect(prisma.utilisateur.update).toHaveBeenCalled();
    expect(prisma.motDePasseReset.update).toHaveBeenCalledWith({ where: { id: 'r-1' }, data: { utiliseLe: expect.any(Date) } });
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'u-1' } });
  });
});
