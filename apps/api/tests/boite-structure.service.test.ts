// La boite de la structure (messagerie, lot 3, 2026-12-05).
//
// Ce que ce fichier tient :
//   - le formulaire public : champ piege, structure active, plafond du jour ;
//   - la cloche et le courriel d'alerte ne recopient jamais le texte ;
//   - le courriel d'alerte ne part que si la boite n'avait pas de non-lus ;
//   - la boite : le responsable, ou le metier qui a recu BOITE_STRUCTURE ;
//   - un message d'une autre structure est introuvable ;
//   - la reponse part d'abord par courriel ; sans envoi, rien n'est garde.
import {
  cheminBoite,
  ecrire,
  lire,
  lister,
  PLAFOND_PAR_JOUR,
  repondre,
} from '../src/services/boite-structure.service';
import { env } from '../src/config/env';
import { verifierQr } from '../src/services/qr-public.service';
import { ecrireStructureSchema, repondreMessageStructureSchema } from '../src/validators/api.schemas';
import { JwtPayload } from '../src/types/auth.types';
import { ForbiddenError, NotFoundError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    structureSante: { findFirst: jest.fn(), findUnique: jest.fn() },
    utilisateur: { findMany: jest.fn() },
    messageStructure: { count: jest.fn(), create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    reponseMessageStructure: { create: jest.fn() },
    journalAudit: { create: jest.fn() },
  },
}));
jest.mock('../src/services/apparence.service', () => ({
  membre: jest.fn(),
  structureDuMembre: jest.fn(),
  estResponsable: jest.fn(),
}));
jest.mock('../src/services/metiers.service', () => ({ aLaPermission: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));
jest.mock('../src/services/email.service', () => ({
  envoyerAlerteBoiteStructure: jest.fn(),
  envoyerReponseBoiteStructure: jest.fn(),
}));
jest.mock('../src/services/notifications-structure-lecture', () => ({ reglagesNotificationsDe: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    structureSante: { findFirst: M; findUnique: M };
    utilisateur: { findMany: M };
    messageStructure: { count: M; create: M; findMany: M; findFirst: M; update: M };
    reponseMessageStructure: { create: M };
    journalAudit: { create: M };
  };
};
const app = jest.requireMock('../src/services/apparence.service') as { membre: M; structureDuMembre: M; estResponsable: M };
const { aLaPermission } = jest.requireMock('../src/services/metiers.service') as { aLaPermission: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const courriel = jest.requireMock('../src/services/email.service') as { envoyerAlerteBoiteStructure: M; envoyerReponseBoiteStructure: M };
const { reglagesNotificationsDe } = jest.requireMock('../src/services/notifications-structure-lecture') as { reglagesNotificationsDe: M };

const directeur = { userId: 'u-dir', role: 'ADMIN_STRUCTURE', sessionId: 's' } as JwtPayload;
const accueil = { userId: 'u-acc', role: 'AGENT_ACCUEIL', sessionId: 's' } as JwtPayload;

const STRUCTURE = { id: 'st-1', nom: 'Clinique du Fleuve', type: 'CLINIQUE', commune: 'Kaloum', email: 'contact@fleuve.gn' };
const FORMULAIRE = { nom: '  Mariama Bah ', email: ' Mariama@Exemple.GN ', sujet: 'Rendez-vous', message: 'Ma fille a de la fievre depuis hier soir' };
const MESSAGE = {
  id: 'm-1', nom: 'Mariama Bah', email: 'mariama@exemple.gn', sujet: 'Rendez-vous', message: 'Ma fille a de la fievre depuis hier soir',
  luLe: null, archiveLe: null, creeLe: new Date('2026-12-05T10:00:00Z'), reponses: [],
};

beforeEach(() => {
  jest.resetAllMocks();
  prisma.structureSante.findFirst.mockResolvedValue(STRUCTURE);
  prisma.structureSante.findUnique.mockResolvedValue(STRUCTURE);
  prisma.messageStructure.count.mockResolvedValue(0);
  prisma.messageStructure.create.mockResolvedValue({ id: 'm-1' });
  prisma.messageStructure.findMany.mockResolvedValue([MESSAGE]);
  prisma.messageStructure.findFirst.mockResolvedValue(MESSAGE);
  prisma.messageStructure.update.mockResolvedValue({ ...MESSAGE, luLe: new Date() });
  prisma.reponseMessageStructure.create.mockResolvedValue({ id: 'r-1' });
  prisma.journalAudit.create.mockResolvedValue({});
  prisma.utilisateur.findMany.mockResolvedValue([
    { id: 'u-dir', email: 'directeur@fleuve.gn', role: 'ADMIN_STRUCTURE', idStructure: 'st-1', pharmacienProfile: null },
    { id: 'u-acc', email: 'accueil@fleuve.gn', role: 'AGENT_ACCUEIL', idStructure: 'st-1', pharmacienProfile: null },
  ]);
  courriel.envoyerAlerteBoiteStructure.mockResolvedValue(undefined);
  courriel.envoyerReponseBoiteStructure.mockResolvedValue(undefined);
  app.membre.mockResolvedValue({});
  app.structureDuMembre.mockReturnValue('st-1');
  app.estResponsable.mockReturnValue(false);
  aLaPermission.mockResolvedValue(false);
  reglagesNotificationsDe.mockResolvedValue({ messagesPublic: true, demandesRendezVous: false, ecartsCaisse: false, resumeStock: false });
});

describe('le formulaire public', () => {
  it('un robot pris au champ piege : rien n est enregistre, et rien ne le lui dit', async () => {
    await expect(ecrire('st-1', { ...FORMULAIRE, site: 'http://spam' })).resolves.toBeUndefined();
    expect(prisma.messageStructure.create).not.toHaveBeenCalled();
  });

  it('une structure inactive ou inconnue : introuvable', async () => {
    prisma.structureSante.findFirst.mockResolvedValue(null);
    await expect(ecrire('st-x', FORMULAIRE)).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.structureSante.findFirst.mock.calls[0][0].where).toEqual({ id: 'st-x', estActive: true, supprimeeLe: null });
  });

  it('au-dela du plafond du jour, le message est ecarte sans bruit', async () => {
    prisma.messageStructure.count.mockResolvedValueOnce(PLAFOND_PAR_JOUR).mockResolvedValueOnce(0);
    await expect(ecrire('st-1', FORMULAIRE)).resolves.toBeUndefined();
    expect(prisma.messageStructure.create).not.toHaveBeenCalled();
  });

  it('le message est range, l equipe prevenue ; ni la cloche ni le courriel ne recopient le texte', async () => {
    await ecrire('st-1', FORMULAIRE);
    expect(prisma.messageStructure.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { idStructure: 'st-1', nom: 'Mariama Bah', email: 'mariama@exemple.gn', sujet: 'Rendez-vous', message: 'Ma fille a de la fievre depuis hier soir' },
    }));
    expect(notifierSansBloquer).toHaveBeenCalledTimes(2);
    for (const [n] of notifierSansBloquer.mock.calls) {
      expect(JSON.stringify(n)).not.toContain('fievre');
      expect(n.lienAction).toBe('/hopital/boite');
    }
    // L'adresse de contact de la structure, pas celle de chaque compte.
    expect(courriel.envoyerAlerteBoiteStructure).toHaveBeenCalledTimes(1);
    const [alerte] = courriel.envoyerAlerteBoiteStructure.mock.calls[0];
    expect(alerte.destinataire).toBe('contact@fleuve.gn');
    expect(JSON.stringify(alerte)).not.toContain('fievre');
  });

  it('sans adresse de contact, l alerte va au responsable, pas au delegue', async () => {
    prisma.structureSante.findFirst.mockResolvedValue({ ...STRUCTURE, email: null });
    await ecrire('st-1', FORMULAIRE);
    expect(courriel.envoyerAlerteBoiteStructure.mock.calls.map(([a]) => a.destinataire)).toEqual(['directeur@fleuve.gn']);
  });

  it('l e-mail de contact est l adresse de la boite : l alerte va au responsable, pas dans la boite', async () => {
    const avant = env.BOITE_DOMAINE;
    (env as { BOITE_DOMAINE?: string }).BOITE_DOMAINE = 'boite.fleuve.gn';
    try {
      prisma.structureSante.findFirst.mockResolvedValue({ ...STRUCTURE, email: 'Fleuve@Boite.Fleuve.gn' });
      await ecrire('st-1', FORMULAIRE);
      expect(courriel.envoyerAlerteBoiteStructure.mock.calls.map(([a]) => a.destinataire)).toEqual(['directeur@fleuve.gn']);
    } finally {
      (env as { BOITE_DOMAINE?: string }).BOITE_DOMAINE = avant;
    }
  });

  it('des non-lus attendaient deja : pas de nouveau courriel, la cloche suffit', async () => {
    prisma.messageStructure.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    await ecrire('st-1', FORMULAIRE);
    expect(prisma.messageStructure.create).toHaveBeenCalled();
    expect(courriel.envoyerAlerteBoiteStructure).not.toHaveBeenCalled();
  });

  it('le responsable a coupe l avis par courriel : le message est range, la cloche sonne, pas de courriel', async () => {
    reglagesNotificationsDe.mockResolvedValue({ messagesPublic: false, demandesRendezVous: false, ecartsCaisse: false, resumeStock: false });
    await ecrire('st-1', FORMULAIRE);
    expect(prisma.messageStructure.create).toHaveBeenCalled();
    expect(notifierSansBloquer).toHaveBeenCalled();
    expect(courriel.envoyerAlerteBoiteStructure).not.toHaveBeenCalled();
  });

  it('les champs sont bornes ; le champ piege est admis, un champ inconnu non', () => {
    expect(ecrireStructureSchema.safeParse(FORMULAIRE).success).toBe(true);
    expect(ecrireStructureSchema.safeParse({ ...FORMULAIRE, site: '' }).success).toBe(true);
    expect(ecrireStructureSchema.safeParse({ ...FORMULAIRE, message: 'court' }).success).toBe(false);
    expect(ecrireStructureSchema.safeParse({ ...FORMULAIRE, message: 'x'.repeat(3001) }).success).toBe(false);
    expect(ecrireStructureSchema.safeParse({ ...FORMULAIRE, email: 'pas-une-adresse' }).success).toBe(false);
    expect(ecrireStructureSchema.safeParse({ ...FORMULAIRE, idStructure: 'st-2' }).success).toBe(false);
    expect(repondreMessageStructureSchema.safeParse({ contenu: '   ' }).success).toBe(false);
  });
});

describe('qui tient la boite', () => {
  it('ni le patient, ni le medecin, ni l administration de la plateforme', async () => {
    for (const role of ['PATIENT', 'MEDECIN', 'SUPER_ADMIN', 'TECHNICIEN_LABO']) {
      await expect(lister({ ...directeur, role } as JwtPayload)).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(prisma.messageStructure.findMany).not.toHaveBeenCalled();
  });

  it('l accueil sans la delegation : refuse', async () => {
    await expect(lister(accueil)).rejects.toBeInstanceOf(ForbiddenError);
    expect(aLaPermission).toHaveBeenCalledWith('u-acc', 'AGENT_ACCUEIL', 'BOITE_STRUCTURE');
  });

  it('l accueil avec la delegation : il lit, et l usage va au journal', async () => {
    aLaPermission.mockResolvedValue(true);
    const page = await lister(accueil);
    expect(page.messages).toHaveLength(1);
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'DELEGATION_UTILISEE', idUtilisateur: 'u-acc', metadonnees: { permission: 'BOITE_STRUCTURE' } }),
    });
  });

  it('le responsable lit sa boite, et elle seule', async () => {
    app.estResponsable.mockReturnValue(true);
    const page = await lister(directeur, 'NON_LUS');
    // Sans BOITE_DOMAINE (lot 4), pas d'adresse de courriel.
    expect(page.structure).toEqual({ id: 'st-1', nom: 'Clinique du Fleuve', email: 'contact@fleuve.gn', adresseBoite: null, adresseModifiable: false });
    expect(prisma.messageStructure.findMany.mock.calls[0][0].where).toEqual({ idStructure: 'st-1', luLe: null, archiveLe: null });
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });

  it('un message d une autre structure : introuvable', async () => {
    app.estResponsable.mockReturnValue(true);
    prisma.messageStructure.findFirst.mockResolvedValue(null);
    await expect(lire(directeur, 'm-autre')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.messageStructure.findFirst.mock.calls[0][0].where).toEqual({ id: 'm-autre', idStructure: 'st-1' });
    expect(prisma.messageStructure.update).not.toHaveBeenCalled();
  });
});

describe('repondre', () => {
  beforeEach(() => app.estResponsable.mockReturnValue(true));

  it('la reponse part au visiteur au nom de la structure, puis elle est gardee', async () => {
    await repondre(directeur, 'm-1', '  Venez demain a 9 h, sans rendez-vous.  ');
    expect(courriel.envoyerReponseBoiteStructure).toHaveBeenCalledWith(expect.objectContaining({
      destinataire: 'mariama@exemple.gn',
      nomStructure: 'Clinique du Fleuve',
      reponse: 'Venez demain a 9 h, sans rendez-vous.',
      repondreA: 'contact@fleuve.gn',
    }));
    expect(prisma.reponseMessageStructure.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { idMessage: 'm-1', idAuteur: 'u-dir', contenu: 'Venez demain a 9 h, sans rendez-vous.' },
    }));
    const journal = prisma.journalAudit.create.mock.calls.find(([a]) => a.data.action === 'BOITE_STRUCTURE_REPONSE')![0];
    expect(JSON.stringify(journal)).not.toContain('Venez demain');
  });

  it('le courriel echoue : rien n est garde, l erreur remonte a l equipe', async () => {
    courriel.envoyerReponseBoiteStructure.mockRejectedValue(new Error('expediteur absent'));
    await expect(repondre(directeur, 'm-1', 'Bonjour')).rejects.toThrow('expediteur absent');
    expect(prisma.reponseMessageStructure.create).not.toHaveBeenCalled();
  });
});

describe('les liens', () => {
  it('chaque structure lit sa boite dans son espace', () => {
    expect(cheminBoite('CLINIQUE')).toBe('/hopital/boite');
    expect(cheminBoite('LABORATOIRE')).toBe('/laboratoire/boite');
    expect(cheminBoite('PHARMACIE')).toBe('/pharmacien/boite');
    expect(cheminBoite('ASSURANCE')).toBe('/assureur/boite');
  });

  it('le QR d une structure dit seulement si elle est active', async () => {
    prisma.structureSante.findUnique.mockResolvedValueOnce({ estActive: true, supprimeeLe: null });
    await expect(verifierQr('structure', 'cjstructure00001')).resolves.toEqual({ type: 'structure', reconnu: true, valide: true, statut: null, dateFin: null });
    prisma.structureSante.findUnique.mockResolvedValueOnce({ estActive: false, supprimeeLe: null });
    await expect(verifierQr('structure', 'cjstructure00001')).resolves.toMatchObject({ reconnu: true, valide: false });
    prisma.structureSante.findUnique.mockResolvedValueOnce(null);
    await expect(verifierQr('structure', 'cjstructure00001')).resolves.toMatchObject({ reconnu: false });
  });
});
