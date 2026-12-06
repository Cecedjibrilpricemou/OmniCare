// La longueur minimale des mots de passe.
//
// **Le constat (revue du 30/10).** Six caracteres pour tous les comptes, y
// compris ceux qui ouvrent des dossiers medicaux, la caisse d'une officine ou
// l'administration nationale. Et le mot de passe temporaire d'un professionnel
// commencait toujours par le meme prefixe public, suivi de cinq caracteres
// aleatoires : environ 29 bits, devinable.
//
// La regle : 12 caracteres pour tout compte professionnel ou administrateur,
// 8 pour un patient (6 avant la securite S1b du 2026-12-06). Et, pour tous :
// ni mot de passe courant, ni le numero, ni le nom du titulaire.
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn(), update: jest.fn() },
    motDePasseReset: { findUnique: jest.fn(), update: jest.fn() },
    session: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/email.service', () => ({
  envoyerOtpConnexion: jest.fn(), envoyerEmailResetMotDePasse: jest.fn(),
}));
jest.mock('../src/services/privacy.service', () => ({ initialiserConsentementsParDefaut: jest.fn() }));
jest.mock('../src/utils/password.utils', () => ({
  hashPassword: jest.fn().mockResolvedValue('$hache'),
  verifyPassword: jest.fn().mockResolvedValue(true),
}));

import {
  LONGUEUR_MIN_PATIENT,
  LONGUEUR_MIN_PROFESSIONNEL,
  assertMotDePasseConforme,
  estCourant,
  longueurMinimale,
} from '../src/utils/politique-mot-de-passe';
import { changerMotDePasse, reinitialiserMotDePasse } from '../src/services/auth.service';
import { genererMotDePasseTemp } from '../src/services/admin-structure.service';
import { ValidationError } from '../src/utils/app-error';

const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: jest.Mock; update: jest.Mock };
    motDePasseReset: { findUnique: jest.Mock; update: jest.Mock };
    session: { deleteMany: jest.Mock };
    $transaction: jest.Mock;
  };
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
});

const HUIT = 'Kola-B83';
const DOUZE = 'Kola-Bleue-83';

describe('la regle', () => {
  it('12 caracteres pour tout compte professionnel ou administrateur', () => {
    for (const role of ['MEDECIN', 'PHARMACIEN', 'ASC', 'AGENT_ACCUEIL', 'TECHNICIEN_LABO', 'LIVREUR',
      'ADMIN_STRUCTURE', 'ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN', 'ASSUREUR']) {
      expect(longueurMinimale(role)).toBe(LONGUEUR_MIN_PROFESSIONNEL);
    }
    expect(LONGUEUR_MIN_PROFESSIONNEL).toBeGreaterThanOrEqual(12);
  });

  it('8 caracteres pour un patient', () => {
    expect(longueurMinimale('PATIENT')).toBe(LONGUEUR_MIN_PATIENT);
    expect(LONGUEUR_MIN_PATIENT).toBe(8);
    expect(() => assertMotDePasseConforme('Kola-B8', 'PATIENT')).toThrow(/8 caract/);
  });

  it('un role inconnu suit la regle la plus stricte', () => {
    expect(longueurMinimale('ROLE_FUTUR')).toBe(LONGUEUR_MIN_PROFESSIONNEL);
  });

  it('refuse avec un message qui donne la longueur attendue', () => {
    expect(() => assertMotDePasseConforme(HUIT, 'MEDECIN')).toThrow(ValidationError);
    expect(() => assertMotDePasseConforme(HUIT, 'MEDECIN')).toThrow(/12 caract/);
    expect(() => assertMotDePasseConforme(HUIT, 'PATIENT')).not.toThrow();
    expect(() => assertMotDePasseConforme(DOUZE, 'SUPER_ADMIN')).not.toThrow();
  });
});

describe('changerMotDePasse', () => {
  it('refuse 8 caracteres a un medecin', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u', role: 'MEDECIN', doitChangerMotDePasse: true, motDePasseHash: 'h' });
    await expect(changerMotDePasse('u', { nouveauMotDePasse: HUIT })).rejects.toThrow(/12 caract/);
    expect(prisma.utilisateur.update).not.toHaveBeenCalled();
  });

  it('accepte 8 caracteres a un patient', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u', role: 'PATIENT', doitChangerMotDePasse: true, motDePasseHash: 'h' });
    await changerMotDePasse('u', { nouveauMotDePasse: HUIT });
    expect(prisma.utilisateur.update).toHaveBeenCalled();
  });

  // S1a (2026-12-06) : changer son mot de passe met dehors les autres
  // appareils. Celui qui le change parce qu'on le lui a vole ferme la porte au
  // voleur ; la session d'ou vient la demande reste ouverte.
  it('ferme les autres sessions et garde celle de la demande', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u', role: 'PATIENT', doitChangerMotDePasse: true, motDePasseHash: 'h' });
    await changerMotDePasse('u', { nouveauMotDePasse: HUIT }, 'session-ici');
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'u', id: { not: 'session-ici' } } });
  });

  it('un mot de passe refuse ne ferme rien', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u', role: 'MEDECIN', doitChangerMotDePasse: true, motDePasseHash: 'h' });
    await expect(changerMotDePasse('u', { nouveauMotDePasse: HUIT }, 'session-ici')).rejects.toThrow(/12 caract/);
    expect(prisma.session.deleteMany).not.toHaveBeenCalled();
  });
});

describe('reinitialiserMotDePasse', () => {
  it('refuse 8 caracteres au compte d un administrateur', async () => {
    prisma.motDePasseReset.findUnique.mockResolvedValue({
      idUtilisateur: 'u', utiliseLe: null, expireLe: new Date(Date.now() + 60_000),
    });
    prisma.utilisateur.findUnique.mockResolvedValue({ id: 'u', role: 'ADMIN_NATIONAL' });
    await expect(reinitialiserMotDePasse({ token: 'x'.repeat(64), nouveauMotDePasse: HUIT })).rejects.toThrow(/12 caract/);
    expect(prisma.utilisateur.update).not.toHaveBeenCalled();
  });
});

describe('genererMotDePasseTemp (comptes professionnels)', () => {
  const echantillon = Array.from({ length: 500 }, () => genererMotDePasseTemp());

  it('respecte la regle des professionnels', () => {
    for (const mdp of echantillon) expect(() => assertMotDePasseConforme(mdp, 'MEDECIN')).not.toThrow();
  });

  it("n'a plus de prefixe fixe : aucun debut commun a tout l'echantillon", () => {
    const premiers = new Set(echantillon.map((m) => m.slice(0, 3)));
    expect(premiers.size).toBeGreaterThan(100);
  });

  it('au moins 16 caracteres aleatoires, sans caractere ambigu', () => {
    for (const mdp of echantillon) {
      expect(mdp.length).toBeGreaterThanOrEqual(16);
      expect(mdp).not.toMatch(/[O0Il1]/);
    }
  });
});

describe('creation de comptes professionnels avec un mot de passe choisi', () => {
  it.each([
    ['admin-structure.service.ts', 2],
    ['pharmacien.service.ts', 1],
  ])('%s verifie la regle avant de hacher un mot de passe fourni', (fichier, attendu) => {
    const source = readFileSync(join(__dirname, '..', 'src', 'services', fichier), 'utf8');
    const verifications = source.match(/if \(dto\.(?:pharmacien\.)?motDePasse\) assertMotDePasseConforme\(/g) ?? [];
    expect(verifications.length).toBe(attendu);
  });
});

// S1b (2026-12-06) : ce qu'un pirate essaie en premier est refuse, avec un
// message qui dit quoi changer.
describe('les mots de passe courants', () => {
  it.each([
    '12345678', '123456789', 'azertyuiop', 'motdepasse', 'Password1!', 'guinee224', 'Conakry2024',
    'aaaaaaaa', '12121212', '87654321', 'bismillah', 'Mamadou123', '123azerty',
  ])('refuse %s', (mdp) => {
    expect(estCourant(mdp)).toBe(true);
    expect(() => assertMotDePasseConforme(mdp.padEnd(8, '1'), 'PATIENT')).toThrow(/trop courant/);
  });

  it.each(['Kola-Bleue-83', 'mangue verte du soir', 'Tb7!qx9Lw', 'riviere-niger-42'])('accepte %s', (mdp) => {
    expect(estCourant(mdp)).toBe(false);
  });

  it('ignore majuscules et accents', () => {
    expect(estCourant('GUINÉE2024')).toBe(true);
  });
});

describe('le numero et le nom du titulaire', () => {
  const AWA = { telephone: '+224 621 00 00 01', prenom: 'Awa', nom: 'Bah', email: 'awa.camara@exemple.gn' };

  it('refuse le numero, avec ou sans indicatif', () => {
    expect(() => assertMotDePasseConforme('x621000001', 'PATIENT', AWA)).toThrow(/numéro/);
    expect(() => assertMotDePasseConforme('moi-21000001', 'PATIENT', AWA)).toThrow(/numéro/);
  });

  it('refuse un nom de 4 lettres ou plus contenu dans le mot de passe', () => {
    expect(() => assertMotDePasseConforme('Kola-camara-9', 'PATIENT', AWA)).toThrow(/nom/);
  });

  it('un nom court n est refuse que seul, avec des chiffres', () => {
    expect(() => assertMotDePasseConforme('Awa20242025', 'PATIENT', AWA)).toThrow(/nom/);
    expect(() => assertMotDePasseConforme('Kola-Bleue-83', 'PATIENT', AWA)).not.toThrow();
  });
});
