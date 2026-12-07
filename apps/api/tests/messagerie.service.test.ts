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
  envoyerFichier,
  envoyerVocal,
  preparerAppel,
  tracerAppel,
  lienMessagerie,
  lireFichier,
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
    messageInterne: { create: jest.fn(), count: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
    journalAudit: { create: jest.fn() },
    fichierMessage: { findUnique: jest.fn(), create: jest.fn(), delete: jest.fn() },
    $transaction: jest.fn(),
  },
}));
// Lot M6a : le disque et la cle sont simules ; la reconnaissance du type reste la vraie.
jest.mock('../src/services/fichier-message.service', () => {
  const vrai = jest.requireActual('../src/services/fichier-message.service');
  return {
    ...vrai,
    fichiersActives: jest.fn(),
    ecrireFichier: jest.fn(),
    lireFichierDisque: jest.fn(),
    effacerFichier: jest.fn(),
    preparerImage: jest.fn(),
  };
});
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
    messageInterne: { create: M; count: M; findMany: M; findFirst: M; findUniqueOrThrow: M; update: M };
    journalAudit: { create: M };
    fichierMessage: { findUnique: M; create: M; delete: M };
    $transaction: M;
  };
};
const disque = jest.requireMock('../src/services/fichier-message.service') as {
  fichiersActives: M; ecrireFichier: M; lireFichierDisque: M; effacerFichier: M; preparerImage: M;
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
    expect(audit).toEqual(expect.objectContaining({ action: 'MESSAGE_INTERNE_SUPPRIME', idRessource: 'm-1', metadonnees: { idConversation: 'c-1', deSonAuteur: true, avecFichier: false } }));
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
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toEqual({ idConversation: 'c-e', deSonAuteur: false, avecFichier: false });
  });

  it('un message supprime se relit vide', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.messageInterne.findMany.mockResolvedValue([{ ...MESSAGE, contenu: 'reste chiffre', supprimeLe: new Date() }]);
    const [m] = await messages(accueil, 'c-1');
    expect(m).toEqual(expect.objectContaining({ supprime: true, contenu: '', mentions: [] }));
  });
});

// ── Lot M6a (2026-12-06) : les fichiers joints ─────────────────────────

describe('lot M6a : les fichiers', () => {
  const PDF = { contenu: Buffer.from('%PDF-1.7 compte rendu'), nom: 'Résultats Diallo.pdf', type: 'application/pdf' };
  const FICHIER = { id: 'f1', nom: 'Résultats Diallo.pdf', type: 'application/pdf', genre: 'DOCUMENT', taille: 22 };
  function aDeux() {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-b', 'st-1'));
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-b', role: 'CAISSIER', structure: { type: 'CLINIQUE' } }]);
    disque.fichiersActives.mockReturnValue(true);
    // S3 : le message, puis son fichier, chacun a son niveau, dans une transaction.
    prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
    prisma.messageInterne.create.mockResolvedValue({ id: 'm-f' });
    prisma.fichierMessage.create.mockResolvedValue({ id: 'f1' });
    prisma.messageInterne.findUniqueOrThrow.mockImplementation(async () => {
      const fichier = prisma.fichierMessage.create.mock.calls.at(-1)?.[0].data;
      return { ...MESSAGE, contenu: prisma.messageInterne.create.mock.calls.at(-1)?.[0].data.contenu, fichier };
    });
  }

  it('ecrit le fichier chiffre puis le message ; la cloche ne dit ni le nom ni le texte', async () => {
    aDeux();
    const vue = await envoyerFichier(accueil, 'c-1', PDF, '  Voici les resultats  ');

    const id = disque.ecrireFichier.mock.calls[0][0] as string;
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expect((disque.ecrireFichier.mock.calls[0][1] as Buffer).equals(PDF.contenu)).toBe(true);
    const data = prisma.messageInterne.create.mock.calls[0][0].data;
    expect(data.contenu).toBe('Voici les resultats');
    // Aucune ecriture imbriquee : le chiffrement des champs ne la verrait pas.
    expect(data).not.toHaveProperty('fichier');
    expect(prisma.fichierMessage.create.mock.calls[0][0].data).toEqual({
      id, idMessage: 'm-f', nom: 'Résultats Diallo.pdf', type: 'application/pdf', genre: 'DOCUMENT', taille: PDF.contenu.length, duree: null,
    });
    expect(vue.fichier).toEqual(expect.objectContaining({ id, genre: 'DOCUMENT' }));
    const n = notifierSansBloquer.mock.calls[0][0];
    expect(JSON.stringify(n)).not.toContain('Diallo');
    expect(JSON.stringify(n)).not.toContain('resultats');
  });

  it('une photo passe par la reduction', async () => {
    aDeux();
    disque.preparerImage.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff, 1]));
    await envoyerFichier(accueil, 'c-1', { contenu: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 9, 9]), nom: 'IMG_0042.jpg', type: 'image/jpeg' });
    expect(disque.preparerImage).toHaveBeenCalledWith(expect.any(Buffer), 'image/jpeg');
    expect(prisma.fichierMessage.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ genre: 'IMAGE', taille: 4 }));
  });

  it('un type non accepte, ou un fichier sans cle sur le serveur : refuse, rien n est ecrit', async () => {
    aDeux();
    await expect(envoyerFichier(accueil, 'c-1', { contenu: Buffer.from('<html><script></script></html>'), nom: 'page.html', type: 'text/html' }))
      .rejects.toThrow(/pas accepte/);
    disque.fichiersActives.mockReturnValue(false);
    await expect(envoyerFichier(accueil, 'c-1', PDF)).rejects.toThrow(/pas encore active/);
    expect(disque.ecrireFichier).not.toHaveBeenCalled();
    expect(prisma.messageInterne.create).not.toHaveBeenCalled();
    expect(prisma.fichierMessage.create).not.toHaveBeenCalled();
  });

  it('si le message ne s ecrit pas, le fichier est efface', async () => {
    aDeux();
    prisma.messageInterne.create.mockRejectedValue(new Error('base indisponible'));
    await expect(envoyerFichier(accueil, 'c-1', PDF)).rejects.toThrow('base indisponible');
    expect(disque.effacerFichier).toHaveBeenCalledWith(disque.ecrireFichier.mock.calls[0][0]);
  });

  it('si la fiche du fichier ne s ecrit pas, le fichier est efface aussi', async () => {
    aDeux();
    prisma.fichierMessage.create.mockRejectedValue(new Error('base indisponible'));
    await expect(envoyerFichier(accueil, 'c-1', PDF)).rejects.toThrow('base indisponible');
    expect(disque.effacerFichier).toHaveBeenCalledWith(disque.ecrireFichier.mock.calls[0][0]);
  });

  it('a quelqu un qui a quitte l equipe : refuse avant d ecrire quoi que ce soit', async () => {
    aDeux();
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-b', 'st-autre'));
    await expect(envoyerFichier(accueil, 'c-1', PDF)).rejects.toBeInstanceOf(ForbiddenError);
    expect(disque.ecrireFichier).not.toHaveBeenCalled();
  });

  it('seuls les participants lisent le fichier ; supprime, il n existe plus', async () => {
    prisma.fichierMessage.findUnique.mockResolvedValue({ ...FICHIER, message: { idConversation: 'c-1', supprimeLe: null } });
    disque.lireFichierDisque.mockResolvedValue(PDF.contenu);
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    await expect(lireFichier(accueil, 'f1')).resolves.toEqual(expect.objectContaining({ nom: 'Résultats Diallo.pdf', type: 'application/pdf' }));

    prisma.conversation.findUnique.mockResolvedValue({ ...A_DEUX, participants: [{ idUtilisateur: 'u-a' }, { idUtilisateur: 'u-b' }] });
    await expect(lireFichier(accueil, 'f1')).rejects.toBeInstanceOf(NotFoundError);

    prisma.fichierMessage.findUnique.mockResolvedValue({ ...FICHIER, message: { idConversation: 'c-1', supprimeLe: new Date() } });
    await expect(lireFichier(accueil, 'f1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('supprimer dans l heure efface aussi le fichier, en base et sur le disque', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.messageInterne.findFirst.mockResolvedValue({ id: 'm-1', idExpediteur: 'u-moi', envoyeLe: new Date(Date.now() - 5 * 60 * 1000), supprimeLe: null });
    prisma.fichierMessage.findUnique.mockResolvedValue({ id: 'f1' });
    await supprimer(accueil, 'c-1', 'm-1');
    expect(prisma.fichierMessage.delete).toHaveBeenCalledWith({ where: { id: 'f1' } });
    expect(disque.effacerFichier).toHaveBeenCalledWith('f1');
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toEqual({ idConversation: 'c-1', deSonAuteur: true, avecFichier: true });
  });

  it('un message supprime ne rend plus son fichier', async () => {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.messageInterne.findMany.mockResolvedValue([{ ...MESSAGE, supprimeLe: new Date(), fichier: FICHIER }]);
    const [m] = await messages(accueil, 'c-1');
    expect(m!.fichier).toBeNull();
  });
});

describe('lot M6b : les messages vocaux', () => {
  const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
  const vocal = (o: Partial<{ contenu: Buffer; type: string }> = {}) => ({ contenu: WEBM, nom: 'blob', type: 'audio/webm;codecs=opus', ...o });
  function aDeux() {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-b', 'st-1'));
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-b', role: 'CAISSIER', structure: { type: 'CLINIQUE' } }]);
    disque.fichiersActives.mockReturnValue(true);
    prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
    prisma.messageInterne.create.mockResolvedValue({ id: 'm-v' });
    prisma.fichierMessage.create.mockResolvedValue({ id: 'f-v' });
    prisma.messageInterne.findUniqueOrThrow.mockImplementation(async () => ({
      ...MESSAGE,
      contenu: prisma.messageInterne.create.mock.calls.at(-1)?.[0].data.contenu,
      fichier: prisma.fichierMessage.create.mock.calls.at(-1)?.[0].data,
    }));
  }

  it('un vocal part avec sa duree, sous un nom neutre, et la cloche ne dit rien de plus', async () => {
    aDeux();
    const vue = await envoyerVocal(accueil, 'c-1', vocal(), 42);
    const cree = prisma.messageInterne.create.mock.calls[0][0].data;
    expect(cree.contenu).toBe('');
    expect(prisma.fichierMessage.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ nom: 'message-vocal.webm', type: 'audio/webm', genre: 'VOCAL', duree: 42 }));
    expect(vue.fichier).toEqual(expect.objectContaining({ genre: 'VOCAL', duree: 42 }));
    expect(notifierSansBloquer.mock.calls[0][0].contenu).toBe('Un message vous attend dans la messagerie.');
  });

  it('Safari enregistre en MP4 : c est un son, pas une video', async () => {
    aDeux();
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypiso5', 'latin1'), Buffer.alloc(4)]);
    await envoyerVocal(accueil, 'c-1', vocal({ contenu: mp4, type: 'audio/mp4' }), 10);
    expect(prisma.fichierMessage.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ nom: 'message-vocal.m4a', type: 'audio/mp4', genre: 'VOCAL' }));
  });

  it.each([
    ['plus de 5 minutes', vocal(), 301, /1 seconde a 5 minutes/],
    ['sans duree', vocal(), Number.NaN, /1 seconde a 5 minutes/],
    ['trop lourd', vocal({ contenu: Buffer.concat([WEBM, Buffer.alloc(8 * 1024 * 1024)]) }), 60, /trop long/],
    ['pas du son', vocal({ contenu: Buffer.from('%PDF-1.7'), type: 'audio/webm' }), 5, /illisible/],
  ])('refuse un vocal %s, sans rien ecrire', async (_cas, recu, duree, erreur) => {
    aDeux();
    await expect(envoyerVocal(accueil, 'c-1', recu, duree)).rejects.toThrow(erreur);
    expect(disque.ecrireFichier).not.toHaveBeenCalled();
  });
});

describe('lot M7 : les appels dans la conversation', () => {
  function aDeux() {
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-b', 'st-1'));
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-b', role: 'CAISSIER', structure: { type: 'CLINIQUE' } }]);
    prisma.messageInterne.create.mockImplementation(async ({ data }: { data: { appel: { create: object } } }) => ({
      ...MESSAGE, contenu: '', appel: data.appel.create,
    }));
  }

  it('on appelle un collegue de l equipe, pas le fil d equipe ni un collegue parti', async () => {
    aDeux();
    await expect(preparerAppel(accueil, 'c-1')).resolves.toEqual(expect.objectContaining({ idConversation: 'c-1', idAppele: 'u-b' }));
    prisma.conversation.findUnique.mockResolvedValue(EQUIPE);
    await expect(preparerAppel(accueil, 'c-e')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.conversation.findUnique.mockResolvedValue(A_DEUX);
    prisma.utilisateur.findUnique.mockResolvedValue(collegue('u-b', 'st-autre'));
    await expect(preparerAppel(accueil, 'c-1')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('un appel decroche : sa duree, rien de non lu chez l autre, pas de cloche', async () => {
    aDeux();
    const vue = await tracerAppel(accueil, 'c-1', { video: true, issue: 'TERMINE', duree: 185 });
    expect(prisma.messageInterne.create.mock.calls[0][0].data.appel.create).toEqual({ video: true, issue: 'TERMINE', duree: 185 });
    expect(vue.appel).toEqual({ video: true, issue: 'TERMINE', duree: 185 });
    expect(prisma.participantConversation.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { idConversation_idUtilisateur: { idConversation: 'c-1', idUtilisateur: 'u-b' } },
      update: { luJusquA: MESSAGE.envoyeLe, recuJusquA: MESSAGE.envoyeLe },
    }));
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('un appel manque : la cloche le dit, sans duree', async () => {
    aDeux();
    await tracerAppel(accueil, 'c-1', { video: false, issue: 'MANQUE', duree: 12 });
    expect(prisma.messageInterne.create.mock.calls[0][0].data.appel.create).toEqual({ video: false, issue: 'MANQUE', duree: null });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'u-b', titre: expect.stringMatching(/^Appel audio manque de /), contenu: 'Rappelez depuis la messagerie.',
    }));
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
