// Les textes mis en forme des pages publiques (lot B, 2026-12-13).
import fs from 'fs';
import path from 'path';
import { analyserTexteRiche, erreurTexteSite, estTexteRiche, lienAutorise, liensInterdits, TEXTE_LONG_MAX } from '@baobaoheath/shared-types';
import { publier } from '../src/services/textes-site.service';
import { ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: { texteSite: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn() } },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

describe('quels textes acceptent la mise en forme', () => {
  it('les textes longs des pages publiques', () => {
    for (const cle of [
      'PUBLIC.FAQ.CARE.Q2.ANSWER', 'PUBLIC.FAQ.LEAD', 'PUBLIC.ABOUT.MISSION', 'PUBLIC.ABOUT.V1.TEXT',
      'PUBLIC.SECURITY.C3.TEXT', 'PUBLIC.PROS.E2.TEXT', 'PUBLIC.PROS.JOIN_SUB', 'LANDING.HERO_DESC', 'LANDING.HOW_STEP7_DESC',
      'LANDING.FOOTER_DESC',
    ]) expect([cle, estTexteRiche(cle)]).toEqual([cle, true]);
  });

  it('pas les titres, les boutons ni les ecrans connectes', () => {
    for (const cle of [
      'PUBLIC.FAQ.CARE.Q2.QUESTION', 'PUBLIC.ABOUT.V1.TITLE', 'LANDING.HERO_TITLE_A', 'LANDING.CTA_PRIMARY',
      'PATIENT.RDV.TELE.STOP_TEXTE', 'PUBLIC.PRIVACY.S1.TEXT',
    ]) expect([cle, estTexteRiche(cle)]).toEqual([cle, false]);
  });
});

describe('les liens', () => {
  it('https, e-mail, telephone et pages du site sont acceptes', () => {
    for (const a of ['https://omnicare.gn/aide', 'mailto:contact@omnicare.gn', 'tel:+224620000000', '/faq', '/securite#droits', '/'])
      expect([a, lienAutorise(a)]).toEqual([a, true]);
  });

  it('tout le reste est refuse : javascript, http, autre site deguise', () => {
    for (const a of ['javascript:alert(1)', 'http://omnicare.gn', '//pirate.example', '/\\pirate.example', 'data:text/html,x', 'JAVASCRIPT:x', 'https://a.b/"onclick'])
      expect([a, lienAutorise(a)]).toEqual([a, false]);
    expect(liensInterdits('Voir [ici](javascript:alert(1)) et [là](/faq)')).toEqual(['javascript:alert(1']);
  });
});

describe('la lecture du texte', () => {
  it('un texte simple reste un seul paragraphe, tel quel', () => {
    expect(analyserTexteRiche('Bonjour à tous.')).toEqual([{ type: 'paragraphe', lignes: [[{ texte: 'Bonjour à tous.' }]] }]);
  });

  it('gras, italique, et les deux ensemble', () => {
    expect(analyserTexteRiche('Un *mot* et _un autre_ puis *_les deux_*')).toEqual([{
      type: 'paragraphe',
      lignes: [[
        { texte: 'Un ' }, { texte: 'mot', gras: true }, { texte: ' et ' }, { texte: 'un autre', italique: true },
        { texte: ' puis ' }, { texte: 'les deux', gras: true, italique: true },
      ]],
    }]);
  });

  it('un repere au milieu d un mot ou seul reste du texte', () => {
    expect(analyserTexteRiche('nom_de_fichier, 2*3*4, une * étoile')).toEqual([
      { type: 'paragraphe', lignes: [[{ texte: 'nom_de_fichier, 2*3*4, une * étoile' }]] },
    ]);
  });

  it('titres, listes et paragraphes', () => {
    const blocs = analyserTexteRiche('# Titre\n## Sous-titre\nUne ligne\nsuite\n\n- un\n- deux\n1. premier\n2. second\nFin');
    expect(blocs.map((b) => b.type)).toEqual(['titre', 'titre', 'paragraphe', 'puces', 'numeros', 'paragraphe']);
    expect(blocs[1]).toEqual({ type: 'titre', niveau: 2, contenu: [{ texte: 'Sous-titre' }] });
    expect(blocs[2]).toEqual({ type: 'paragraphe', lignes: [[{ texte: 'Une ligne' }], [{ texte: 'suite' }]] });
    expect(blocs[3]).toEqual({ type: 'puces', elements: [[{ texte: 'un' }], [{ texte: 'deux' }]] });
  });

  it('un lien sur devient un lien ; un lien refuse reste du texte', () => {
    expect(analyserTexteRiche('Lire [la FAQ](/faq) ou [ça](javascript:alert(1))')[0]).toEqual({
      type: 'paragraphe',
      lignes: [[{ texte: 'Lire ' }, { texte: 'la FAQ', lien: '/faq' }, { texte: ' ou ' }, { texte: '[ça](javascript:alert(1)' }, { texte: ')' }]],
    });
  });

  // Les textes d'origine n'ont jamais ete ecrits pour la mise en forme : ils
  // doivent s'afficher exactement comme avant.
  it('chaque texte d origine mis en forme s affiche comme avant, en francais et en anglais', () => {
    const racine = path.join(__dirname, '../../web/src/app/shared/i18n');
    for (const langue of ['fr', 'en']) {
      const textes = JSON.parse(fs.readFileSync(path.join(racine, `${langue}.json`), 'utf-8'));
      const cles: [string, string][] = [];
      const parcourir = (o: Record<string, unknown>, p: string) => {
        for (const [k, v] of Object.entries(o)) {
          const cle = p ? `${p}.${k}` : k;
          if (typeof v === 'string') cles.push([cle, v]); else parcourir(v as Record<string, unknown>, cle);
        }
      };
      parcourir(textes, '');
      const riches = cles.filter(([c]) => estTexteRiche(c));
      expect(riches.length).toBeGreaterThan(30);
      for (const [cle, texte] of riches) {
        expect([langue, cle, analyserTexteRiche(texte)]).toEqual([langue, cle, [{ type: 'paragraphe', lignes: [[{ texte: texte.trim() }]] }]]);
      }
    }
  });
});

describe('publier un texte mis en forme', () => {
  const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { texteSite: { findFirst: jest.Mock; create: jest.Mock } } };

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.texteSite.findFirst.mockResolvedValue(null);
    prisma.texteSite.create.mockImplementation(({ data }) => Promise.resolve({ ...data, id: 't', publieLe: new Date(), publiePar: null }));
  });

  it('un lien non sur est refuse, avec l adresse en cause', async () => {
    const refus = publier('sa-1', { cle: 'PUBLIC.FAQ.CARE.Q2.ANSWER', langue: 'fr', valeur: 'Voir [ici](http://pirate.example).', origine: 'Texte.' });
    await expect(refus).rejects.toBeInstanceOf(ValidationError);
    await expect(publier('sa-1', { cle: 'PUBLIC.FAQ.CARE.Q2.ANSWER', langue: 'fr', valeur: 'Voir [ici](http://pirate.example).', origine: 'Texte.' }))
      .rejects.toThrow('http://pirate.example');
    expect(prisma.texteSite.create).not.toHaveBeenCalled();
  });

  it('un texte mis en forme a la place d un texte long, meme si l origine est courte', async () => {
    const long = `# Titre\n\n${'Une phrase. '.repeat(40)}`;
    expect(erreurTexteSite('Court.', long, true)).toBeNull();
    expect(erreurTexteSite('Court.', long, false)).toEqual({ code: 'TROP_LONG', max: 120 });
    expect(erreurTexteSite('Court.', 'x'.repeat(TEXTE_LONG_MAX + 1), true)).toEqual({ code: 'TROP_LONG', max: TEXTE_LONG_MAX });
    await publier('sa-1', { cle: 'LANDING.CTA_SUB', langue: 'fr', valeur: long, origine: 'Court.' });
    expect(prisma.texteSite.create).toHaveBeenCalled();
  });

  it('ailleurs, les liens ne sont pas lus : la regle des liens ne s y applique pas', () => {
    expect(erreurTexteSite('Envoyer la demande', 'Voir [x](http://a)', false)).toBeNull();
  });
});
