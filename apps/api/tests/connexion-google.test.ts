// La connexion Google des patients (2026-12-30).
//
// Ce qui compte ici : Google n'ouvre qu'un compte patient deja lie, ne lie
// jamais tout seul un compte trouve par son e-mail (l'e-mail des patients
// n'a jamais ete verifie), et ne laisse rien passer sans le cookie
// temporaire qui prouve que la demande est partie de ce navigateur.
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);

jest.mock('../src/config/env', () => ({
  env: {
    GOOGLE_CLIENT_ID: 'client-omnicare.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'secret-de-test',
    GOOGLE_REDIRECT_URI: 'https://omnicare.test/api/v1/auth/google/retour',
  },
}));

jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
    patientProfile: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

jest.mock('../src/services/auth.service', () => ({ createSessionTokens: jest.fn() }));
jest.mock('../src/services/privacy.service', () => ({ initialiserConsentementsParDefaut: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/utils/password.utils', () => ({ hashPassword: jest.fn().mockResolvedValue('$inutilisable') }));

import {
  detacherGoogle,
  echangerCode,
  ErreurGoogle,
  lireEtat,
  lireInscription,
  preparerRedirection,
  terminerInscription,
  traiterRetour,
  type IdentiteGoogle,
} from '../src/services/connexion-google.service';
import { encryptField } from '../src/utils/encryption.utils';

const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: jest.Mock; findFirst: jest.Mock; update: jest.Mock; updateMany: jest.Mock; create: jest.Mock };
    patientProfile: { create: jest.Mock };
    $transaction: jest.Mock;
  };
};
const { createSessionTokens } = jest.requireMock('../src/services/auth.service') as { createSessionTokens: jest.Mock };
const { env } = jest.requireMock('../src/config/env') as { env: Record<string, string | undefined> };

const JETONS = { accessToken: 'acces', refreshToken: 'rafraichissement' };
const AWA: IdentiteGoogle = { sub: 'google-123', email: 'awa@gmail.com', prenom: 'Awa', nom: 'Camara' };

function idToken(charge: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'RS256' })}.${b64(charge)}.signature`;
}

function reponseGoogle(charge: Record<string, unknown>, ok = true) {
  return { ok, status: ok ? 200 : 400, json: async () => ({ id_token: idToken(charge) }) };
}

const chargeValide = () => ({
  iss: 'https://accounts.google.com',
  aud: 'client-omnicare.apps.googleusercontent.com',
  exp: Math.floor(Date.now() / 1000) + 300,
  sub: 'google-123',
  email: 'Awa@Gmail.com',
  email_verified: true,
  given_name: 'Awa',
  family_name: 'Camara',
});

beforeEach(() => {
  jest.clearAllMocks();
  env['GOOGLE_CLIENT_ID'] = 'client-omnicare.apps.googleusercontent.com';
  createSessionTokens.mockResolvedValue(JETONS);
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue(null);
  prisma.utilisateur.findFirst.mockResolvedValue(null);
});

describe('le depart vers Google', () => {
  it('donne l adresse de Google et un cookie chiffre qui garde le meme etat', () => {
    const { url, cookie } = preparerRedirection('connexion');
    const adresse = new URL(url);
    expect(adresse.origin).toBe('https://accounts.google.com');
    expect(adresse.searchParams.get('client_id')).toBe('client-omnicare.apps.googleusercontent.com');
    expect(adresse.searchParams.get('redirect_uri')).toBe('https://omnicare.test/api/v1/auth/google/retour');
    expect(adresse.searchParams.get('scope')).toBe('openid email profile');
    expect(adresse.searchParams.get('prompt')).toBe('select_account');
    const state = adresse.searchParams.get('state')!;
    expect(state).toMatch(/^[a-f0-9]{32,}$/);
    // Le cookie ne dit rien en clair.
    expect(cookie).not.toContain(state);
    expect(lireEtat(cookie, state)).toMatchObject({ intention: 'connexion' });
  });

  it('garde le patient a lier et le jeton de l appareil, que le retour de Google ne porte pas', () => {
    const { url, cookie } = preparerRedirection('liaison', { userId: 'u1', appareil: 'f'.repeat(64) });
    const state = new URL(url).searchParams.get('state')!;
    expect(cookie).not.toContain('f'.repeat(64));
    expect(lireEtat(cookie, state)).toEqual({ intention: 'liaison', userId: 'u1', appareil: 'f'.repeat(64) });
  });

  it('refuse un etat qui ne correspond pas au cookie, ou sans cookie', () => {
    const { cookie } = preparerRedirection('connexion');
    expect(() => lireEtat(cookie, 'a'.repeat(32))).toThrow(ErreurGoogle);
    expect(() => lireEtat(undefined, 'a'.repeat(32))).toThrow(ErreurGoogle);
    expect(() => lireEtat('pas-un-cookie', 'a'.repeat(32))).toThrow(ErreurGoogle);
  });

  it('refuse un cookie trop vieux (10 minutes)', () => {
    const { url, cookie } = preparerRedirection('connexion');
    const state = new URL(url).searchParams.get('state')!;
    jest.useFakeTimers({ now: Date.now() + 11 * 60 * 1000 });
    try {
      expect(() => lireEtat(cookie, state)).toThrow(ErreurGoogle);
    } finally {
      jest.useRealTimers();
    }
  });

  it('dit indisponible quand Google n est pas configure', () => {
    env['GOOGLE_CLIENT_ID'] = undefined;
    expect(() => preparerRedirection('connexion')).toThrow(expect.objectContaining({ code: 'indisponible' }));
  });
});

describe('l echange du code avec Google', () => {
  const fetchOrigine = global.fetch;
  afterEach(() => { global.fetch = fetchOrigine; });

  it('lit l identite, e-mail en minuscules', async () => {
    global.fetch = jest.fn().mockResolvedValue(reponseGoogle(chargeValide())) as unknown as typeof fetch;
    await expect(echangerCode('code-google')).resolves.toEqual(AWA);
    const [adresse, options] = (global.fetch as jest.Mock).mock.calls[0];
    expect(adresse).toBe('https://oauth2.googleapis.com/token');
    expect(String(options.body)).toContain('grant_type=authorization_code');
  });

  it.each([
    ['un autre destinataire', { aud: 'autre-client' }],
    ['un autre emetteur', { iss: 'https://pirate.example' }],
    ['un jeton expire', { exp: Math.floor(Date.now() / 1000) - 10 }],
    ['un e-mail non verifie', { email_verified: false }],
  ])('refuse %s', async (_cas, changement) => {
    global.fetch = jest.fn().mockResolvedValue(reponseGoogle({ ...chargeValide(), ...changement })) as unknown as typeof fetch;
    await expect(echangerCode('code-google')).rejects.toBeInstanceOf(ErreurGoogle);
  });

  it('refuse quand Google rejette le code', async () => {
    global.fetch = jest.fn().mockResolvedValue(reponseGoogle(chargeValide(), false)) as unknown as typeof fetch;
    await expect(echangerCode('code-google')).rejects.toMatchObject({ code: 'echec' });
  });

  it('prend le nom complet quand Google ne donne pas prenom et nom', async () => {
    const { given_name: _p, family_name: _n, ...sansNoms } = chargeValide();
    global.fetch = jest.fn().mockResolvedValue(reponseGoogle({ ...sansNoms, name: 'Awa Camara' })) as unknown as typeof fetch;
    await expect(echangerCode('code-google')).resolves.toMatchObject({ prenom: 'Awa', nom: 'Camara' });
  });
});

describe('le retour de Google, pour se connecter', () => {
  const patientLie = { id: 'u1', role: 'PATIENT', estActif: true, supprimeLe: null, bloqueJusquA: null, idStructure: null };

  it('ouvre la session d un patient deja lie', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(patientLie);
    const r = await traiterRetour({ intention: 'connexion' }, AWA, { ipAdresse: '1.2.3.4' });
    expect(prisma.utilisateur.findUnique).toHaveBeenCalledWith({ where: { googleSub: 'google-123' } });
    expect(r).toEqual({ type: 'connecte', jetons: JETONS });
    expect(createSessionTokens).toHaveBeenCalledWith(patientLie, { ipAdresse: '1.2.3.4' });
  });

  it.each([
    ['desactive', { estActif: false }],
    ['supprime', { supprimeLe: new Date() }],
    ['bloque', { bloqueJusquA: new Date(Date.now() + 60_000) }],
    ['qui n est pas patient', { role: 'MEDECIN' }],
  ])('refuse un compte %s', async (_cas, changement) => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...patientLie, ...changement });
    const r = await traiterRetour({ intention: 'connexion' }, AWA, {});
    expect(r).toEqual({ type: 'erreur', code: 'compte_indisponible' });
    expect(createSessionTokens).not.toHaveBeenCalled();
  });

  it('ne lie jamais tout seul un compte trouve par son e-mail', async () => {
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'u2' });
    const r = await traiterRetour({ intention: 'connexion' }, AWA, {});
    expect(r).toEqual({ type: 'erreur', code: 'compte_existe' });
    expect(prisma.utilisateur.findFirst).toHaveBeenCalledWith({
      where: { email: { equals: 'awa@gmail.com', mode: 'insensitive' } },
      select: { id: true },
    });
    expect(prisma.utilisateur.update).not.toHaveBeenCalled();
    expect(createSessionTokens).not.toHaveBeenCalled();
  });

  it('un compte Google inconnu part vers l inscription, avec un cookie chiffre', async () => {
    const r = await traiterRetour({ intention: 'connexion' }, AWA, {});
    expect(r.type).toBe('inscription');
    if (r.type !== 'inscription') return;
    expect(r.cookie).not.toContain('awa@gmail.com');
    expect(lireInscription(r.cookie)).toEqual(AWA);
  });
});

describe('le retour de Google, pour lier son compte', () => {
  it('lie le compte Google au patient connecte', async () => {
    prisma.utilisateur.findUnique.mockImplementation(({ where }: { where: { id?: string; googleSub?: string } }) =>
      Promise.resolve(where.id === 'u1' ? { id: 'u1', role: 'PATIENT', estActif: true } : null));
    const r = await traiterRetour({ intention: 'liaison', userId: 'u1' }, AWA, {});
    expect(r).toEqual({ type: 'lie' });
    expect(prisma.utilisateur.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { googleSub: 'google-123' } });
  });

  it('refuse un compte Google deja lie a un autre compte', async () => {
    prisma.utilisateur.findUnique.mockImplementation(({ where }: { where: { id?: string; googleSub?: string } }) =>
      Promise.resolve(where.id === 'u1' ? { id: 'u1', role: 'PATIENT', estActif: true } : { id: 'u9' }));
    const r = await traiterRetour({ intention: 'liaison', userId: 'u1' }, AWA, {});
    expect(r).toEqual({ type: 'erreur', code: 'deja_lie' });
    expect(prisma.utilisateur.update).not.toHaveBeenCalled();
  });

  it('ne lie rien a un compte qui n est pas patient', async () => {
    prisma.utilisateur.findUnique.mockImplementation(({ where }: { where: { id?: string } }) =>
      Promise.resolve(where.id === 'u1' ? { id: 'u1', role: 'MEDECIN', estActif: true } : null));
    const r = await traiterRetour({ intention: 'liaison', userId: 'u1' }, AWA, {});
    expect(r).toEqual({ type: 'erreur', code: 'compte_indisponible' });
    expect(prisma.utilisateur.update).not.toHaveBeenCalled();
  });
});

describe('la fin de l inscription', () => {
  const saisie = { telephone: '620000001', prenom: 'Awa', nom: 'Camara', dateNaissance: '1995-04-12', sexe: 'F' as const, prefecture: 'Conakry' };
  const cookie = () => encryptField(JSON.stringify({ ...AWA, exp: Date.now() + 60_000 }));

  it('cree le patient lie a Google, sans mot de passe choisi, et ouvre la session', async () => {
    prisma.utilisateur.create.mockResolvedValue({ id: 'u3', role: 'PATIENT', idStructure: null });
    prisma.patientProfile.create.mockResolvedValue({ id: 'p3' });
    await expect(terminerInscription(cookie(), saisie, {})).resolves.toEqual(JETONS);
    expect(prisma.utilisateur.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        telephone: '620000001',
        email: 'awa@gmail.com',
        googleSub: 'google-123',
        motDePasseChoisi: false,
        motDePasseHash: '$inutilisable',
        role: 'PATIENT',
        prenom: 'Awa',
        nom: 'Camara',
      }),
    });
    expect(prisma.patientProfile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ idUtilisateur: 'u3', sexe: 'F', prefecture: 'Conakry' }),
    });
  });

  it('refuse un telephone deja utilise', async () => {
    prisma.utilisateur.findUnique.mockImplementation(({ where }: { where: { telephone?: string } }) =>
      Promise.resolve(where.telephone ? { id: 'autre' } : null));
    await expect(terminerInscription(cookie(), saisie, {})).rejects.toMatchObject({ statusCode: 409 });
    expect(prisma.utilisateur.create).not.toHaveBeenCalled();
  });

  it('refuse si le compte Google ou l e-mail a ete pris entre-temps', async () => {
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'u2' });
    await expect(terminerInscription(cookie(), saisie, {})).rejects.toMatchObject({ statusCode: 409 });
    expect(prisma.utilisateur.create).not.toHaveBeenCalled();
  });

  it('refuse sans cookie, ou avec un cookie expire', async () => {
    await expect(terminerInscription(undefined, saisie, {})).rejects.toMatchObject({ statusCode: 400 });
    const vieux = encryptField(JSON.stringify({ ...AWA, exp: Date.now() - 1 }));
    await expect(terminerInscription(vieux, saisie, {})).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('detacher Google', () => {
  it('detache quand le patient a un mot de passe a lui', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u1', googleSub: 'google-123', motDePasseChoisi: true });
    await detacherGoogle('u1');
    expect(prisma.utilisateur.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { googleSub: null } });
  });

  it('refuse tant qu il n a pas choisi de mot de passe : il ne pourrait plus entrer', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u1', googleSub: 'google-123', motDePasseChoisi: false });
    await expect(detacherGoogle('u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prisma.utilisateur.update).not.toHaveBeenCalled();
  });
});
