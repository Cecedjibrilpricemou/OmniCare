// La messagerie interne d'une structure (2026-12-05).
//
// Ce que ce fichier tient :
//   - la messagerie n'est ouverte qu'au personnel des structures (lot 1) ;
//   - on n'ecrit qu'a sa famille de structures (elle-meme, parent, enfants) ;
//   - une conversation a deux ne se lit que par ses deux participants ;
//   - le fil d'equipe : tout membre le lit, le responsable y publie, et ceux
//     a qui il a confie la delegation MESSAGERIE_PUBLIER (lot 2) ;
//   - le medecin et la sage-femme ont la messagerie (lot 2) ;
//   - la cloche dit qui a ecrit, jamais ce qu'il a ecrit.
import {
  collegues,
  connexion,
  envoyer,
  lienMessagerie,
  marquerLu,
  messages,
  ouvrirConversation,
  reperes,
  supprimer,
} from '../src/services/messagerie.service';
import { envoyerMessageInterneSchema } from '../src/validators/api.schemas';
import { JwtPayload } from '../src/types/auth.types';
import { ForbiddenError, NotFoundError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    structureSante: { findUnique: jest.fn() },
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    conversation: { upsert: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    participantConversation: { upsert: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    messageInterne: { create: jest.fn(), count: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    journalAudit: { create: jest.fn() },
  },
}));
jest.mock('../src/services/apparence.service', () => ({
  membre: jest.fn(),
  structureDuMembre: jest.fn(),
  estResponsable: jest.fn(),
}));
jest.mock('../src/services/metiers.service', () => ({ aLaPermission: jest.fn() }));
jest.mock('../src/realtime/socket.server', () => ({ emitToUser: jest.fn(), estConnecte: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    structureSante: { findUnique: M };
    utilisateur: { findUnique: M; findMany: M };
    conversation: { upsert: M; findUnique: M; update: M };
    participantConversation: { upsert: M; findMany: M; updateMany: M };
    messageInterne: { create: M; count: M; findMany: M; findFirst: M; update: M };
    journalAudit: { create: M };
  };
};
const app = jest.requireMock('../src/services/apparence.service') as { membre: M; structureDuMembre: M; estResponsable: M };
const { emitToUser, estConnecte } = jest.requireMock('../src/realtime/socket.server') as { emitToUser: M; estConnecte: M };
const { aLaPermission } = jest.requireMock('../src/services/metiers.service') as { aLaPermission: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const accueil = { userId: 'u-moi', role: 'AGENT_ACCUEIL', sessionId: 's' } as JwtPayload;
const directeur = { userId: 'u-moi', role: 'ADMIN_STRUCTURE', sessionId: 's' } as JwtPayload;
const medecin = { userId: 'u-moi', role: 'MEDECIN', sessionId: 's' } as JwtPayload;

/** La clinique st-1, sa pharmacie st-ph ; st-autre n'a rien a voir. */
const FAMILLE = {
  id: 'st-1', nom: 'Clinique du Fleuve',
  structureParente: null,
  structuresEnfants: [{ id: 'st-ph', nom: 'Pharmacie du Fleuve' }],
};

function collegue(id: string, structure: string, o: Partial<{ role: string; estActif: boolean }> = {}) {
  return {
    id, prenom: 'Awa', nom: id, photoUrl: null, role: o.role ?? 'CAISSIER', estActif: o.estActif ?? true, supprimeLe: null,
    idStructure: o.role === 'PHARMACIEN' ? null : structure,
    medecinProfile: null,
    pharmacienProfile: o.role === 'PHARMACIEN' ? { idStructure: structure } : null,
    ascProfile: null,
  };
}

const MESSAGE = {
  id: 'm-1', idConversation: 'c-1', contenu: 'Le patient de la chambre 4 sort a 15 h', envoyeLe: new Date('2026-12-05T10:00:00Z'),
  expediteur: { id: 'u-moi', prenom: 'Fanta', nom: 'Camara', photoUrl: null, role: 'AGENT_ACCUEIL' },
  mentions: [] as string[], supprimeLe: null as Date | null,
};

beforeEach(() => {
  jest.resetAllMocks();
  app.membre.mockResolvedValue({});
  app.structureDuMembre.mockReturnValue('st-1');
  app.estResponsable.mockReturnValue(false);
  aLaPermission.mockResolvedValue(false);
  prisma.structureSante.findUnique.mockResolvedValue(FAMILLE);
  prisma.conversation.upsert.mockResolvedValue({ id: 'c-1' });
  prisma.participantConversation.findMany.mockResolvedValue([]);
  prisma.messageInterne.create.mockResolvedValue(MESSAGE);
  prisma.messageInterne.findMany.mockResolvedValue([MESSAGE]);
  prisma.utilisateur.findMany.mockResolvedValue([]);
  prisma.journalAudit.create.mockResolvedValue({});
  estConnecte.mockResolvedValue(false);
});

describe('qui a la messagerie', () => {
  it('ni le patient, ni le livreur, ni l administration de la plateforme', async () => {
    for (const role of ['PATIENT', 'LIVREUR', 'SUPER_ADMIN']) {
      await expect(collegues({ ...accueil, role } as JwtPayload)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('le medecin et la sage-femme l ont (lot 2), et l annuaire les trouve par leur profil', async () => {
    for (const role of ['MEDECIN', 'SAGE_FEMME']) {
      await expect(collegues({ ...accueil, role } as JwtPayload)).resolves.toEqual([]);
    }
    const where = prisma.utilisateur.findMany.mock.calls[0][0].where;
    expect(where.role.in).toEqual(expect.arrayContaining(['MEDECIN', 'SAGE_FEMME']));
    expect(where.OR).toContainEqual({ medecinProfile: { idStructure: { in: ['st-1', 'st-ph'] } } });
  });

  it('un agent sans structure : refuse', async () => {
    app.structureDuMembre.mockReturnValue(null);
    await expect(collegues(accueil)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('l annuaire cherche dans la clinique et sa pharmacie, sans moi', async () => {
    prisma.utilisateur.findMany.mockResolvedValue([collegue('u-ph', 'st-ph', { role: 'PHARMACIEN' })]);
    const r = await collegues(accueil);
    expect(r).toEqual([expect.objectContaining({ id: 'u-ph', structure: 'Pharmacie du Fleuve' })]);
    const where = prisma.utilisateur.findMany.mock.calls[0][0].where;
    expect(where.id).toEqual({ not: 'u-moi' });
    expect(where.OR[0]).toEqual({ idStructure: { in: ['st-1', 'st-ph'] } });
    expect(where.estActif).toBe(true);
  });
});

describe('ouvrir une conversation a deux', () => {
  it('hors de la famille, ou desactive : introuvable, comme un inconnu', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-x', 'st-autre'));
    await expect(ouvrirConversation(accueil, 'u-x')).rejects.toBeInstanceOf(NotFoundError);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-x', 'st-1', { estActif: false }));
    await expect(ouvrirConversation(accueil, 'u-x')).rejects.toBeInstanceOf(NotFoundError);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-x', 'st-1', { role: 'PATIENT' }));
    await expect(ouvrirConversation(accueil, 'u-x')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.conversation.upsert).not.toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ type: 'DIRECTE' }) }));
  });

  it('une seule conversation par paire, quel que soit celui qui l ouvre', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-ph', 'st-ph', { role: 'PHARMACIEN' }));
    await ouvrirConversation(accueil, 'u-ph').catch(() => undefined);
    const appel = prisma.conversation.upsert.mock.calls.find((c) => c[0].create.type === 'DIRECTE')![0];
    expect(appel.where).toEqual({ cle: 'D:u-moi:u-ph' });
    expect(appel.create.participants.create.map((p: { idUtilisateur: string }) => p.idUtilisateur)).toEqual(['u-moi', 'u-ph']);
  });
});

describe('lire une conversation', () => {
  it('a deux : ses participants seuls ; l administrateur ne lit pas celles des autres', async () => {
    prisma.conversation.findUnique.mockResolvedValue({
      id: 'c-1', type: 'DIRECTE', idStructure: 'st-1',
      participants: [{ idUtilisateur: 'u-a' }, { idUtilisateur: 'u-b' }],
    });
    await expect(messages(directeur, 'c-1')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.messageInterne.findMany).not.toHaveBeenCalled();
  });

  it('le fil d equipe : tout membre de la structure, pas une autre structure', async () => {
    prisma.conversation.findUnique.mockResolvedValue({ id: 'c-e', type: 'EQUIPE', idStructure: 'st-1', participants: [] });
    await expect(messages(accueil, 'c-e')).resolves.toHaveLength(1);
    app.structureDuMembre.mockReturnValue('st-ph');
    await expect(messages(accueil, 'c-e')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('ecrire', () => {
  it('le fil d equipe : sans delegation, ni l accueil ni le medecin ne publient', async () => {
    prisma.conversation.findUnique.mockResolvedValue({ id: 'c-e', type: 'EQUIPE', idStructure: 'st-1', participants: [] });
    await expect(envoyer(accueil, 'c-e', 'Bonjour')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(envoyer(medecin, 'c-e', 'Bonjour')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.messageInterne.create).not.toHaveBeenCalled();
  });

  it('le fil d equipe : le metier qui a recu MESSAGERIE_PUBLIER publie', async () => {
    aLaPermission.mockResolvedValue(true);
    prisma.conversation.findUnique.mockResolvedValue({ id: 'c-e', type: 'EQUIPE', idStructure: 'st-1', participants: [] });
    await envoyer(medecin, 'c-e', 'Reunion a 14 h');
    expect(aLaPermission).toHaveBeenCalledWith('u-moi', 'MEDECIN', 'MESSAGERIE_PUBLIER');
    expect(prisma.messageInterne.create).toHaveBeenCalled();
  });

  it('le fil d equipe : un role hors de la delegation ne publie jamais', async () => {
    aLaPermission.mockResolvedValue(true);
    prisma.conversation.findUnique.mockResolvedValue({ id: 'c-e', type: 'EQUIPE', idStructure: 'st-1', participants: [] });
    await expect(envoyer({ ...accueil, role: 'TECHNICIEN_LABO' } as JwtPayload, 'c-e', 'Bonjour')).rejects.toBeInstanceOf(ForbiddenError);
    expect(aLaPermission).not.toHaveBeenCalled();
    expect(prisma.messageInterne.create).not.toHaveBeenCalled();
  });

  it('l annonce du responsable va a toute l equipe ; la cloche ne recopie pas le texte', async () => {
    app.estResponsable.mockReturnValue(true);
    prisma.conversation.findUnique.mockResolvedValue({ id: 'c-e', type: 'EQUIPE', idStructure: 'st-1', participants: [] });
    prisma.utilisateur.findMany
      .mockResolvedValueOnce([collegue('u-a', 'st-1'), collegue('u-b', 'st-1')])
      .mockResolvedValueOnce([
        { id: 'u-a', role: 'CAISSIER', structure: { type: 'CLINIQUE' } },
        { id: 'u-b', role: 'AGENT_ACCUEIL', structure: { type: 'CLINIQUE' } },
      ]);
    await envoyer(directeur, 'c-e', '  Le patient de la chambre 4 sort a 15 h  ');
    expect(prisma.messageInterne.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { idConversation: 'c-e', idExpediteur: 'u-moi', contenu: 'Le patient de la chambre 4 sort a 15 h', mentions: [] },
    }));
    expect(emitToUser).toHaveBeenCalledTimes(2);
    expect(notifierSansBloquer).toHaveBeenCalledTimes(2);
    for (const [n] of notifierSansBloquer.mock.calls) {
      expect(JSON.stringify(n)).not.toContain('chambre 4');
      expect(n.lienAction).toBe('/hopital/messagerie?c=c-e');
    }
  });

  it('a deux : plus d ecriture quand l autre a quitte l equipe', async () => {
    prisma.conversation.findUnique.mockResolvedValue({
      id: 'c-1', type: 'DIRECTE', idStructure: 'st-1', participants: [{ idUtilisateur: 'u-moi' }, { idUtilisateur: 'u-x' }],
    });
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-x', 'st-autre'));
    await expect(envoyer(accueil, 'c-1', 'Bonjour')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.messageInterne.create).not.toHaveBeenCalled();
  });

  it('un message vide ou trop long est refuse par le schema', () => {
    expect(envoyerMessageInterneSchema.safeParse({ contenu: '   ' }).success).toBe(false);
    expect(envoyerMessageInterneSchema.safeParse({ contenu: 'x'.repeat(4001) }).success).toBe(false);
    expect(envoyerMessageInterneSchema.safeParse({ contenu: 'Bonjour', idExpediteur: 'u-autre' }).success).toBe(false);
  });
});

// ── Lot 5 (2026-12-05) : mentions, suppression, coches, presence ──────────

const EQUIPE = { id: 'c-e', type: 'EQUIPE', idStructure: 'st-1', participants: [] };
const A_DEUX = { id: 'c-1', type: 'DIRECTE', idStructure: 'st-1', participants: [{ idUtilisateur: 'u-moi' }, { idUtilisateur: 'u-b' }] };

describe('lot 5 : les mentions @', () => {
  it('seuls les membres de la structure sont cites ; le cite le sait, sans le texte', async () => {
    app.estResponsable.mockReturnValue(true);
    prisma.conversation.findUnique.mockResolvedValue(EQUIPE);
    prisma.messageInterne.create.mockImplementation(async ({ data }: { data: { mentions: string[] } }) => ({ ...MESSAGE, idConversation: 'c-e', mentions: data.mentions }));
    prisma.utilisateur.findMany
      .mockResolvedValueOnce([collegue('u-a', 'st-1'), collegue('u-b', 'st-1')])
      .mockResolvedValueOnce([{ id: 'u-a', prenom: 'Awa', nom: 'Diallo' }])
      .mockResolvedValueOnce([
        { id: 'u-a', role: 'CAISSIER', structure: { type: 'CLINIQUE' } },
        { id: 'u-b', role: 'AGENT_ACCUEIL', structure: { type: 'CLINIQUE' } },
      ]);
    const vue = await envoyer(directeur, 'c-e', '@Awa Diallo la caisse ferme a 18 h', ['u-a', 'u-pas-ici', 'u-a']);
    expect(prisma.messageInterne.create.mock.calls[0][0].data.mentions).toEqual(['u-a']);
    expect(vue.mentions).toEqual([{ id: 'u-a', prenom: 'Awa', nom: 'Diallo' }]);
    const pourA = notifierSansBloquer.mock.calls.find(([n]) => n.idUtilisateur === 'u-a')![0];
    expect(pourA.titre).toContain('vous a mentionne');
    expect(JSON.stringify(pourA)).not.toContain('caisse ferme');
    const evenementA = emitToUser.mock.calls.find(([id, ev]) => id === 'u-a' && ev === 'messagerie:message')![2];
    expect(evenementA).toEqual(expect.objectContaining({ mentionne: true, lien: '/hopital/messagerie?c=c-e' }));
  });

  it('a deux, une mention est ignoree', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-b', 'st-1'));
    await envoyer(accueil, 'c-1', 'Bonjour', ['u-b']);
    expect(prisma.messageInterne.create.mock.calls[0][0].data.mentions).toEqual([]);
  });
});

describe('lot 5 : supprimer un message', () => {
  const recent = () => ({ id: 'm-1', idExpediteur: 'u-moi', envoyeLe: new Date(Date.now() - 10 * 60 * 1000), supprimeLe: null });

  it('le sien, dans l heure : le texte est efface, le journal ne garde pas le texte', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.messageInterne.findFirst.mockResolvedValue(recent());
    await supprimer(accueil, 'c-1', 'm-1');
    expect(prisma.messageInterne.update).toHaveBeenCalledWith({
      where: { id: 'm-1' },
      data: expect.objectContaining({ contenu: '', mentions: [], supprimePar: 'u-moi', supprimeLe: expect.any(Date) }),
    });
    const audit = prisma.journalAudit.create.mock.calls[0][0].data;
    expect(audit).toEqual(expect.objectContaining({ action: 'MESSAGE_INTERNE_SUPPRIME', idRessource: 'm-1', metadonnees: { idConversation: 'c-1', deSonAuteur: true } }));
    expect(emitToUser.mock.calls.filter(([, ev]) => ev === 'messagerie:supprime').map(([id]) => id).sort()).toEqual(['u-b', 'u-moi']);
  });

  it('le sien, apres une heure : refuse', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.messageInterne.findFirst.mockResolvedValue({ ...recent(), envoyeLe: new Date(Date.now() - 61 * 60 * 1000) });
    await expect(supprimer(accueil, 'c-1', 'm-1')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.messageInterne.update).not.toHaveBeenCalled();
  });

  it('celui d un autre, a deux : refuse, meme pour l administrateur', async () => {
    app.estResponsable.mockReturnValue(true);
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.messageInterne.findFirst.mockResolvedValue({ ...recent(), idExpediteur: 'u-b' });
    await expect(supprimer(directeur, 'c-1', 'm-1')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('dans le fil d equipe, le responsable supprime n importe quel message, a tout moment', async () => {
    app.estResponsable.mockReturnValue(true);
    prisma.conversation.findUnique.mockResolvedValue(EQUIPE);
    prisma.messageInterne.findFirst.mockResolvedValue({ ...recent(), idExpediteur: 'u-delegue', envoyeLe: new Date('2026-01-01T00:00:00Z') });
    await supprimer(directeur, 'c-e', 'm-1');
    expect(prisma.messageInterne.update).toHaveBeenCalled();
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toEqual({ idConversation: 'c-e', deSonAuteur: false });
  });

  it('un message supprime se relit vide', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.messageInterne.findMany.mockResolvedValue([{ ...MESSAGE, contenu: 'reste chiffre', supprimeLe: new Date() }]);
    const [m] = await messages(accueil, 'c-1');
    expect(m).toEqual(expect.objectContaining({ supprime: true, contenu: '', mentions: [] }));
  });
});

describe('lot 5 : les coches', () => {
  it('lire previent l autre : ses coches passent au bleu', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    await marquerLu(accueil, 'c-1');
    const [id, ev, charge] = emitToUser.mock.calls[0];
    expect([id, ev]).toEqual(['u-b', 'messagerie:etat']);
    expect(charge).toEqual(expect.objectContaining({ idConversation: 'c-1', idUtilisateur: 'u-moi', luJusquA: expect.any(Date) }));
  });

  it('un destinataire connecte recoit tout de suite : double coche grise chez l auteur', async () => {
    estConnecte.mockResolvedValue(true);
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-b', 'st-1'));
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-b', role: 'CAISSIER', structure: { type: 'CLINIQUE' } }]);
    await envoyer(accueil, 'c-1', 'Bonjour');
    expect(prisma.participantConversation.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { idConversation_idUtilisateur: { idConversation: 'c-1', idUtilisateur: 'u-b' } },
      update: { recuJusquA: MESSAGE.envoyeLe },
    }));
    expect(emitToUser).toHaveBeenCalledWith('u-moi', 'messagerie:etat', expect.objectContaining({ idUtilisateur: 'u-b', recuJusquA: MESSAGE.envoyeLe }));
  });

  it('les reperes du fil d equipe : pour qui y publie seulement', async () => {
    prisma.conversation.findUnique.mockResolvedValue(EQUIPE);
    await expect(reperes(accueil, 'c-e')).resolves.toEqual([]);
    app.estResponsable.mockReturnValue(true);
    prisma.utilisateur.findMany.mockResolvedValue([collegue('u-a', 'st-1')]);
    prisma.participantConversation.findMany.mockResolvedValue([
      { idUtilisateur: 'u-a', recuJusquA: new Date('2026-12-05T11:00:00Z'), luJusquA: null, utilisateur: { prenom: 'Awa', nom: 'u-a', photoUrl: null, role: 'CAISSIER' } },
    ]);
    await expect(reperes(directeur, 'c-e')).resolves.toEqual([
      expect.objectContaining({ id: 'u-a', recuJusquA: new Date('2026-12-05T11:00:00Z'), luJusquA: null }),
    ]);
  });

  it('a la connexion : ce qui attendait est recu, et les auteurs le voient', async () => {
    prisma.participantConversation.findMany
      .mockResolvedValueOnce([{ idConversation: 'c-1', recuJusquA: null, luJusquA: null }])
      .mockResolvedValue([]);
    prisma.messageInterne.findMany.mockResolvedValue([{ idConversation: 'c-1', idExpediteur: 'u-b' }]);
    await connexion(accueil);
    expect(prisma.participantConversation.updateMany).toHaveBeenCalledWith({ where: { idUtilisateur: 'u-moi' }, data: { recuJusquA: expect.any(Date) } });
    expect(emitToUser).toHaveBeenCalledWith('u-b', 'messagerie:etat', expect.objectContaining({ idConversation: 'c-1', idUtilisateur: 'u-moi' }));
  });

  it('un compte hors de la messagerie ne declenche rien a la connexion', async () => {
    await connexion({ ...accueil, role: 'PATIENT' } as JwtPayload);
    expect(prisma.participantConversation.findMany).not.toHaveBeenCalled();
  });
});

describe('le lien de la cloche', () => {
  it('mene a la messagerie de l espace du destinataire', () => {
    expect(lienMessagerie('ADMIN_STRUCTURE' as never, 'LABORATOIRE', 'c')).toBe('/laboratoire/messagerie?c=c');
    expect(lienMessagerie('ADMIN_STRUCTURE' as never, 'CLINIQUE', 'c')).toBe('/hopital/messagerie?c=c');
    expect(lienMessagerie('PHARMACIEN' as never, 'PHARMACIE', 'c')).toBe('/pharmacien/messagerie?c=c');
    expect(lienMessagerie('MEDECIN' as never, 'CLINIQUE', 'c')).toBe('/medecin/messagerie?c=c');
    expect(lienMessagerie('SAGE_FEMME' as never, 'CLINIQUE', 'c')).toBe('/medecin/messagerie?c=c');
    expect(lienMessagerie('PATIENT' as never, null, 'c')).toBeUndefined();
  });
});
