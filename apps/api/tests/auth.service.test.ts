import { login, verifyLoginOtp, logout, register } from '../src/services/auth.service';
import { AppError, ConflictError, UnauthorizedError, ValidationError } from '../src/utils/app-error';
import { HorsEspaceError } from '../src/utils/espace';
import { createHmac } from 'crypto';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    patientProfile: { create: jest.fn() },
    session: { create: jest.fn(), deleteMany: jest.fn(), delete: jest.fn(), findUnique: jest.fn() },
    evenementConnexion: { create: jest.fn() },
    authOtp: {
      findFirst: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

jest.mock('../src/services/email.service', () => ({
  envoyerOtpConnexion: jest.fn().mockResolvedValue(undefined),
  envoyerEmailResetMotDePasse: jest.fn().mockResolvedValue(undefined),
  envoyerAlerteBlocageCompte: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn().mockResolvedValue(undefined) }));

jest.mock('../src/utils/jwt.utils', () => ({
  generateTokenPair: jest.fn(),
  verifyToken: jest.fn(),
}));

// register() initialise les consentements de soins dans la transaction ;
// l'effet est couvert par privacy-consentements-defaut.test.ts.
jest.mock('../src/services/privacy.service', () => ({
  initialiserConsentementsParDefaut: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/utils/password.utils', () => ({
  hashPassword: jest.fn().mockResolvedValue('$hashed'),
  verifyPassword: jest.fn(),
}));

const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
    patientProfile: { create: jest.Mock };
    session: { create: jest.Mock; deleteMany: jest.Mock; delete: jest.Mock; findUnique: jest.Mock };
    evenementConnexion: { create: jest.Mock };
    authOtp: {
      findFirst: jest.Mock;
      create: jest.Mock;
      deleteMany: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
};

const { verifyPassword } = jest.requireMock('../src/utils/password.utils') as {
  verifyPassword: jest.Mock;
  hashPassword: jest.Mock;
};

const { generateTokenPair } = jest.requireMock('../src/utils/jwt.utils') as {
  generateTokenPair: jest.Mock;
};

const TOKEN_PAIR = { accessToken: 'mock-access', refreshToken: 'mock-refresh' };

beforeEach(() => {
  generateTokenPair.mockReturnValue(TOKEN_PAIR);
  // S1b : un echec de mot de passe incremente le compteur du compte.
  prisma.utilisateur.update.mockResolvedValue({ echecsConnexion: 1, niveauBlocage: 0 });
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  // L'essai de code est reserve en base : par defaut, il reste des essais.
  prisma.authOtp.updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => jest.resetAllMocks());

// ── login ─────────────────────────────────────────────────────────────────────
describe('login', () => {
  // V2 : un compte ne se connecte que dans son espace, avant tout code
  // envoye. Hors de son espace, la reponse est celle d'un mot de passe faux :
  // le site public ne confirme pas qu'un mot de passe professionnel est bon.
  it("refuse un compte hors de l'espace comme un mot de passe faux, sans envoyer de code", async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'medecin-1', role: 'MEDECIN', email: 'medecin@exemple.gn', estActif: true, motDePasseHash: '$hashed',
      echecsConnexion: 2, niveauBlocage: 0, bloqueJusquA: null,
    });
    verifyPassword.mockResolvedValue(true);

    const hors = await login({ identifiant: 'medecin@exemple.gn', motDePasse: 'secret' }, { espace: 'front' }).catch((e: unknown) => e);
    verifyPassword.mockResolvedValue(false);
    const faux = await login({ identifiant: 'medecin@exemple.gn', motDePasse: 'faux' }, { espace: 'front' }).catch((e: unknown) => e);

    expect(hors).not.toBeInstanceOf(HorsEspaceError);
    expect(hors).toBeInstanceOf(UnauthorizedError);
    // Meme statut, meme message, memes details : rien ne les distingue.
    const forme = (e: unknown) => {
      const a = e as AppError;
      return { statut: a.statusCode, message: a.message, details: (a as { details?: unknown }).details };
    };
    expect(forme(hors)).toEqual(forme(faux));
    expect(prisma.authOtp.create).not.toHaveBeenCalled();
    expect(prisma.session.create).not.toHaveBeenCalled();
    expect(prisma.evenementConnexion.create).toHaveBeenCalled();
  });

  it("un essai hors de l'espace compte dans le blocage, et n'efface pas les essais rates", async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'medecin-1', role: 'MEDECIN', email: 'medecin@exemple.gn', estActif: true, motDePasseHash: '$hashed',
      echecsConnexion: 2, niveauBlocage: 0, bloqueJusquA: null,
    });
    verifyPassword.mockResolvedValue(true);

    await expect(login({ identifiant: 'medecin@exemple.gn', motDePasse: 'secret' }, { espace: 'front' }))
      .rejects.toBeInstanceOf(UnauthorizedError);
    expect(prisma.utilisateur.update).toHaveBeenCalledTimes(1);
    expect(prisma.utilisateur.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'medecin-1' }, data: { echecsConnexion: { increment: 1 } },
    }));
  });

  it("un mauvais mot de passe reste « identifiants invalides », meme hors de l'espace", async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'admin-1', role: 'SUPER_ADMIN', email: 'admin@exemple.gn', estActif: true, motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(false);

    await expect(login({ identifiant: 'admin@exemple.gn', motDePasse: 'faux' }, { espace: 'front' }))
      .rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('un patient entre au front-office', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'user-1', role: 'PATIENT', email: null, estActif: true, motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(true);
    prisma.session.create.mockResolvedValue({});
    prisma.utilisateur.update.mockResolvedValue({});

    await expect(login({ identifiant: '620000001', motDePasse: 'secret' }, { espace: 'front' })).resolves.toHaveProperty('accessToken');
  });

  it('PATIENT gets tokens directly without OTP', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'user-1',
      role: 'PATIENT',
      email: null,
      estActif: true,
      motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(true);
    prisma.session.create.mockResolvedValue({});
    prisma.utilisateur.update.mockResolvedValue({});

    const result = await login({ identifiant: '620000001', motDePasse: 'secret' });

    expect(result).toHaveProperty('accessToken');
    expect(result).toHaveProperty('refreshToken');
  });

  it('LIVREUR gets tokens with phone and password directly without OTP', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'livreur-1',
      role: 'LIVREUR',
      email: null,
      estActif: true,
      motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(true);
    prisma.session.create.mockResolvedValue({});
    prisma.utilisateur.update.mockResolvedValue({});

    const result = await login({ identifiant: '620000001', motDePasse: 'secret' });

    expect(result).toHaveProperty('accessToken');
    expect(result).toHaveProperty('refreshToken');
    expect(prisma.authOtp.create).not.toHaveBeenCalled();
  });

  it('LIVREUR with a wrong password is still refused', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'livreur-1',
      role: 'LIVREUR',
      email: null,
      estActif: true,
      motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(false);

    await expect(login({ identifiant: '620000001', motDePasse: 'wrong' }))
      .rejects.toBeInstanceOf(UnauthorizedError);
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('non-PATIENT staff gets OTP challenge', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'doc-1',
      role: 'MEDECIN',
      email: 'doc@baobaoheath.gn',
      estActif: true,
      prenom: 'Docteur',
      nom: 'Test',
      motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(true);
    prisma.authOtp.deleteMany.mockResolvedValue({});
    prisma.authOtp.create.mockResolvedValue({ id: 'otp-1' });

    const result = await login({ identifiant: 'doc@baobaoheath.gn', motDePasse: 'secret' });

    expect(result).toHaveProperty('requiresOtp', true);
  });

  it('throws UnauthorizedError for wrong password', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'user-1',
      role: 'PATIENT',
      estActif: true,
      motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(false);

    await expect(
      login({ identifiant: '620000001', motDePasse: 'wrong' })
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('throws UnauthorizedError for inactive account', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'user-1',
      role: 'PATIENT',
      estActif: false,
      motDePasseHash: '$hashed',
    });

    await expect(
      login({ identifiant: '620000001', motDePasse: 'secret' })
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  // S1a : un compte inconnu passe par un calcul de meme cout qu'un vrai mot
  // de passe. Sinon la duree de la reponse dit si le compte existe.
  it('un compte inconnu coute le meme calcul qu un mot de passe faux', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);
    verifyPassword.mockResolvedValue(false);

    await expect(login({ identifiant: 'personne@example.com', motDePasse: 'secret' }))
      .rejects.toBeInstanceOf(UnauthorizedError);
    // Le hachage fictif est calcule une fois pour tout le fichier : seul compte
    // ici que le mot de passe saisi passe bien par la verification.
    expect(verifyPassword.mock.calls.map((c) => c[0])).toContain('secret');
  });

  it('throws UnauthorizedError for unknown user', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);

    await expect(
      login({ identifiant: 'nobody@example.com', motDePasse: 'secret' })
    ).rejects.toBeInstanceOf(UnauthorizedError);
    expect(prisma.evenementConnexion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'ECHEC_AUTHENTIFICATION',
        idUtilisateur: null,
        idStructure: null,
        identifiantHash: createHmac('sha256', process.env['JWT_SECRET']!)
          .update('connection-identifier-v1:')
          .update('nobody@example.com')
          .digest('hex'),
      }),
    });
  });

  it('throws ValidationError when staff tries to login with a phone number', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'asc-1',
      role: 'ASC',
      email: 'asc@baobaoheath.gn',
      estActif: true,
      motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(true);

    await expect(
      login({ identifiant: '620000001', motDePasse: 'secret' })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('MEDECIN still cannot login with a phone number', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'medecin-1',
      role: 'MEDECIN',
      email: 'medecin@baobaoheath.gn',
      estActif: true,
      motDePasseHash: '$hashed',
    });
    verifyPassword.mockResolvedValue(true);

    await expect(login({ identifiant: '620000001', motDePasse: 'secret' }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(prisma.authOtp.create).not.toHaveBeenCalled();
  });
});

// ── S1b : blocage progressif par compte ───────────────────────────────────────
// Apres 5 echecs, le compte refuse tout mot de passe, meme le bon : 15 min,
// puis 1 h, puis 24 h. Le titulaire est prevenu ; un succes remet a zero.
describe('blocage apres des essais rates', () => {
  const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: jest.Mock };
  const { envoyerAlerteBlocageCompte } = jest.requireMock('../src/services/email.service') as { envoyerAlerteBlocageCompte: jest.Mock };
  const AWA = {
    id: 'p-1', role: 'PATIENT', email: 'awa@exemple.gn', prenom: 'Awa', nom: 'Bah', estActif: true,
    motDePasseHash: '$hashed', echecsConnexion: 4, niveauBlocage: 0, bloqueJusquA: null,
  };
  const essayer = () => login({ identifiant: '620000001', motDePasse: 'mauvais-mdp' }).then(() => null, (e: unknown) => e as AppError) as Promise<AppError>;
  const attendreLesAlertes = () => new Promise((r) => setImmediate(r));

  it('un echec sous le seuil reste « identifiants invalides »', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...AWA, echecsConnexion: 2 });
    prisma.utilisateur.update.mockResolvedValue({ echecsConnexion: 3, niveauBlocage: 0 });
    verifyPassword.mockResolvedValue(false);

    expect(await essayer()).toBeInstanceOf(UnauthorizedError);
    expect(prisma.utilisateur.updateMany).not.toHaveBeenCalled();
  });

  it.each([[0, 15], [1, 60], [2, 1440], [7, 1440]])('au 5e echec, niveau %i : bloque %i minutes et prevenu', async (niveau, minutes) => {
    prisma.utilisateur.findUnique.mockResolvedValue(AWA);
    prisma.utilisateur.update.mockResolvedValue({ echecsConnexion: 5, niveauBlocage: niveau });
    prisma.utilisateur.updateMany.mockResolvedValue({ count: 1 });
    verifyPassword.mockResolvedValue(false);

    const e = await essayer();
    expect(e.statusCode).toBe(429);
    expect(e.details).toEqual({ code: 'COMPTE_BLOQUE', minutes });
    const pose = prisma.utilisateur.updateMany.mock.calls[0][0];
    expect(pose.where).toEqual({ id: 'p-1', echecsConnexion: { gte: 5 } });
    expect(pose.data).toMatchObject({ echecsConnexion: 0, niveauBlocage: { increment: 1 } });

    await attendreLesAlertes();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'p-1', type: 'SECURITE_COMPTE' }));
    expect(envoyerAlerteBlocageCompte).toHaveBeenCalledWith(expect.objectContaining({ destinataire: 'awa@exemple.gn' }));
  });

  it('deux echecs simultanes au seuil : un seul blocage, une seule alerte', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(AWA);
    prisma.utilisateur.update.mockResolvedValue({ echecsConnexion: 6, niveauBlocage: 0 });
    prisma.utilisateur.updateMany.mockResolvedValue({ count: 0 });
    verifyPassword.mockResolvedValue(false);

    expect(await essayer()).toBeInstanceOf(UnauthorizedError);
    await attendreLesAlertes();
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('pendant le blocage, meme le bon mot de passe est refuse, sans etre verifie', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...AWA, echecsConnexion: 0, niveauBlocage: 1, bloqueJusquA: new Date(Date.now() + 10 * 60_000) });
    verifyPassword.mockResolvedValue(true);

    const e = (await login({ identifiant: '620000001', motDePasse: 'le-bon' }).then(() => null, (x: unknown) => x)) as AppError;
    expect(e.statusCode).toBe(429);
    expect(e.details).toMatchObject({ code: 'COMPTE_BLOQUE', minutes: 10 });
    expect(verifyPassword).not.toHaveBeenCalledWith('le-bon', '$hashed');
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('un blocage passe ne gene plus, et la connexion reussie remet a zero', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...AWA, echecsConnexion: 3, niveauBlocage: 2, bloqueJusquA: new Date(Date.now() - 60_000) });
    verifyPassword.mockResolvedValue(true);
    prisma.session.create.mockResolvedValue({});

    await expect(login({ identifiant: '620000001', motDePasse: 'le-bon' })).resolves.toHaveProperty('accessToken');
    expect(prisma.utilisateur.update).toHaveBeenCalledWith({
      where: { id: 'p-1' }, data: { echecsConnexion: 0, niveauBlocage: 0, bloqueJusquA: null },
    });
  });
});

// ── verifyLoginOtp ────────────────────────────────────────────────────────────
describe('verifyLoginOtp', () => {
  const baseUser = {
    id: 'doc-1',
    role: 'PHARMACIEN',
    email: 'doc@baobaoheath.gn',
    idStructure: 'pharmacie-1',
    estActif: true,
    prenom: 'D',
    nom: 'Test',
  };

  const validOtp = {
    id: 'otp-1',
    codeHash: '$hashed',
    expireLe: new Date(Date.now() + 10 * 60_000),
    tentatives: 0,
    maxTentatives: 5,
  };

  // S1a : un seul message, que l'adresse soit inconnue, le compte desactive,
  // patient, ou sans code en cours. Rien ne dit si une adresse a un compte.
  it.each([
    ['adresse inconnue', null, null],
    ['compte desactive', { estActif: false }, null],
    ['compte patient', { role: 'PATIENT' }, null],
    ['aucun code en cours', {}, 'aucun'],
  ])('meme reponse quel que soit l echec (%s)', async (_cas, compte, otp) => {
    prisma.utilisateur.findUnique.mockResolvedValue(compte === null ? null : { ...baseUser, ...compte });
    prisma.authOtp.findFirst.mockResolvedValue(otp === 'aucun' ? null : validOtp);

    const erreur = await verifyLoginOtp({ email: 'x@exemple.gn', code: '123456' }).catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(ValidationError);
    expect((erreur as Error).message).toBe('Code incorrect ou expire. Veuillez relancer la connexion');
  });

  it('returns tokens for a valid OTP', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(baseUser);
    prisma.authOtp.findFirst.mockResolvedValue(validOtp);
    verifyPassword.mockResolvedValue(true);
    prisma.authOtp.update.mockResolvedValue({});
    prisma.session.create.mockResolvedValue({});
    prisma.utilisateur.update.mockResolvedValue({});

    const result = await verifyLoginOtp(
      { email: 'doc@baobaoheath.gn', code: '123456' },
      { ipAdresse: '192.0.2.10', userAgent: 'test-agent' },
    );

    expect(result).toHaveProperty('accessToken');
    expect(prisma.session.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ipAdresse: '192.0.2.10', userAgent: 'test-agent' }),
    }));
    expect(prisma.evenementConnexion.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        type: 'CONNEXION_REUSSIE',
        idUtilisateur: 'doc-1',
        idStructure: 'pharmacie-1',
        ipAdresse: '192.0.2.10',
        userAgent: 'test-agent',
      }),
    }));
  });

  it('throws ValidationError for expired OTP', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(baseUser);
    prisma.authOtp.findFirst.mockResolvedValue({
      ...validOtp,
      expireLe: new Date(Date.now() - 1000),
    });
    prisma.authOtp.update.mockResolvedValue({});

    await expect(
      verifyLoginOtp({ email: 'doc@baobaoheath.gn', code: '000000' })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('throws ValidationError for max attempts reached', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(baseUser);
    prisma.authOtp.findFirst.mockResolvedValue({
      ...validOtp,
      tentatives: 5,
      maxTentatives: 5,
    });

    await expect(
      verifyLoginOtp({ email: 'doc@baobaoheath.gn', code: '999999' })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('throws ValidationError for wrong OTP and decrements remaining attempts', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(baseUser);
    prisma.authOtp.findFirst.mockResolvedValue({ ...validOtp, tentatives: 2 });
    verifyPassword.mockResolvedValue(false);
    prisma.authOtp.update.mockResolvedValue({});

    await expect(
      verifyLoginOtp({ email: 'doc@baobaoheath.gn', code: 'wrong1' })
    ).rejects.toBeInstanceOf(ValidationError);

    // L'essai est compte par la base, sous condition, avant la verification.
    expect(prisma.authOtp.updateMany).toHaveBeenCalledWith({
      where: { id: validOtp.id, utiliseLe: null, tentatives: { lt: 5 } },
      data: { tentatives: { increment: 1 } },
    });
    expect(verifyPassword.mock.invocationCallOrder[0]).toBeGreaterThan(prisma.authOtp.updateMany.mock.invocationCallOrder[0]);
  });

  // 2026-12-26 : des essais envoyes en meme temps lisaient tous le meme
  // compteur. Celui que la base refuse ne verifie meme pas le code.
  it('un essai refuse par la base ne verifie pas le code, meme si la lecture disait le contraire', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(baseUser);
    prisma.authOtp.findFirst.mockResolvedValue({ ...validOtp, tentatives: 0 });
    prisma.authOtp.updateMany.mockResolvedValue({ count: 0 });
    verifyPassword.mockResolvedValue(true);

    const erreur = await verifyLoginOtp({ email: 'doc@baobaoheath.gn', code: '123456' }).catch((e: unknown) => e);

    expect(erreur).toBeInstanceOf(ValidationError);
    expect((erreur as Error).message).toBe('Nombre maximum de tentatives atteint. Veuillez relancer la connexion');
    expect(verifyPassword).not.toHaveBeenCalled();
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('un code faux ferme le code quand la base atteint le plafond', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(baseUser);
    prisma.authOtp.findFirst.mockResolvedValue({ ...validOtp, tentatives: 4 });
    verifyPassword.mockResolvedValue(false);

    await expect(verifyLoginOtp({ email: 'doc@baobaoheath.gn', code: 'wrong1' })).rejects.toBeInstanceOf(ValidationError);

    expect(prisma.authOtp.updateMany).toHaveBeenLastCalledWith({
      where: { id: validOtp.id, utiliseLe: null, tentatives: { gte: 5 } },
      data: { utiliseLe: expect.any(Date) },
    });
  });

  it('throws ValidationError when PATIENT attempts OTP verification', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...baseUser, role: 'PATIENT' });

    await expect(
      verifyLoginOtp({ email: 'patient@example.com', code: '123456' })
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ── logout ────────────────────────────────────────────────────────────────────
describe('logout', () => {
  it('deletes the session', async () => {
    prisma.session.deleteMany.mockResolvedValue({ count: 1 });

    await logout('sess-1');

    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { id: 'sess-1' } });
  });
});

// ── register ──────────────────────────────────────────────────────────────────
// 2026-12-06 : la date de naissance, le sexe et la prefecture viennent du
// patient. Avant, le serveur posait 01/01/2000, M et Conakry pour tout le monde.
const INSCRIPTION = {
  telephone: '620000001',
  motDePasse: 'Kola-Bleue-83',
  prenom: 'Test',
  nom: 'User',
  dateNaissance: '1991-04-17',
  sexe: 'F' as const,
  prefecture: 'Kindia',
};

function transactionInscription() {
  const mockTx = {
    utilisateur: {
      create: jest.fn().mockResolvedValue({ id: 'new-user', role: 'PATIENT' }),
      update: jest.fn().mockResolvedValue({}),
    },
    patientProfile: { create: jest.fn().mockResolvedValue({ id: 'new-patient' }) },
    session: { create: jest.fn().mockResolvedValue({}) },
    evenementConnexion: { create: jest.fn().mockResolvedValue({}) },
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mockTx));
  prisma.session.create.mockResolvedValue({});
  prisma.utilisateur.update.mockResolvedValue({});
  return mockTx;
}

describe('register', () => {
  it('throws ConflictError when phone already used', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'existing' });

    await expect(register(INSCRIPTION)).rejects.toBeInstanceOf(ConflictError);
  });

  it('creates user and patient profile via transaction', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);
    transactionInscription();

    const result = await register(INSCRIPTION);

    expect(result).toHaveProperty('accessToken');
  });

  it('garde la date, le sexe et la prefecture donnes par le patient', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);
    const tx = transactionInscription();

    await register(INSCRIPTION);

    const data = tx.patientProfile.create.mock.calls[0][0].data;
    expect(data.dateNaissance.toISOString().slice(0, 10)).toBe('1991-04-17');
    expect(data.sexe).toBe('F');
    expect(data.prefecture).toBe('Kindia');
  });

  it.each(['2999-01-01', '1850-06-01', '2001-02-30'])('refuse une date impossible (%s) sans rien creer', async (d) => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);
    const tx = transactionInscription();

    await expect(register({ ...INSCRIPTION, dateNaissance: d })).rejects.toBeInstanceOf(ValidationError);
    expect(tx.utilisateur.create).not.toHaveBeenCalled();
  });
});
