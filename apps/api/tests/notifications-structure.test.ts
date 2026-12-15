// Ce que la structure recoit par courriel (lot B des parametres, 2026-12-15).
import {
  definirNotifications,
  destinatairesDe,
  envoyerResumesStock,
  evenementsPour,
  lireNotifications,
  prevenirEcartCaisse,
  prevenirStructure,
} from '../src/services/notifications-structure.service';
import { notificationsStructureSchema } from '../src/validators/api.schemas';
import { ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    notificationsStructure: { findUnique: jest.fn(), findMany: jest.fn(), upsert: jest.fn(), updateMany: jest.fn() },
    structureSante: { findUnique: jest.fn() },
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    stock: { count: jest.fn(), fields: { seuilAlerte: 'seuilAlerte' } },
    lotStock: { count: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((ops: Promise<unknown>[]) => Promise.all(ops));
  return { prisma };
});
jest.mock('../src/services/email.service', () => ({ envoyerAvisStructure: jest.fn() }));
jest.mock('../src/services/boite-email.service', () => ({
  estAdresseDeBoite: (a: string) => a.endsWith('@boite.test'),
}));
jest.mock('../src/services/apparence.service', () => ({
  membre: jest.fn(),
  structureDuMembre: (m: { idStructure: string | null }) => m.idStructure,
  estResponsable: (m: { role: string; pharmacienProfile?: { roleOfficine: string } | null }) =>
    m.role === 'ADMIN_STRUCTURE' || m.role === 'ASSUREUR' || (m.role === 'PHARMACIEN' && m.pharmacienProfile?.roleOfficine === 'TITULAIRE'),
}));
jest.mock('../src/services/seuils-stock-lecture', () => ({
  seuilsDe: async () => ({ seuilAlerteDefaut: 10, delaiPeremptionJours: 30 }),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    notificationsStructure: { findUnique: M; findMany: M; upsert: M; updateMany: M };
    structureSante: { findUnique: M };
    utilisateur: { findUnique: M; findMany: M };
    stock: { count: M };
    lotStock: { count: M };
    journalAudit: { create: M };
  };
};
const email = jest.requireMock('../src/services/email.service') as { envoyerAvisStructure: M };
const apparence = jest.requireMock('../src/services/apparence.service') as { membre: M };
const ADMIN = { userId: 'adm-1', role: 'ADMIN_STRUCTURE' } as never;

/** Une structure : son type, son adresse de contact, ses reglages. */
function structure(type: string, email: string | null, reglages: Record<string, boolean> | null) {
  prisma.structureSante.findUnique.mockImplementation(({ select }: { select: Record<string, boolean> }) =>
    Promise.resolve(select.email ? { email } : { id: 'st-1', nom: 'Clinique Espoir', type }));
  prisma.notificationsStructure.findUnique.mockResolvedValue(reglages);
}

beforeEach(() => {
  jest.clearAllMocks();
  apparence.membre.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
  prisma.utilisateur.findMany.mockResolvedValue([]);
  email.envoyerAvisStructure.mockResolvedValue(undefined);
});

describe('ce que chaque structure peut recevoir', () => {
  it('selon son type', () => {
    expect(evenementsPour('CLINIQUE')).toEqual(['messagesPublic', 'demandesRendezVous', 'ecartsCaisse']);
    expect(evenementsPour('POSTE')).toEqual(['messagesPublic', 'demandesRendezVous', 'ecartsCaisse']);
    expect(evenementsPour('PHARMACIE')).toEqual(['messagesPublic', 'ecartsCaisse', 'resumeStock']);
    expect(evenementsPour('LABORATOIRE')).toEqual(['messagesPublic']);
    expect(evenementsPour('ASSURANCE')).toEqual(['messagesPublic']);
  });
});

describe('ou partent les avis', () => {
  it('a l adresse de contact de la structure', async () => {
    structure('CLINIQUE', 'contact@espoir.test', null);
    expect(await destinatairesDe('st-1')).toEqual({ adresses: ['contact@espoir.test'], versContact: true });
    expect(prisma.utilisateur.findMany).not.toHaveBeenCalled();
  });

  it('sans contact, ou si c est l adresse de la boite : aux responsables, sans doublon', async () => {
    structure('PHARMACIE', 'officine@boite.test', null);
    prisma.utilisateur.findMany.mockResolvedValue([
      { role: 'PHARMACIEN', email: 'titulaire@x.test', pharmacienProfile: { roleOfficine: 'TITULAIRE' } },
      { role: 'PHARMACIEN', email: 'caissier@x.test', pharmacienProfile: { roleOfficine: 'CAISSIER' } },
      { role: 'PHARMACIEN', email: 'titulaire@x.test', pharmacienProfile: { roleOfficine: 'TITULAIRE' } },
      { role: 'PHARMACIEN', email: null, pharmacienProfile: { roleOfficine: 'TITULAIRE' } },
    ]);
    expect(await destinatairesDe('st-1')).toEqual({ adresses: ['titulaire@x.test'], versContact: false });
  });
});

describe('le responsable choisit', () => {
  it('lit ses choix : sans reglage, le message du public seul', async () => {
    structure('CLINIQUE', 'contact@espoir.test', null);
    expect(await lireNotifications(ADMIN)).toEqual({
      evenements: ['messagesPublic', 'demandesRendezVous', 'ecartsCaisse'],
      valeurs: { messagesPublic: true, demandesRendezVous: false, ecartsCaisse: false, resumeStock: false },
      destinataires: ['contact@espoir.test'],
      versContact: true,
    });
  });

  it('un autre compte de la structure est refuse', async () => {
    apparence.membre.mockResolvedValue({ role: 'PHARMACIEN', idStructure: 'st-1', pharmacienProfile: { roleOfficine: 'CAISSIER' } });
    await expect(lireNotifications({ userId: 'c-1', role: 'PHARMACIEN' } as never)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(definirNotifications({ userId: 'c-1', role: 'PHARMACIEN' } as never, { ecartsCaisse: true })).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.notificationsStructure.upsert).not.toHaveBeenCalled();
  });

  it('enregistre, et le note au journal d audit avec l avant et l apres', async () => {
    structure('CLINIQUE', 'contact@espoir.test', null);
    await definirNotifications(ADMIN, { demandesRendezVous: true, messagesPublic: false });
    const apres = { messagesPublic: false, demandesRendezVous: true, ecartsCaisse: false, resumeStock: false };
    expect(prisma.notificationsStructure.upsert).toHaveBeenCalledWith({
      where: { idStructure: 'st-1' },
      create: { idStructure: 'st-1', ...apres, idModifiePar: 'adm-1' },
      update: { ...apres, idModifiePar: 'adm-1' },
    });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'NOTIFICATIONS_STRUCTURE_MODIFIEES', idRessource: 'st-1',
      metadonnees: { avant: { messagesPublic: true, demandesRendezVous: false, ecartsCaisse: false, resumeStock: false }, apres },
    }) });
  });

  it('refuse ce qui ne concerne pas ce type de structure', async () => {
    structure('LABORATOIRE', null, null);
    await expect(definirNotifications(ADMIN, { resumeStock: true })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.notificationsStructure.upsert).not.toHaveBeenCalled();
  });

  it('rien de change : rien d ecrit', async () => {
    structure('CLINIQUE', null, null);
    await definirNotifications(ADMIN, { messagesPublic: true });
    expect(prisma.notificationsStructure.upsert).not.toHaveBeenCalled();
  });

  it('le schema de la route : pas de champ en trop', () => {
    expect(notificationsStructureSchema.safeParse({ ecartsCaisse: true }).success).toBe(true);
    expect(notificationsStructureSchema.safeParse({ ecartsCaisse: 'oui' }).success).toBe(false);
    expect(notificationsStructureSchema.safeParse({ sms: true }).success).toBe(false);
  });
});

describe('les avis', () => {
  const AVIS = { sujet: 'S', titre: 'T', lignes: ['L'], chemin: '/hopital/demandes', libelleLien: 'Voir' };

  it('ne part pas si le responsable ne l a pas demande', async () => {
    structure('CLINIQUE', 'contact@espoir.test', null);
    expect(await prevenirStructure('st-1', 'demandesRendezVous', AVIS)).toBe(0);
    expect(email.envoyerAvisStructure).not.toHaveBeenCalled();
  });

  it('part a chaque destinataire s il l a demande, avec le lien de l espace', async () => {
    structure('CLINIQUE', 'contact@espoir.test', { messagesPublic: true, demandesRendezVous: true, ecartsCaisse: false, resumeStock: false });
    expect(await prevenirStructure('st-1', 'demandesRendezVous', AVIS)).toBe(1);
    const envoi = email.envoyerAvisStructure.mock.calls[0][0];
    expect(envoi).toMatchObject({ destinataire: 'contact@espoir.test', nomStructure: 'Clinique Espoir', sujet: 'S', lignes: ['L'], libelleLien: 'Voir' });
    expect(envoi.lien).toMatch(/\/hopital\/demandes$/);
  });

  it('un courriel en echec ne fait jamais echouer le geste qui l a cause', async () => {
    structure('CLINIQUE', 'contact@espoir.test', { messagesPublic: true, demandesRendezVous: true, ecartsCaisse: false, resumeStock: false });
    email.envoyerAvisStructure.mockRejectedValue(new Error('SMTP en panne'));
    await expect(prevenirStructure('st-1', 'demandesRendezVous', AVIS)).resolves.toBe(0);
    prisma.notificationsStructure.findUnique.mockRejectedValue(new Error('base indisponible'));
    await expect(prevenirStructure('st-1', 'demandesRendezVous', AVIS)).resolves.toBe(0);
  });

  it('un ecart de caisse : le montant, le caissier, l heure ; jamais le motif', async () => {
    structure('CLINIQUE', 'contact@espoir.test', { messagesPublic: true, demandesRendezVous: false, ecartsCaisse: true, resumeStock: false });
    prisma.utilisateur.findUnique.mockResolvedValue({ prenom: 'Mariama', nom: 'Sow' });
    await prevenirEcartCaisse('st-1', { ecartGnf: -15000, idCaissier: 'c-1', clotureeLe: new Date('2026-12-15T18:05:00Z'), chemin: '/hopital/finances' });
    const { lignes } = email.envoyerAvisStructure.mock.calls[0][0];
    expect(lignes.join(' ')).toContain('Mariama Sow');
    expect(lignes.join(' ')).toContain('18:05');
    expect(lignes.join(' ')).toContain('15 000 GNF en moins');
  });

  it('pas d ecart : pas d avis', async () => {
    expect(await prevenirEcartCaisse('st-1', { ecartGnf: 0, idCaissier: 'c-1', clotureeLe: new Date(), chemin: '/x' })).toBe(0);
    expect(prisma.notificationsStructure.findUnique).not.toHaveBeenCalled();
  });
});

describe('le resume du stock, chaque matin', () => {
  const MATIN = new Date('2026-12-15T07:10:00Z');

  beforeEach(() => {
    structure('PHARMACIE', 'officine@x.test', { messagesPublic: true, demandesRendezVous: false, ecartsCaisse: false, resumeStock: true });
    prisma.notificationsStructure.findMany.mockResolvedValue([{ idStructure: 'st-1' }]);
    prisma.notificationsStructure.updateMany.mockResolvedValue({ count: 1 });
    prisma.stock.count.mockResolvedValue(3);
    prisma.lotStock.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
  });

  it('avant 7 h, rien', async () => {
    expect(await envoyerResumesStock(new Date('2026-12-15T06:59:00Z'))).toEqual({ examinees: 0, envoyes: 0 });
    expect(prisma.notificationsStructure.findMany).not.toHaveBeenCalled();
  });

  it('a partir de 7 h : les pharmacies qui l ont demande et ne l ont pas encore recu aujourd hui', async () => {
    expect(await envoyerResumesStock(MATIN)).toEqual({ examinees: 1, envoyes: 1 });
    const { where } = prisma.notificationsStructure.findMany.mock.calls[0][0];
    expect(where.resumeStock).toBe(true);
    expect(where.structure).toEqual({ type: 'PHARMACIE', estActive: true, supprimeeLe: null });
    expect(where.OR[1].resumeStockEnvoyeLe.lt).toEqual(new Date('2026-12-15T00:00:00Z'));
    const { lignes } = email.envoyerAvisStructure.mock.calls[0][0];
    expect(lignes).toEqual([
      "3 produit(s) au seuil d'alerte ou en dessous.",
      '1 lot(s) périmé(s), à retirer des rayons.',
      '2 lot(s) qui se périment dans moins de 30 jours.',
    ]);
  });

  it('un autre serveur l a deja pris : pas de second envoi', async () => {
    prisma.notificationsStructure.updateMany.mockResolvedValue({ count: 0 });
    expect(await envoyerResumesStock(MATIN)).toEqual({ examinees: 1, envoyes: 0 });
    expect(email.envoyerAvisStructure).not.toHaveBeenCalled();
  });

  it('rien a signaler : rien n est envoye', async () => {
    prisma.stock.count.mockResolvedValue(0);
    prisma.lotStock.count.mockReset().mockResolvedValue(0);
    expect(await envoyerResumesStock(MATIN)).toEqual({ examinees: 1, envoyes: 0 });
    expect(email.envoyerAvisStructure).not.toHaveBeenCalled();
  });
});
