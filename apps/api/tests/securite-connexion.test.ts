// Securite (2026-12-28) : le code d'application des admins de structure.
//
// Ce que ce fichier tient :
//   - super admin, admin national et admin regional : toujours, sans lecture ;
//   - admin de structure : selon l'interrupteur du super admin ;
//   - une session ouverte avant l'activation n'est pas arretee ;
//   - les autres professionnels gardent le code par courriel ;
//   - l'interrupteur se change par le super admin seul, avec son mot de passe
//     et son code ; reactiver ne repousse pas la date.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    parametresSysteme: { findUnique: jest.fn(), upsert: jest.fn() },
    utilisateur: { findUnique: jest.fn(), count: jest.fn() },
    session: { findUnique: jest.fn() },
  };
  return { prisma };
});
jest.mock('../src/utils/cache', () => ({
  withCache: jest.fn((_cle: string, _ttl: number, lire: () => unknown) => lire()),
  cacheDel: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/utils/password.utils', () => ({ verifyPassword: jest.fn() }));
jest.mock('../src/services/code-application.service', () => ({ verifierSecondFacteur: jest.fn() }));
jest.mock('../src/utils/jwt.utils', () => ({ verifyAccessToken: jest.fn() }));

import { prisma } from '../src/config/prisma';
import {
  codeApplicationExige, etatSecuriteConnexion, ID_SECURITE_CONNEXION, modifierSecuriteConnexion,
} from '../src/services/securite-connexion.service';
import { CodeApplicationRequisError, verifySessionFromToken } from '../src/middlewares/auth.middleware';
import { modifierSecuriteConnexionSchema } from '../src/validators/api.schemas';
import { ForbiddenError, ValidationError } from '../src/utils/app-error';

type M = jest.Mock;
const p = prisma as unknown as {
  parametresSysteme: { findUnique: M; upsert: M };
  utilisateur: { findUnique: M; count: M };
  session: { findUnique: M };
};
const { cacheDel } = jest.requireMock('../src/utils/cache') as { cacheDel: M };
const { verifyPassword } = jest.requireMock('../src/utils/password.utils') as { verifyPassword: M };
const { verifierSecondFacteur } = jest.requireMock('../src/services/code-application.service') as { verifierSecondFacteur: M };
const { verifyAccessToken } = jest.requireMock('../src/utils/jwt.utils') as { verifyAccessToken: M };

const DEPUIS = '2026-12-28T10:00:00.000Z';

function interrupteur(actif: boolean, depuis: string | null = actif ? DEPUIS : null) {
  p.parametresSysteme.findUnique.mockResolvedValue({ id: ID_SECURITE_CONNEXION, valeurs: { codeApplicationStructures: actif, depuis } });
}

beforeEach(() => {
  jest.clearAllMocks();
  p.parametresSysteme.findUnique.mockResolvedValue(null);
});

describe('qui doit passer par l’application', () => {
  it.each(['SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_REGIONAL'])('%s : toujours, sans lire le reglage', async (role) => {
    await expect(codeApplicationExige(role)).resolves.toBe(true);
    expect(p.parametresSysteme.findUnique).not.toHaveBeenCalled();
  });

  it.each(['MEDECIN', 'PHARMACIEN', 'INFIRMIER', 'PATIENT'])('%s : jamais, meme interrupteur active', async (role) => {
    interrupteur(true);
    await expect(codeApplicationExige(role)).resolves.toBe(false);
  });

  it('admin de structure, interrupteur jamais touche : le code par courriel', async () => {
    await expect(codeApplicationExige('ADMIN_STRUCTURE')).resolves.toBe(false);
  });

  it('admin de structure, interrupteur active : l’application', async () => {
    interrupteur(true);
    await expect(codeApplicationExige('ADMIN_STRUCTURE')).resolves.toBe(true);
  });

  it('admin de structure, interrupteur desactive : retour au courriel', async () => {
    interrupteur(false);
    await expect(codeApplicationExige('ADMIN_STRUCTURE')).resolves.toBe(false);
  });

  it('une session ouverte avant l’activation reste ouverte ; une session ouverte apres, non', async () => {
    interrupteur(true);
    await expect(codeApplicationExige('ADMIN_STRUCTURE', new Date('2026-12-28T09:00:00Z'))).resolves.toBe(false);
    await expect(codeApplicationExige('ADMIN_STRUCTURE', new Date('2026-12-28T11:00:00Z'))).resolves.toBe(true);
  });
});

describe('la session de l’admin de structure', () => {
  function session(ouverteLe: string, twoFaActive = false) {
    verifyAccessToken.mockReturnValue({ userId: 'u-1', sessionId: 's-1' });
    p.session.findUnique.mockResolvedValue({
      id: 's-1', idUtilisateur: 'u-1', expireLe: new Date(Date.now() + 60_000), ouverteLe: new Date(ouverteLe),
      utilisateur: { id: 'u-1', role: 'ADMIN_STRUCTURE', estActif: true, twoFaActive },
    });
  }

  it('ouverte apres l’activation, sans application : conduite a la mise en place', async () => {
    interrupteur(true);
    session('2026-12-28T11:00:00Z');
    await expect(verifySessionFromToken('x')).rejects.toBeInstanceOf(CodeApplicationRequisError);
  });

  it('ouverte avant l’activation : continue jusqu’a sa fin normale', async () => {
    interrupteur(true);
    session('2026-12-28T09:00:00Z');
    await expect(verifySessionFromToken('x')).resolves.toEqual({ userId: 'u-1', role: 'ADMIN_STRUCTURE', sessionId: 's-1' });
  });

  it('application deja en place : passe, sans lire le reglage', async () => {
    interrupteur(true);
    session('2026-12-28T11:00:00Z', true);
    await expect(verifySessionFromToken('x')).resolves.toEqual({ userId: 'u-1', role: 'ADMIN_STRUCTURE', sessionId: 's-1' });
    expect(p.parametresSysteme.findUnique).not.toHaveBeenCalled();
  });

  it('interrupteur desactive : passe', async () => {
    interrupteur(false);
    session('2026-12-28T11:00:00Z');
    await expect(verifySessionFromToken('x')).resolves.toEqual({ userId: 'u-1', role: 'ADMIN_STRUCTURE', sessionId: 's-1' });
  });
});

describe('l’etat montre au super admin', () => {
  it('le reglage et le nombre d’admins de structure actifs qui ont l’application', async () => {
    interrupteur(true);
    p.utilisateur.count.mockResolvedValueOnce(12).mockResolvedValueOnce(5);
    await expect(etatSecuriteConnexion()).resolves.toEqual({
      codeApplicationStructures: true, depuis: DEPUIS, structures: { total: 12, configures: 5 },
    });
    expect(p.utilisateur.count).toHaveBeenNthCalledWith(1, { where: { role: 'ADMIN_STRUCTURE', estActif: true, supprimeLe: null } });
    expect(p.utilisateur.count).toHaveBeenNthCalledWith(2, { where: { role: 'ADMIN_STRUCTURE', estActif: true, supprimeLe: null, twoFaActive: true } });
  });
});

describe('changer l’interrupteur', () => {
  const dto = { codeApplicationStructures: true, motDePasse: 'mot-de-passe', code: '123456' };

  function auteur(role = 'SUPER_ADMIN') {
    p.utilisateur.findUnique.mockResolvedValue({
      id: 'sa-1', role, email: 'sa@exemple.gn', prenom: 'A', nom: 'B', langue: 'fr',
      motDePasseHash: 'h', twoFaActive: true, twoFaSecret: 'chiffre',
    });
    p.utilisateur.count.mockResolvedValue(0);
  }

  it('un autre admin : refuse, rien ne change', async () => {
    auteur('ADMIN_NATIONAL');
    await expect(modifierSecuriteConnexion('sa-1', dto)).rejects.toBeInstanceOf(ForbiddenError);
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('mauvais mot de passe : refuse, le code n’est meme pas lu', async () => {
    auteur();
    verifyPassword.mockResolvedValue(false);
    await expect(modifierSecuriteConnexion('sa-1', dto)).rejects.toBeInstanceOf(ValidationError);
    expect(verifierSecondFacteur).not.toHaveBeenCalled();
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('mauvais code : refuse', async () => {
    auteur();
    verifyPassword.mockResolvedValue(true);
    verifierSecondFacteur.mockResolvedValue(false);
    await expect(modifierSecuriteConnexion('sa-1', dto)).rejects.toBeInstanceOf(ValidationError);
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('activer : la date du jour, sur sa propre ligne, et le cache vide', async () => {
    auteur();
    verifyPassword.mockResolvedValue(true);
    verifierSecondFacteur.mockResolvedValue(true);
    const avant = Date.now();
    await modifierSecuriteConnexion('sa-1', dto);
    const appel = p.parametresSysteme.upsert.mock.calls[0][0];
    expect(appel.where).toEqual({ id: ID_SECURITE_CONNEXION });
    expect(appel.update.valeurs.codeApplicationStructures).toBe(true);
    expect(new Date(appel.update.valeurs.depuis).getTime()).toBeGreaterThanOrEqual(avant);
    expect(appel.update.idModifiePar).toBe('sa-1');
    expect(cacheDel).toHaveBeenCalled();
  });

  it('reactiver alors qu’il l’est deja : la date reste', async () => {
    auteur();
    interrupteur(true);
    verifyPassword.mockResolvedValue(true);
    verifierSecondFacteur.mockResolvedValue(true);
    await modifierSecuriteConnexion('sa-1', dto);
    expect(p.parametresSysteme.upsert.mock.calls[0][0].update.valeurs).toEqual({ codeApplicationStructures: true, depuis: DEPUIS });
  });

  it('desactiver : plus de date', async () => {
    auteur();
    interrupteur(true);
    verifyPassword.mockResolvedValue(true);
    verifierSecondFacteur.mockResolvedValue(true);
    await modifierSecuriteConnexion('sa-1', { ...dto, codeApplicationStructures: false });
    expect(p.parametresSysteme.upsert.mock.calls[0][0].update.valeurs).toEqual({ codeApplicationStructures: false, depuis: null });
  });
});

describe('le corps de la requete', () => {
  it('le code de l’application seulement, pas un code de secours (il resterait au journal)', () => {
    const base = { codeApplicationStructures: true, motDePasse: 'x' };
    expect(modifierSecuriteConnexionSchema.safeParse({ ...base, code: '123456' }).success).toBe(true);
    expect(modifierSecuriteConnexionSchema.safeParse({ ...base, code: 'K7QM-3XPA' }).success).toBe(false);
    expect(modifierSecuriteConnexionSchema.safeParse({ ...base, code: '123456', autre: 1 }).success).toBe(false);
  });
});
