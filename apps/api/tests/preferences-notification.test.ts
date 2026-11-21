// P9 : « Mes notifications ».
//
// Ce que ce fichier tient :
//   - chacun lit et change ses choix ; numero et adresse sont masques ;
//   - un SMS ou un courriel ordinaire ne part pas si la personne l'a coupe,
//     et ne laisse aucune ligne au registre (ce n'est pas un echec) ;
//   - la securite, les alertes critiques et les messages sensibles partent
//     quel que soit le choix ;
//   - un destinataire inconnu de la plateforme, ou une erreur de lecture,
//     ne coupe rien.
jest.mock('../src/config/env', () => ({ env: {} }));
jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn(), update: jest.fn() },
    envoiSortant: { create: jest.fn() },
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('../src/realtime/socket.server', () => ({ emitToUser: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KENEYA', nomCourt: 'KENEYA', emailExpediteur: '' }),
}));

import { lire, masquerEmail, modifier } from '../src/services/preferences-notification.service';
import { envoyerSms, envoyerSmsSimule } from '../src/services/notification.service';
import { envoyerCourriel } from '../src/services/courriel.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: { findUnique: M; update: M }; envoiSortant: { create: M } };
};

const LIGNE = { notifSms: true, notifEmail: false, langue: 'en', telephone: '620123456', email: 'awa.diallo@exemple.gn' };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.envoiSortant.create.mockResolvedValue({});
});

describe('lire et modifier ses choix', () => {
  it('rend les choix, numero et adresse masques', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(LIGNE);
    expect(await lire('u1')).toEqual({
      sms: true, email: false, langue: 'en', telephoneMasque: '•••••••56', emailMasque: 'a•••••••••@exemple.gn',
    });
    expect(prisma.utilisateur.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u1' } }));
  });

  it("un compte sans adresse n'a pas d'adresse masquee", async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...LIGNE, email: null });
    expect((await lire('u1')).emailMasque).toBeNull();
  });

  it('un compte inconnu : 404', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);
    await expect(lire('x')).rejects.toMatchObject({ statusCode: 404 });
  });

  it("ne modifie que ce qui est envoye, et sur le compte de la session", async () => {
    prisma.utilisateur.update.mockResolvedValue({ ...LIGNE, notifSms: false });
    const vue = await modifier('u1', { sms: false });
    expect(prisma.utilisateur.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u1' }, data: { notifSms: false } }));
    expect(vue.sms).toBe(false);
    await modifier('u1', { langue: 'fr', email: true });
    expect(prisma.utilisateur.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { notifEmail: true, langue: 'fr' } }));
  });

  it('masque une adresse courte sans la reveler', () => {
    expect(masquerEmail('a@b.gn')).toBe('a••@b.gn');
  });
});

describe('le SMS suit le choix de la personne', () => {
  it("SMS coupes : un message ordinaire ne part pas, et ne laisse aucune ligne au registre", async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ notifSms: false });
    await envoyerSmsSimule('620123456', 'KENEYA: rendez-vous demain.');
    expect(prisma.utilisateur.findUnique).toHaveBeenCalledWith({ where: { telephone: '620123456' }, select: { notifSms: true } });
    expect(prisma.envoiSortant.create).not.toHaveBeenCalled();
  });

  it('SMS coupes : une alerte obligatoire part quand meme', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ notifSms: false });
    await envoyerSmsSimule('620123456', 'KENEYA: intervention requise.', { obligatoire: true });
    expect(prisma.envoiSortant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ canal: 'SMS', statut: 'ENVOYE' }) });
  });

  it('SMS coupes : un code (sensible) part quand meme', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ notifSms: false });
    await envoyerSms({ telephone: '620123456', message: 'Votre code : 123456' }, { sensible: true });
    expect(prisma.envoiSortant.create).toHaveBeenCalled();
  });

  it('un numero inconnu de la plateforme recoit le message', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(null);
    await envoyerSmsSimule('620999999', 'KENEYA: rendez-vous demain.');
    expect(prisma.envoiSortant.create).toHaveBeenCalled();
  });

  it('une erreur de lecture ne coupe rien', async () => {
    prisma.utilisateur.findUnique.mockRejectedValue(new Error('base indisponible'));
    await envoyerSmsSimule('620123456', 'KENEYA: rendez-vous demain.');
    expect(prisma.envoiSortant.create).toHaveBeenCalled();
  });
});

// Aucun expediteur n'est configure ici : un courriel qui « part » echoue en
// 503 et laisse une ligne en echec ; un courriel coupe ne tente rien.
describe('le courriel suit le choix de la personne', () => {
  const COURRIEL = { destinataire: 'awa.diallo@exemple.gn', sujet: 'Demande d acces', html: '<p>x</p>' };

  it('courriels coupes : un message ordinaire ne part pas, sans erreur ni ligne', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ notifEmail: false });
    await expect(envoyerCourriel(COURRIEL)).resolves.toBeUndefined();
    expect(prisma.utilisateur.findUnique).toHaveBeenCalledWith({ where: { email: 'awa.diallo@exemple.gn' }, select: { notifEmail: true } });
    expect(prisma.envoiSortant.create).not.toHaveBeenCalled();
  });

  it.each([
    ['obligatoire', { obligatoire: true }],
    ['sensible', { sensible: true }],
  ])('courriels coupes : un courriel %s part quand meme', async (_t, option) => {
    prisma.utilisateur.findUnique.mockResolvedValue({ notifEmail: false });
    await expect(envoyerCourriel({ ...COURRIEL, ...option })).rejects.toMatchObject({ statusCode: 503 });
    expect(prisma.envoiSortant.create).toHaveBeenCalled();
  });

  it('courriels acceptes : le message part', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ notifEmail: true });
    await expect(envoyerCourriel(COURRIEL)).rejects.toMatchObject({ statusCode: 503 });
    expect(prisma.envoiSortant.create).toHaveBeenCalled();
  });
});
