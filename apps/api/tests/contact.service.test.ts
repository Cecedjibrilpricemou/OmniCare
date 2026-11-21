// Le formulaire de contact de la page d'accueil, et la boite du super admin.
//
// Ce que ce fichier tient :
//   - un robot qui remplit le champ piege n'ecrit rien, et n'en sait rien ;
//   - la notification aux super admins ne reprend rien du texte du visiteur ;
//   - ouvrir un message le marque lu, une fois ;
//   - les filtres : non lus, tous (hors archives), archives ;
//   - le validateur borne chaque champ.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    messageContact: { create: jest.fn(), findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    utilisateur: { findMany: jest.fn() },
  },
}));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { lire, lister, modifier, recevoir } from '../src/services/contact.service';
import { envoyerMessageContactSchema } from '../src/validators/api.schemas';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { messageContact: Record<string, M>; utilisateur: { findMany: M } };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const db = prisma.messageContact;

const T0 = new Date('2026-11-22T10:00:00Z');
const message = (o: Record<string, unknown> = {}) => ({
  id: 'mc-1', nom: 'Mamadou Diallo', email: 'm.diallo@exemple.gn', sujet: 'Intégration de clinique',
  message: 'Bonjour, nous voulons rejoindre la plateforme.', luLe: null, archiveLe: null, creeLe: T0, ...o,
});
const DTO = { nom: ' Mamadou Diallo ', email: ' M.Diallo@Exemple.gn ', sujet: '  ', message: ' Bonjour, nous voulons rejoindre la plateforme. ' };

beforeEach(() => {
  jest.clearAllMocks();
  db['create']!.mockResolvedValue(message());
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'sa-1' }, { id: 'sa-2' }]);
});

describe('recevoir', () => {
  it('enregistre le message nettoye, sujet vide ramene a rien', async () => {
    await recevoir(DTO);
    expect(db['create']).toHaveBeenCalledWith({ data: {
      nom: 'Mamadou Diallo', email: 'm.diallo@exemple.gn', sujet: null, message: 'Bonjour, nous voulons rejoindre la plateforme.',
    } });
  });

  it('previent chaque super admin actif, sans rien reprendre du texte du visiteur', async () => {
    await recevoir({ ...DTO, sujet: 'Cliquez ici http://arnaque.example' });
    expect(prisma.utilisateur.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { role: 'SUPER_ADMIN', estActif: true } }));
    expect(notifierSansBloquer).toHaveBeenCalledTimes(2);
    const notif = JSON.stringify(notifierSansBloquer.mock.calls);
    expect(notif).not.toContain('arnaque');
    expect(notif).not.toContain('rejoindre');
    expect(notif).not.toContain('Diallo');
    expect(notifierSansBloquer.mock.calls[0][0]).toEqual(expect.objectContaining({ idUtilisateur: 'sa-1', lienAction: '/admin/messages' }));
  });

  it("un robot qui remplit le champ piege n'ecrit rien et ne previent personne", async () => {
    await expect(recevoir({ ...DTO, site: 'http://spam.example' })).resolves.toBeUndefined();
    expect(db['create']).not.toHaveBeenCalled();
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });
});

describe('la boite du super admin', () => {
  it.each([
    ['NON_LUS', { luLe: null, archiveLe: null }],
    ['TOUS', { archiveLe: null }],
    ['ARCHIVES', { archiveLe: { not: null } }],
  ] as const)('le filtre %s', async (filtre, where) => {
    db['findMany']!.mockResolvedValue([message()]);
    db['count']!.mockResolvedValueOnce(1).mockResolvedValueOnce(4);
    const page = await lister(filtre);
    expect(db['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where, orderBy: { creeLe: 'desc' } }));
    expect(page.nonLus).toBe(4);
    expect(page.messages[0]!.creeLe).toBe(T0.toISOString());
  });

  it('ouvrir un message non lu le marque lu', async () => {
    db['findUnique']!.mockResolvedValue(message());
    db['update']!.mockResolvedValue(message({ luLe: T0 }));
    const vue = await lire('mc-1');
    expect(db['update']).toHaveBeenCalledWith({ where: { id: 'mc-1' }, data: { luLe: expect.any(Date) } });
    expect(vue.luLe).toBe(T0.toISOString());
  });

  it("rouvrir un message deja lu ne touche pas a sa date de lecture", async () => {
    db['findUnique']!.mockResolvedValue(message({ luLe: T0 }));
    await lire('mc-1');
    expect(db['update']).not.toHaveBeenCalled();
  });

  it('un message inconnu : 404', async () => {
    db['findUnique']!.mockResolvedValue(null);
    await expect(lire('x')).rejects.toMatchObject({ statusCode: 404 });
    await expect(modifier('x', { lu: false })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('remettre en non lu, archiver, desarchiver', async () => {
    db['findUnique']!.mockResolvedValue(message({ luLe: T0 }));
    db['update']!.mockResolvedValue(message());
    await modifier('mc-1', { lu: false });
    expect(db['update']).toHaveBeenLastCalledWith({ where: { id: 'mc-1' }, data: { luLe: null } });
    await modifier('mc-1', { archive: true });
    expect(db['update']).toHaveBeenLastCalledWith({ where: { id: 'mc-1' }, data: { archiveLe: expect.any(Date) } });
    db['findUnique']!.mockResolvedValue(message({ archiveLe: T0 }));
    await modifier('mc-1', { archive: false });
    expect(db['update']).toHaveBeenLastCalledWith({ where: { id: 'mc-1' }, data: { archiveLe: null } });
  });
});

describe('le validateur du formulaire public', () => {
  const ok = { nom: 'Awa', email: 'awa@exemple.gn', message: 'Un message assez long.' };

  it('accepte un message normal', () => {
    expect(envoyerMessageContactSchema.safeParse(ok).success).toBe(true);
  });

  it.each([
    ['un e-mail invalide', { ...ok, email: 'pas-un-email' }],
    ['un message trop court', { ...ok, message: 'Salut' }],
    ['un message trop long', { ...ok, message: 'x'.repeat(5001) }],
    ['un nom trop long', { ...ok, nom: 'x'.repeat(121) }],
    ['un champ inconnu', { ...ok, role: 'SUPER_ADMIN' }],
  ])('refuse %s', (_t, corps) => {
    expect(envoyerMessageContactSchema.safeParse(corps).success).toBe(false);
  });
});
