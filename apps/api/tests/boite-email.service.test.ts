// La boite de la structure par courriel (messagerie, lot 4, 2026-12-05).
//
// Ce que ce fichier tient :
//   - sans le secret de Brevo, rien n'entre ;
//   - un courriel entre dans la boite de la structure visee, en texte seul,
//     sans ses pieces jointes (leur nombre seulement) ;
//   - pourriel, reponse automatique, envoi de masse, boucle : ecartes ;
//   - l'adresse : proposee a partir du nom, libre, et changee une fois par le
//     responsable seul.
import {
  adresseDepuisNom,
  changerAdresse,
  htmlVersTexte,
  motifDEcart,
  recevoirCourriels,
  secretValide,
  texteDuCourriel,
  verifierAdresse,
  type CourrielEntrant,
} from '../src/services/boite-email.service';
import { courrielsEntrantsSchema } from '../src/validators/api.schemas';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

const SECRET = 'un-secret-de-brevo-assez-long-pour-passer';

jest.mock('../src/config/env', () => ({
  env: { BOITE_DOMAINE: 'boite.exemple.gn', BREVO_ENTRANT_SECRET: 'un-secret-de-brevo-assez-long-pour-passer', FRONTEND_URL: 'https://exemple.gn' },
}));
jest.mock('../src/config/prisma', () => ({
  prisma: {
    structureSante: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    journalAudit: { create: jest.fn() },
  },
}));
jest.mock('../src/services/boite-structure.service', () => ({ deposer: jest.fn(), structureOuverte: jest.fn() }));
jest.mock('../src/services/apparence.service', () => ({ membre: jest.fn(), structureDuMembre: jest.fn(), estResponsable: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { structureSante: { findMany: M; findUnique: M; update: M; updateMany: M }; journalAudit: { create: M } };
};
const boite = jest.requireMock('../src/services/boite-structure.service') as { deposer: M; structureOuverte: M };
const app = jest.requireMock('../src/services/apparence.service') as { membre: M; structureDuMembre: M; estResponsable: M };
const { env } = jest.requireMock('../src/config/env') as { env: Record<string, string | undefined> };

const directeur = { userId: 'u-dir', role: 'ADMIN_STRUCTURE', sessionId: 's' } as JwtPayload;

const COURRIEL: CourrielEntrant = {
  MessageId: '<abc@exemple.org>',
  From: { Name: 'Mariama Bah', Address: 'Mariama@Exemple.org' },
  To: [{ Name: null, Address: 'clinique-du-fleuve@boite.exemple.gn' }],
  Subject: 'Rendez-vous',
  RawTextBody: 'Bonjour, ma fille a de la fievre.\n\n-- \nMariama',
  ExtractedMarkdownMessage: 'Bonjour, ma fille a de la fievre.',
  RawHtmlBody: '<p>Bonjour, ma fille a de la fievre.</p><script>alert(1)</script>',
  SpamScore: 1.2,
  Attachments: [{ Name: 'ordonnance.pdf' }, { Name: 'photo.jpg' }],
  Headers: { 'Message-ID': '<abc@exemple.org>' },
};

beforeEach(() => {
  jest.resetAllMocks();
  env['BOITE_DOMAINE'] = 'boite.exemple.gn';
  env['BREVO_ENTRANT_SECRET'] = SECRET;
  prisma.structureSante.findMany.mockResolvedValue([{ id: 'st-1' }]);
  prisma.journalAudit.create.mockResolvedValue({});
  boite.structureOuverte.mockResolvedValue({ id: 'st-1', nom: 'Clinique du Fleuve', type: 'CLINIQUE', commune: null, email: null });
  boite.deposer.mockResolvedValue(true);
  app.membre.mockResolvedValue({});
  app.structureDuMembre.mockReturnValue('st-1');
  app.estResponsable.mockReturnValue(true);
});

describe('le secret de Brevo', () => {
  it('reconnu seulement s il est configure, assez long, et identique', () => {
    expect(secretValide(SECRET)).toBe(true);
    expect(secretValide(` ${SECRET} `)).toBe(true);
    expect(secretValide('autre-chose')).toBe(false);
    expect(secretValide(undefined)).toBe(false);
    env['BREVO_ENTRANT_SECRET'] = 'court';
    expect(secretValide('court')).toBe(false);
    env['BREVO_ENTRANT_SECRET'] = undefined;
    expect(secretValide('')).toBe(false);
  });
});

describe('recevoir un courriel', () => {
  it('il entre dans la boite de la structure visee, en texte seul, sans ses pieces jointes', async () => {
    await expect(recevoirCourriels([COURRIEL])).resolves.toBe(1);
    expect(prisma.structureSante.findMany.mock.calls[0][0].where).toEqual({
      adresseBoite: { in: ['clinique-du-fleuve'] }, estActive: true, supprimeeLe: null,
    });
    expect(boite.deposer).toHaveBeenCalledWith(expect.objectContaining({ id: 'st-1' }), {
      nom: 'Mariama Bah',
      email: 'mariama@exemple.org',
      sujet: 'Rendez-vous',
      message: 'Bonjour, ma fille a de la fievre.',
      origine: 'EMAIL',
      piecesJointes: 2,
      idMessageEmail: '<abc@exemple.org>',
    }, expect.any(Date));
  });

  it('« Repondre a » du courriel passe avant l expediteur', async () => {
    await recevoirCourriels([{ ...COURRIEL, ReplyTo: { Address: 'famille.bah@exemple.org' } }]);
    expect(boite.deposer.mock.calls[0][1].email).toBe('famille.bah@exemple.org');
  });

  it('une adresse inconnue, ou d un autre domaine : rien n entre', async () => {
    prisma.structureSante.findMany.mockResolvedValue([]);
    await expect(recevoirCourriels([COURRIEL])).resolves.toBe(0);
    await expect(recevoirCourriels([{ ...COURRIEL, To: [{ Address: 'quelquun@ailleurs.org' }] }])).resolves.toBe(0);
    expect(boite.deposer).not.toHaveBeenCalled();
  });

  it('sans domaine configure, la plateforme ne recoit rien', async () => {
    env['BOITE_DOMAINE'] = undefined;
    await expect(recevoirCourriels([COURRIEL])).resolves.toBe(0);
    expect(prisma.structureSante.findMany).not.toHaveBeenCalled();
  });

  it('pourriel, reponse automatique, envoi de masse, boucle : ecartes', () => {
    const d = 'boite.exemple.gn';
    expect(motifDEcart(COURRIEL, d)).toBeNull();
    expect(motifDEcart({ ...COURRIEL, SpamScore: 7.5 }, d)).toBe('pourriel');
    expect(motifDEcart({ ...COURRIEL, SpamScore: undefined, Spam: { Score: 9 } }, d)).toBe('pourriel');
    expect(motifDEcart({ ...COURRIEL, Headers: { 'auto-submitted': 'auto-replied' } }, d)).toBe('reponse automatique');
    expect(motifDEcart({ ...COURRIEL, Headers: { 'Auto-Submitted': 'no' } }, d)).toBeNull();
    expect(motifDEcart({ ...COURRIEL, Headers: { Precedence: 'bulk' } }, d)).toBe('envoi de masse');
    expect(motifDEcart({ ...COURRIEL, From: { Address: 'autre@boite.exemple.gn' } }, d)).toBe('expediteur du domaine de la boite');
    expect(motifDEcart({ ...COURRIEL, From: { Address: 'pas une adresse' } }, d)).toBe('expediteur illisible');
  });

  it('le texte : extrait de Brevo, sinon le texte brut, sinon le HTML sans balises ; borne', () => {
    expect(texteDuCourriel({ ...COURRIEL, ExtractedMarkdownMessage: '' })).toContain('-- \nMariama');
    const html = texteDuCourriel({ RawHtmlBody: '<style>p{}</style><p>Bonjour&nbsp;&amp; merci</p><script>vol()</script>' });
    expect(html).toBe('Bonjour & merci');
    expect(htmlVersTexte('a<br>b')).toBe('a\nb');
    const long = texteDuCourriel({ RawTextBody: 'x'.repeat(5000) });
    expect(long.length).toBeLessThanOrEqual(3000);
    expect(long).toContain('[… message raccourci]');
  });

  it('le format de Brevo est borne, le reste passe sans etre garde', () => {
    expect(courrielsEntrantsSchema.safeParse({ items: [{ ...COURRIEL, Uuid: ['x'], Inconnu: 1 }] }).success).toBe(true);
    expect(courrielsEntrantsSchema.safeParse({ items: 'rien' }).success).toBe(false);
    expect(courrielsEntrantsSchema.safeParse({ items: Array.from({ length: 101 }, () => COURRIEL) }).success).toBe(false);
  });
});

describe('l adresse de la structure', () => {
  it('proposee a partir du nom, sans accents ni espaces ; jamais une adresse reservee', () => {
    expect(adresseDepuisNom('Clinique Sainte-Thérèse de Kaloum')).toBe('clinique-sainte-therese-de-kaloum');
    expect(adresseDepuisNom('  Pharmacie  « La Paix » ')).toBe('pharmacie-la-paix');
    expect(adresseDepuisNom('Contact')).toBe('structure-contact');
  });

  it('la forme est verifiee', () => {
    expect(verifierAdresse(' Clinique-Fleuve ')).toBe('clinique-fleuve');
    for (const mauvaise of ['a', '-fleuve', 'fleuve-', 'fl uve', 'fleuve@x', 'fl--euve', 'x'.repeat(41)]) {
      expect(() => verifierAdresse(mauvaise)).toThrow(ValidationError);
    }
    expect(() => verifierAdresse('postmaster')).toThrow(ValidationError);
  });

  it('le responsable seul la change, et une seule fois', async () => {
    prisma.structureSante.findUnique
      .mockResolvedValueOnce({ nom: 'Clinique du Fleuve', adresseBoite: 'clinique-du-fleuve' })
      .mockResolvedValueOnce({ adresseBoiteModifieeLe: null });
    prisma.structureSante.update.mockResolvedValue({});
    await expect(changerAdresse(directeur, 'fleuve-kaloum')).resolves.toBe('fleuve-kaloum@boite.exemple.gn');
    expect(prisma.structureSante.update).toHaveBeenCalledWith({
      where: { id: 'st-1' }, data: { adresseBoite: 'fleuve-kaloum', adresseBoiteModifieeLe: expect.any(Date) },
    });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'BOITE_STRUCTURE_ADRESSE', metadonnees: { avant: 'clinique-du-fleuve', apres: 'fleuve-kaloum' } }),
    });

    prisma.structureSante.findUnique
      .mockResolvedValueOnce({ nom: 'Clinique du Fleuve', adresseBoite: 'fleuve-kaloum' })
      .mockResolvedValueOnce({ adresseBoiteModifieeLe: new Date() });
    await expect(changerAdresse(directeur, 'autre-nom')).rejects.toBeInstanceOf(ForbiddenError);

    app.estResponsable.mockReturnValue(false);
    await expect(changerAdresse({ ...directeur, role: 'AGENT_ACCUEIL' } as JwtPayload, 'autre-nom')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('une adresse deja prise : refusee', async () => {
    prisma.structureSante.findUnique
      .mockResolvedValueOnce({ nom: 'Clinique du Fleuve', adresseBoite: 'clinique-du-fleuve' })
      .mockResolvedValueOnce({ adresseBoiteModifieeLe: null });
    prisma.structureSante.update.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(changerAdresse(directeur, 'pharmacie-la-paix')).rejects.toBeInstanceOf(ConflictError);
  });

  it('attribuee a la premiere ouverture : la suivante libre si le nom est pris', async () => {
    const { adresseDeLaStructure } = jest.requireActual('../src/services/boite-email.service') as typeof import('../src/services/boite-email.service');
    prisma.structureSante.findUnique.mockResolvedValueOnce({ nom: 'Clinique du Fleuve', adresseBoite: null });
    prisma.structureSante.updateMany
      .mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }))
      .mockResolvedValueOnce({ count: 1 });
    await expect(adresseDeLaStructure('st-1')).resolves.toBe('clinique-du-fleuve-2');
  });
});
