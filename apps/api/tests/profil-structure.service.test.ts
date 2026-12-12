// Le profil de la structure (2026-12-05).
//
// Ce que ce fichier tient :
//   - le responsable seul voit et change la fiche (admin, titulaire, assureur) ;
//   - un champ absent n'est pas touche, un champ vide l'efface ;
//   - le nom, le type, la prefecture et les numeros officiels ne passent pas.
import { modifierProfilStructure, profilStructure } from '../src/services/profil-structure.service';
import { modifierProfilStructureSchema } from '../src/validators/api.schemas';
import { JwtPayload } from '../src/types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/middlewares/upload.middleware', () => ({
  LOGOS_STRUCTURES_DIR: '/tmp/inutile',
  LOGOS_STRUCTURES_PUBLIC_PATH: '/uploads/structures',
}));
jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn() },
    structureSante: { findUnique: jest.fn(), update: jest.fn() },
  },
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: { findUnique: M }; structureSante: { findUnique: M; update: M } };
};

const user = { userId: 'u-1', role: 'ADMIN_STRUCTURE', sessionId: 's' } as JwtPayload;

const LIGNE = {
  nom: 'Clinique du Fleuve', type: 'CLINIQUE', prefecture: 'Conakry', commune: 'Kaloum', quartier: 'Almamya',
  adresse: 'Rue KA-020', telephone: '+224620000001', telephone2: null, telephoneUrgence: null, email: 'contact@fleuve.gn',
  photoUrl: '/uploads/structures/f.png', rccm: 'GN.TCC.2026.A.00001', numeroAgrementCreation: null, numeroAgrementExploitation: null,
};

function compte(role: string, officine: string | null = null) {
  return {
    role,
    idStructure: officine ? null : 'st-1',
    ascProfile: null,
    medecinProfile: null,
    pharmacienProfile: officine
      ? { idStructure: 'st-1', roleOfficine: officine, roleOfficineTemporaire: null, roleOfficineExpireLe: null }
      : null,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue(compte('ADMIN_STRUCTURE'));
  prisma.structureSante.findUnique.mockResolvedValue(LIGNE);
  prisma.structureSante.update.mockResolvedValue(LIGNE);
});

describe('lire le profil de sa structure', () => {
  it('le responsable voit sa fiche, le logo sous logoUrl', async () => {
    const p = await profilStructure(user);
    expect(p).toMatchObject({ nom: 'Clinique du Fleuve', email: 'contact@fleuve.gn', logoUrl: '/uploads/structures/f.png' });
    expect(p).not.toHaveProperty('photoUrl');
    expect(prisma.structureSante.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'st-1' } }));
  });

  it('sans logo : une chaine vide (le monogramme)', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ ...LIGNE, photoUrl: null });
    expect((await profilStructure(user)).logoUrl).toBe('');
  });

  it('le titulaire de l officine y entre ; l adjoint et le medecin non', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(compte('PHARMACIEN', 'TITULAIRE'));
    await expect(profilStructure(user)).resolves.toBeDefined();

    prisma.utilisateur.findUnique.mockResolvedValue(compte('PHARMACIEN', 'ADJOINT'));
    await expect(profilStructure(user)).rejects.toBeInstanceOf(ForbiddenError);

    prisma.utilisateur.findUnique.mockResolvedValue(compte('MEDECIN'));
    await expect(profilStructure(user)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('un compte sans structure : introuvable', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...compte('ADMIN_STRUCTURE'), idStructure: null });
    await expect(profilStructure(user)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('changer le profil de sa structure', () => {
  it('un champ absent n est pas touche ; nul l efface', async () => {
    await modifierProfilStructure(user, { telephone2: '+224620000002', email: null });
    expect(prisma.structureSante.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'st-1' },
      data: { telephone2: '+224620000002', email: null },
    }));
  });

  // 2026-12-12 : le numero d'urgence, pour les structures de soins seulement.
  it('une clinique pose son numero d urgence', async () => {
    await modifierProfilStructure(user, { telephoneUrgence: '+224620000009' });
    expect(prisma.structureSante.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'st-1' },
      data: { telephoneUrgence: '+224620000009' },
    }));
  });

  it('une pharmacie, un laboratoire ou une assurance n ont pas de numero d urgence', async () => {
    for (const type of ['PHARMACIE', 'LABORATOIRE', 'ASSURANCE']) {
      prisma.structureSante.findUnique.mockResolvedValue({ ...LIGNE, type });
      await expect(modifierProfilStructure(user, { telephoneUrgence: '+224620000009' })).rejects.toBeInstanceOf(ValidationError);
    }
    expect(prisma.structureSante.update).not.toHaveBeenCalled();
  });

  it('effacer le numero d urgence reste toujours possible', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ ...LIGNE, type: 'PHARMACIE' });
    await modifierProfilStructure(user, { telephoneUrgence: null });
    expect(prisma.structureSante.update).toHaveBeenCalledWith(expect.objectContaining({ data: { telephoneUrgence: null } }));
  });

  it('un caissier de l officine est refuse, et rien n est ecrit', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(compte('PHARMACIEN', 'CAISSIER'));
    await expect(modifierProfilStructure(user, { telephone: '+224620000003' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.structureSante.update).not.toHaveBeenCalled();
  });
});

describe('ce que le formulaire accepte', () => {
  it('un champ vide devient nul ; l e-mail est mis en minuscules', () => {
    const r = modifierProfilStructureSchema.parse({ telephone2: '  ', email: ' Contact@Fleuve.GN ' });
    expect(r).toEqual({ telephone2: null, email: 'contact@fleuve.gn' });
  });

  it('ni le nom, ni le type, ni les numeros officiels', () => {
    for (const champ of ['nom', 'type', 'prefecture', 'rccm', 'numeroAgrementExploitation', 'photoUrl']) {
      expect(modifierProfilStructureSchema.safeParse({ [champ]: 'x' }).success).toBe(false);
    }
  });

  it('un e-mail ou un numero mal forme est refuse', () => {
    expect(modifierProfilStructureSchema.safeParse({ email: 'pas-un-courriel' }).success).toBe(false);
    expect(modifierProfilStructureSchema.safeParse({ telephone: '12' }).success).toBe(false);
    expect(modifierProfilStructureSchema.safeParse({ telephoneUrgence: '12' }).success).toBe(false);
  });
});
