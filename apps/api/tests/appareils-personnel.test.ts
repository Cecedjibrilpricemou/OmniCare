// Les appareils connectes du personnel (lot C des parametres, 2026-12-15).
import {
  appareilsDuPersonnel,
  deconnecterMembre,
  fermerSessionDuPersonnel,
} from '../src/services/appareils-personnel.service';
import { personnelDe } from '../src/services/responsable-structure';
import { ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    session: { findMany: jest.fn(), findFirst: jest.fn(), deleteMany: jest.fn() },
    utilisateur: { findFirst: jest.fn() },
    journalAudit: { create: jest.fn() },
  },
}));
jest.mock('../src/services/apparence.service', () => ({
  membre: jest.fn(),
  structureDuMembre: (m: { idStructure: string | null }) => m.idStructure,
  estResponsable: (m: { role: string }) => m.role === 'ADMIN_STRUCTURE' || m.role === 'TITULAIRE',
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    session: { findMany: M; findFirst: M; deleteMany: M };
    utilisateur: { findFirst: M };
    journalAudit: { create: M };
  };
};
const apparence = jest.requireMock('../src/services/apparence.service') as { membre: M };
const DIRECTEUR = { userId: 'dir-1', role: 'ADMIN_STRUCTURE', sessionId: 's-dir' } as never;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const session = (id: string, u: { id: string; prenom: string }, quand: string) => ({
  id, ipAdresse: '41.223.0.1', userAgent: CHROME, ouverteLe: new Date(quand), creeLe: new Date(quand),
  utilisateur: { ...u, nom: 'Camara', role: 'AGENT_ACCUEIL' },
});

beforeEach(() => {
  jest.clearAllMocks();
  apparence.membre.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
  prisma.session.deleteMany.mockResolvedValue({ count: 1 });
});

describe('le personnel de la structure', () => {
  it('les comptes rattaches, directement ou par leur profil ; ni patient ni plateforme', () => {
    expect(personnelDe('st-1')).toEqual({
      role: { notIn: ['PATIENT', 'SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_REGIONAL'] },
      OR: [{ idStructure: 'st-1' }, { medecinProfile: { idStructure: 'st-1' } }, { pharmacienProfile: { idStructure: 'st-1' } }, { ascProfile: { idStructure: 'st-1' } }],
    });
  });
});

describe('le responsable voit les appareils de son personnel', () => {
  it('groupes par membre, sessions ouvertes de sa structure seulement', async () => {
    prisma.session.findMany.mockResolvedValue([
      session('s-1', { id: 'u-1', prenom: 'Fanta' }, '2026-12-15T09:00:00Z'),
      session('s-dir', { id: 'dir-1', prenom: 'Awa' }, '2026-12-15T08:00:00Z'),
      session('s-2', { id: 'u-1', prenom: 'Fanta' }, '2026-12-14T18:00:00Z'),
    ]);
    const vue = await appareilsDuPersonnel(DIRECTEUR);
    const { where } = prisma.session.findMany.mock.calls[0][0];
    expect(where.utilisateur).toEqual(personnelDe('st-1'));
    expect(where.expireLe.gt).toBeInstanceOf(Date);
    expect(vue.map((m) => [m.utilisateur.id, m.soi, m.sessions.map((s) => s.id)])).toEqual([
      ['u-1', false, ['s-1', 's-2']],
      ['dir-1', true, ['s-dir']],
    ]);
    expect(vue[0]!.sessions[0]).toMatchObject({ navigateur: 'Chrome', systeme: 'Windows', ipAdresse: '41.223.0.1', courante: false });
    expect(vue[1]!.sessions[0]!.courante).toBe(true);
  });

  it('un autre compte de la structure : refuse', async () => {
    apparence.membre.mockResolvedValue({ role: 'AGENT_ACCUEIL', idStructure: 'st-1' });
    await expect(appareilsDuPersonnel({ userId: 'u-1', role: 'AGENT_ACCUEIL' } as never)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deconnecterMembre({ userId: 'u-1', role: 'AGENT_ACCUEIL' } as never, 'u-2')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.session.findMany).not.toHaveBeenCalled();
    expect(prisma.session.deleteMany).not.toHaveBeenCalled();
  });
});

describe('fermer une session', () => {
  it('celle d un membre : fermee, et notee au journal d audit', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', idUtilisateur: 'u-1' });
    await fermerSessionDuPersonnel(DIRECTEUR, 's-1');
    expect(prisma.session.findFirst.mock.calls[0][0].where).toEqual({ id: 's-1', utilisateur: personnelDe('st-1') });
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { id: 's-1', idUtilisateur: 'u-1' } });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: {
      action: 'SESSIONS_PERSONNEL_FERMEES', ressource: 'utilisateurs', idRessource: 'u-1', idUtilisateur: 'dir-1',
      metadonnees: { nombre: 1, idSession: 's-1' },
    } });
  });

  it('une session hors de son personnel : introuvable, rien n est ferme', async () => {
    prisma.session.findFirst.mockResolvedValue(null);
    await expect(fermerSessionDuPersonnel(DIRECTEUR, 's-ailleurs')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it('la sienne : par « Mon compte », pas ici', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-dir', idUtilisateur: 'dir-1' });
    await expect(fermerSessionDuPersonnel(DIRECTEUR, 's-dir')).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.session.deleteMany).not.toHaveBeenCalled();
  });
});

describe('deconnecter un membre partout', () => {
  it('toutes ses sessions, et le nombre au journal', async () => {
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'u-1' });
    prisma.session.deleteMany.mockResolvedValue({ count: 3 });
    expect(await deconnecterMembre(DIRECTEUR, 'u-1')).toBe(3);
    expect(prisma.utilisateur.findFirst.mock.calls[0][0].where).toEqual({ AND: [{ id: 'u-1' }, personnelDe('st-1')] });
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'u-1' } });
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toEqual({ nombre: 3 });
  });

  it('un compte d une autre structure : introuvable', async () => {
    prisma.utilisateur.findFirst.mockResolvedValue(null);
    await expect(deconnecterMembre(DIRECTEUR, 'u-ailleurs')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it('soi-meme : refuse, sans meme chercher', async () => {
    await expect(deconnecterMembre(DIRECTEUR, 'dir-1')).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.utilisateur.findFirst).not.toHaveBeenCalled();
  });
});
