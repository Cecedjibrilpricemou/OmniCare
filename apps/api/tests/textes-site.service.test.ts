// Les textes des ecrans, changes par le super-admin (2026-12-12).
import { erreurTexteSite, longueurMaxTexteSite, valeursDuTexte, TEXTE_COURT_MAX, TEXTE_LONG_MAX } from '@baobaoheath/shared-types';
import { historique, publier, textesEnService, versionsEnService } from '../src/services/textes-site.service';
import { publierTexteSiteSchema } from '../src/validators/api.schemas';
import { Prisma } from '../src/config/generated/client/client';
import { ConflictError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: { texteSite: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn() } },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { texteSite: { findMany: M; findFirst: M; create: M } };
};

const ORIGINE_LONGUE = "La téléconsultation n'est pas actuellement disponible sur la plateforme. Les rendez-vous suivent les modalités convenues.";

function ligne(extra: Record<string, unknown> = {}) {
  return {
    id: 't1', cle: 'PUBLIC.FAQ.Q', langue: 'fr', version: 1, valeur: 'Oui.', origine: ORIGINE_LONGUE,
    publieLe: new Date('2026-12-12T10:00:00Z'), idPubliePar: 'sa-1', publiePar: { prenom: 'Awa', nom: 'Camara' },
    ...extra,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  prisma.texteSite.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => Promise.resolve(ligne(data)));
});

describe('les regles d un texte (partagees avec l ecran)', () => {
  it('un texte vide ou fait d espaces est refuse', () => {
    expect(erreurTexteSite('Envoyer', '   ')).toEqual({ code: 'VIDE' });
  });

  it('une balise est refusee : le texte reste du texte simple', () => {
    expect(erreurTexteSite('Envoyer', '<b>Envoyer</b>')).toEqual({ code: 'BALISE' });
    expect(erreurTexteSite('Envoyer', 'Envoyer <script>')).toEqual({ code: 'BALISE' });
    expect(erreurTexteSite('Envoyer', 'moins de <5 ans')).toBeNull();
  });

  it('un texte court reste court, un texte long a plus de place', () => {
    expect(longueurMaxTexteSite('Envoyer')).toBe(TEXTE_COURT_MAX);
    expect(longueurMaxTexteSite(ORIGINE_LONGUE)).toBe(TEXTE_LONG_MAX);
    expect(erreurTexteSite('Envoyer', 'x'.repeat(TEXTE_COURT_MAX + 1))).toEqual({ code: 'TROP_LONG', max: TEXTE_COURT_MAX });
    expect(erreurTexteSite(ORIGINE_LONGUE, 'x'.repeat(1000))).toBeNull();
  });

  it('une valeur du texte d origine ne peut pas disparaitre', () => {
    expect(valeursDuTexte('Appeler le {{numero}} ou {{ numero }}')).toEqual(['numero']);
    expect(erreurTexteSite('Appeler le {{numero}}', 'Appeler les urgences')).toEqual({ code: 'VALEUR_MANQUANTE', valeurs: ['numero'] });
    expect(erreurTexteSite('Appeler le {{numero}}', 'Appelez le {{ numero }}')).toBeNull();
  });

  it('une valeur inconnue est refusee : elle s afficherait telle quelle', () => {
    expect(erreurTexteSite('Appeler le {{numero}}', 'Appeler {{nom}} au {{numero}}')).toEqual({ code: 'VALEUR_INCONNUE', valeurs: ['nom'] });
  });
});

describe('les textes en service', () => {
  it('la derniere version de chaque texte, sans ceux remis a l origine', async () => {
    prisma.texteSite.findMany.mockResolvedValue([
      { cle: 'A.B', langue: 'fr', valeur: 'Bonjour' },
      { cle: 'A.B', langue: 'en', valeur: null },
      { cle: 'A.C', langue: 'en', valeur: 'Hello' },
    ]);
    expect(await textesEnService()).toEqual({ fr: { 'A.B': 'Bonjour' }, en: { 'A.C': 'Hello' } });
    expect(prisma.texteSite.findMany).toHaveBeenCalledWith(expect.objectContaining({ distinct: ['cle', 'langue'] }));
  });

  it('pour l ecran du super-admin : la version en service, avec son auteur', async () => {
    prisma.texteSite.findMany.mockResolvedValue([ligne()]);
    expect(await versionsEnService()).toEqual([{
      cle: 'PUBLIC.FAQ.Q', langue: 'fr', version: 1, valeur: 'Oui.', origine: ORIGINE_LONGUE,
      publieLe: '2026-12-12T10:00:00.000Z', publiePar: 'Awa Camara',
    }]);
  });

  it('l historique d un texte, la plus recente d abord ; un compte disparu ne casse rien', async () => {
    prisma.texteSite.findMany.mockResolvedValue([ligne({ version: 2, publiePar: null }), ligne()]);
    const h = await historique('PUBLIC.FAQ.Q', 'fr');
    expect(h.map((v) => [v.version, v.publiePar])).toEqual([[2, null], [1, 'Awa Camara']]);
    expect(prisma.texteSite.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { cle: 'PUBLIC.FAQ.Q', langue: 'fr' }, orderBy: { version: 'desc' },
    }));
  });

  it('l historique refuse un nom ou une langue invalides', async () => {
    await expect(historique('faq', 'fr')).rejects.toBeInstanceOf(ValidationError);
    await expect(historique('PUBLIC.FAQ.Q', 'de')).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.texteSite.findMany).not.toHaveBeenCalled();
  });
});

describe('publier un texte', () => {
  const dto = { cle: 'PUBLIC.FAQ.Q', langue: 'fr' as const, valeur: '  Oui, si votre établissement la propose.  ', origine: ORIGINE_LONGUE };

  it('la premiere publication est la version 1, le texte nettoye des espaces', async () => {
    prisma.texteSite.findFirst.mockResolvedValue(null);
    const v = await publier('sa-1', dto);
    expect(prisma.texteSite.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { cle: 'PUBLIC.FAQ.Q', langue: 'fr', version: 1, valeur: 'Oui, si votre établissement la propose.', origine: ORIGINE_LONGUE, idPubliePar: 'sa-1' },
    }));
    expect(v.version).toBe(1);
  });

  it('une nouvelle publication ajoute une version : rien ne s efface', async () => {
    prisma.texteSite.findFirst.mockResolvedValue({ version: 3, valeur: 'Ancien' });
    await publier('sa-1', dto);
    expect(prisma.texteSite.create.mock.calls[0][0].data.version).toBe(4);
  });

  it('remettre le texte d origine, c est publier une version sans valeur', async () => {
    prisma.texteSite.findFirst.mockResolvedValue({ version: 2, valeur: 'Ancien' });
    await publier('sa-1', { ...dto, valeur: null });
    expect(prisma.texteSite.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ version: 3, valeur: null }));
  });

  it('remettre un texte deja d origine, ou republier le meme texte, est refuse', async () => {
    prisma.texteSite.findFirst.mockResolvedValue(null);
    await expect(publier('sa-1', { ...dto, valeur: null })).rejects.toBeInstanceOf(ValidationError);
    prisma.texteSite.findFirst.mockResolvedValue({ version: 1, valeur: 'Oui, si votre établissement la propose.' });
    await expect(publier('sa-1', dto)).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.texteSite.create).not.toHaveBeenCalled();
  });

  it('un texte qui perd {{numero}} est refuse avec un message clair, sans rien ecrire', async () => {
    const refus = publier('sa-1', { cle: 'PATIENT.RDV.TELE.STOP_APPELER', langue: 'fr', valeur: 'Appeler', origine: 'Appeler le {{numero}}' });
    await expect(refus).rejects.toThrow('Gardez {{numero}}');
    expect(prisma.texteSite.findFirst).not.toHaveBeenCalled();
    expect(prisma.texteSite.create).not.toHaveBeenCalled();
  });

  it('un nom de texte invalide est refuse', async () => {
    await expect(publier('sa-1', { ...dto, cle: '../../etc' })).rejects.toBeInstanceOf(ValidationError);
    await expect(publier('sa-1', { ...dto, origine: '  ' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('deux publications au meme instant : la seconde doit recharger', async () => {
    prisma.texteSite.findFirst.mockResolvedValue(null);
    prisma.texteSite.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'x' }));
    await expect(publier('sa-1', dto)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('le schema de publication', () => {
  it('accepte une valeur ou null, refuse une autre langue', () => {
    expect(publierTexteSiteSchema.safeParse({ cle: 'A.B', langue: 'fr', valeur: null, origine: 'x' }).success).toBe(true);
    expect(publierTexteSiteSchema.safeParse({ cle: 'A.B', langue: 'de', valeur: 'y', origine: 'x' }).success).toBe(false);
    expect(publierTexteSiteSchema.safeParse({ cle: 'A.B', langue: 'fr', origine: 'x' }).success).toBe(false);
  });
});
