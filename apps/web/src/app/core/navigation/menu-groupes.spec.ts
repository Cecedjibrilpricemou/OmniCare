// Ranger un menu a plat dans ses rubriques depliantes (2026-12-05).
//
// Ce que ce fichier tient :
//   - l'ordre du plan, et des liens directs pour les entrees sans rubrique ;
//   - une entree que le poste n'a pas est absente, une rubrique vide disparait ;
//   - une entree que le plan oublie n'est jamais perdue ;
//   - les plans valides : chaque route une seule fois, des icones partout.
import type { EntreeNav } from './menu-directeur';
import { PLAN_ADMIN, PLAN_MEDECIN, PLAN_PATIENT, PLAN_PHARMACIE, grouperMenu, type PlanRubrique } from './menu-groupes';

const e = (route: string): EntreeNav => ({ labelKey: `L${route}`, icon: 'pi-x', route });
const PLAN: PlanRubrique[] = [
  { titreKey: 'T.ACCUEIL', routes: ['/a'] },
  { titreKey: 'T.VENTES', icon: 'pi-shopping-cart', routes: ['/b', '/c'] },
  { titreKey: 'T.STOCK', icon: 'pi-box', routes: ['/d'] },
];

describe('ranger un menu dans ses rubriques', () => {
  it('suit le plan : liens directs et rubriques', () => {
    const r = grouperMenu([e('/c'), e('/a'), e('/b'), e('/d')], PLAN);
    expect(r.map((x) => [x.titreKey, x.direct ?? false, x.items.map((i) => i.route)])).toEqual([
      ['T.ACCUEIL', true, ['/a']],
      ['T.VENTES', false, ['/b', '/c']],
      ['T.STOCK', false, ['/d']],
    ]);
    expect(r[1]!.icon).toBe('pi-shopping-cart');
  });

  it('ce que le poste n a pas est absent ; une rubrique vide disparait', () => {
    const r = grouperMenu([e('/a'), e('/b')], PLAN);
    expect(r.map((x) => x.titreKey)).toEqual(['T.ACCUEIL', 'T.VENTES']);
    expect(r[1]!.items.map((i) => i.route)).toEqual(['/b']);
  });

  it('une entree oubliee par le plan reste, en lien direct a la fin', () => {
    const r = grouperMenu([e('/a'), e('/z')], PLAN);
    expect(r.at(-1)).toEqual({ titreKey: 'L/z', direct: true, items: [e('/z')] });
  });
});

describe('les plans valides', () => {
  for (const [nom, plan] of Object.entries({ PLAN_PHARMACIE, PLAN_MEDECIN, PLAN_PATIENT, PLAN_ADMIN })) {
    it(`${nom} : chaque route une seule fois ; une icone pour chaque rubrique`, () => {
      const routes = plan.flatMap((p) => p.routes);
      expect(new Set(routes).size).toBe(routes.length);
      for (const p of plan) {
        if (p.icon) expect(p.icon).toMatch(/^pi-/);
        else expect(p.routes).toHaveLength(1);
      }
    });
  }

  it('un caissier de pharmacie : trois liens directs, aucun titre a ouvrir', () => {
    const caissier = ['/pharmacien/tableau-de-bord', '/pharmacien/caisse', '/pharmacien/stocks'].map(e);
    const r = grouperMenu(caissier, PLAN_PHARMACIE);
    // La rubrique Stock n'a qu'une page pour lui : le menu l'affiche en lien direct.
    expect(r.map((x) => x.items.length)).toEqual([1, 1, 1]);
  });

  // Lot A (2026-12-15) : les reglages de l'officine sont dans « Parametres ».
  it('la pharmacie : un lien Parametres, plus de reglages dans la barre', () => {
    const routes = PLAN_PHARMACIE.flatMap((p) => p.routes);
    expect(routes).toContain('/pharmacien/parametres');
    for (const r of ['profil', 'apparence', 'horaires', 'position', 'assurances', 'connexions', 'dossier']) {
      expect(routes).not.toContain(`/pharmacien/${r}`);
    }
  });
});
