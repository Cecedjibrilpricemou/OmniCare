// P9 : le SMS en repli d'une notification importante restee non lue.
//
// Ce que ce fichier tient :
//   - seules les notifications importantes, non lues, de 30 min a 24 h, d'un
//     compte actif, hors formulaire de contact, sont examinees ;
//   - un seul SMS neutre par personne, quel que soit le nombre en attente ;
//   - pas de second SMS pour ce qu'un SMS deja parti a couvert ;
//   - au plus un SMS toutes les six heures par numero ;
//   - une notification reservee par un autre serveur ne fait pas de SMS.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    notification: { findMany: jest.fn(), updateMany: jest.fn() },
    envoiSortant: { findFirst: jest.fn() },
  },
}));
jest.mock('../src/services/notification.service', () => ({ envoyerSmsSimule: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nomCourt: 'KENEYA' }),
}));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { envoyerReplisSms, TYPES_IMPORTANTS } from '../src/services/repli-sms.service';
import { motInterditDans } from '../src/services/message-sortant.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { notification: { findMany: M; updateMany: M }; envoiSortant: { findFirst: M } };
};
const { envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { envoyerSmsSimule: M };
const { getIdentitePlateforme } = jest.requireMock('../src/services/parametres.service') as { getIdentitePlateforme: M };

const T0 = new Date('2026-11-22T12:00:00Z');
const ilYa = (min: number) => new Date(T0.getTime() - min * 60_000);
const notif = (id: string, idUtilisateur: string, minutes: number, telephone = `62000000${idUtilisateur.slice(-1)}`) => ({
  id, creeLe: ilYa(minutes), idUtilisateur, utilisateur: { telephone },
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.notification.updateMany.mockImplementation(({ where }: { where: { id: { in: string[] } } }) => Promise.resolve({ count: where.id.in.length }));
  prisma.envoiSortant.findFirst.mockResolvedValue(null);
});

describe('ce qui est examine', () => {
  it('les notifications importantes, non lues, de 30 min a 24 h, actives, hors contact', async () => {
    prisma.notification.findMany.mockResolvedValue([]);
    await envoyerReplisSms(T0);
    const { where } = prisma.notification.findMany.mock.calls[0][0];
    expect(where).toEqual({
      type: { in: [...TYPES_IMPORTANTS] },
      luLe: null,
      repliSmsLe: null,
      creeLe: { lte: ilYa(30), gte: ilYa(24 * 60) },
      NOT: { lienAction: '/admin/messages' },
      utilisateur: { estActif: true },
    });
    expect(getIdentitePlateforme).not.toHaveBeenCalled();
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it("ce qui expire en quelques minutes, ou n'est qu'une information, n'est pas important", () => {
    for (const t of ['COMMANDE_A_SERVIR', 'COURSE_OUVERTE', 'COMMANDE_PAYEE', 'COURSE_ATTRIBUEE', 'RESULTAT_CRITIQUE']) {
      expect(TYPES_IMPORTANTS).not.toContain(t);
    }
    for (const t of ['COMMANDE_A_PAYER', 'ACCES_DOSSIER_DEMANDE', 'NOUVEAU_MESSAGE', 'ORIENTATION', 'OFFRE_COURSE']) {
      expect(TYPES_IMPORTANTS).toContain(t);
    }
  });
});

describe('le SMS', () => {
  it('un seul SMS neutre par personne, et toutes ses notifications sont reglees', async () => {
    prisma.notification.findMany.mockResolvedValue([notif('n1', 'u1', 90), notif('n2', 'u1', 45), notif('n3', 'u2', 40)]);
    const r = await envoyerReplisSms(T0);
    expect(r).toEqual({ sms: 2, couvertes: 0 });
    expect(envoyerSmsSimule).toHaveBeenCalledTimes(2);
    const [telephone, message] = envoyerSmsSimule.mock.calls[0];
    expect(telephone).toBe('620000001');
    expect(message).toContain('KENEYA');
    expect(motInterditDans(message)).toBeNull();
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['n1', 'n2'] }, repliSmsLe: null }, data: { repliSmsLe: T0 } });
  });

  it("pas de second SMS pour ce qu'un SMS deja parti a couvert (un rappel, des resultats liberes)", async () => {
    prisma.notification.findMany.mockResolvedValue([notif('n1', 'u1', 60)]);
    prisma.envoiSortant.findFirst.mockResolvedValue({ creeLe: ilYa(59) });
    const r = await envoyerReplisSms(T0);
    expect(r).toEqual({ sms: 0, couvertes: 1 });
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
    expect(prisma.envoiSortant.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { canal: 'SMS', destinataire: '620000001', statut: 'ENVOYE', creeLe: { gte: ilYa(6 * 60) } },
    }));
  });

  it('un SMS il y a moins de six heures : la notification plus recente attend le passage suivant', async () => {
    prisma.notification.findMany.mockResolvedValue([notif('n1', 'u1', 300), notif('n2', 'u1', 60)]);
    prisma.envoiSortant.findFirst.mockResolvedValue({ creeLe: ilYa(200) });
    const r = await envoyerReplisSms(T0);
    expect(r).toEqual({ sms: 0, couvertes: 1 });
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
    // Seule n1 (avant le SMS) est reglee ; n2 reste a examiner.
    expect(prisma.notification.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.notification.updateMany.mock.calls[0][0].where.id.in).toEqual(['n1']);
  });

  it('P9 : le SMS part dans la langue de la personne', async () => {
    prisma.notification.findMany.mockResolvedValue([{ ...notif('n1', 'u1', 60), utilisateur: { telephone: '620000001', langue: 'en' } }]);
    await envoyerReplisSms(T0);
    expect(envoyerSmsSimule.mock.calls[0][1]).toBe('KENEYA: an important message is waiting in your account. Please sign in to read it.');
  });

  it('un SMS il y a plus de six heures ne retient pas le repli', async () => {
    prisma.notification.findMany.mockResolvedValue([notif('n1', 'u1', 60)]);
    prisma.envoiSortant.findFirst.mockResolvedValue(null);
    const r = await envoyerReplisSms(T0);
    expect(r.sms).toBe(1);
  });

  it("une notification deja reservee par un autre serveur ne fait pas de SMS", async () => {
    prisma.notification.findMany.mockResolvedValue([notif('n1', 'u1', 60)]);
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    const r = await envoyerReplisSms(T0);
    expect(r.sms).toBe(0);
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });
});
