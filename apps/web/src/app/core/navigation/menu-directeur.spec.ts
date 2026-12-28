// Le directeur, dans l'espace de son etablissement : son menu, et ses
// anciennes adresses.
import type { TypeStructure } from '@baobaoheath/shared-types';
import { accueilDuDirecteur, espaceDuDirecteur, rubriquesDirecteur, traduireAncienneAdresse } from './menu-directeur';
import { entreesParametres, parametresDirecteur } from './parametres-structure';

const titres = (type: TypeStructure | null, hosp = false) => rubriquesDirecteur(type, hosp).map((r) => r.titreKey.split('_').pop());
/** Les routes de la barre de gauche. */
const menu = (type: TypeStructure | null, hosp = false) => rubriquesDirecteur(type, hosp).flatMap((r) => r.items.map((i) => i.route));
/** Lot A (2026-12-15) : les routes des cartes de la page Parametres. */
const param = (type: TypeStructure | null, hosp = false) => entreesParametres(parametresDirecteur(type, hosp)).map((i) => i.route);
/** Tout ce que le directeur peut ouvrir : la barre et les Parametres. */
const routes = (type: TypeStructure | null, hosp = false) => [...menu(type, hosp), ...param(type, hosp)];

describe('l espace du directeur', () => {
  // Comme le titulaire en pharmacie : l'espace de son personnel, pas une
  // interface a part.
  it('un laboratoire : /laboratoire ; tout etablissement qui recoit : /hopital', () => {
    expect(espaceDuDirecteur('LABORATOIRE')).toBe('/laboratoire');
    for (const t of ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'] as TypeStructure[]) {
      expect(espaceDuDirecteur(t)).toBe('/hopital');
    }
    expect(accueilDuDirecteur('CHU')).toBe('/hopital/pilotage');
    expect(accueilDuDirecteur('LABORATOIRE')).toBe('/laboratoire/pilotage');
  });

  it('aucune entree du menu ne mene a l ancienne interface', () => {
    for (const t of ['POSTE', 'CENTRE', 'CHU', 'CLINIQUE', 'LABORATOIRE', null] as (TypeStructure | null)[]) {
      expect(routes(t, true).filter((r) => r.startsWith('/admin-structure'))).toEqual([]);
    }
  });
});

describe('le menu du directeur', () => {
  it('un CHU : toutes les rubriques, dans /hopital', () => {
    expect(titres('CHU', true)).toEqual(['PILOTAGE', 'MESSAGERIE.NAV', 'STRUCTURE.NAV', 'ARGENT', 'ACCUEIL', 'HOSPITALISATION', 'LABO', 'PHARMACIE', 'EQUIPE', 'PARAMETRES.NAV']);
    const r = routes('CHU', true);
    for (const attendu of [
      '/hopital/pilotage', '/hopital/admission', '/hopital/episodes', '/hopital/presences',
      '/hopital/laboratoire/demandes', '/hopital/laboratoire/plateau-technique',
      '/hopital/agents', '/hopital/acces-urgence', '/hopital/services', '/hopital/pharmacies', '/hopital/assurances',
      '/hopital/identites', '/hopital/profil', '/hopital/dossier', '/hopital/apparence',
    ]) expect(r).toContain(attendu);
  });

  it('une clinique et un centre ont aussi accueil et laboratoire ; un centre sans pharmacies', () => {
    expect(titres('CLINIQUE', true)).toContain('LABO');
    expect(titres('CENTRE')).toEqual(['PILOTAGE', 'MESSAGERIE.NAV', 'STRUCTURE.NAV', 'ARGENT', 'ACCUEIL', 'HOSPITALISATION', 'LABO', 'STOCK', 'EQUIPE', 'PARAMETRES.NAV']);
    expect(routes('CENTRE')).not.toContain('/hopital/pharmacies');
    // 2026-12-16 : il hospitalise, donc il a le stock des soins.
    expect(routes('CENTRE')).toContain('/hopital/stock');
  });

  it('un poste de sante : l accueil, pas de laboratoire ni de services', () => {
    expect(titres('POSTE')).toEqual(['PILOTAGE', 'MESSAGERIE.NAV', 'STRUCTURE.NAV', 'ARGENT', 'ACCUEIL', 'EQUIPE', 'PARAMETRES.NAV']);
    expect(routes('POSTE')).not.toContain('/hopital/services');
  });

  it('un laboratoire : ses ecrans, dans /laboratoire, sans accueil, ni identites, ni conseilles', () => {
    // A1a (2026-12-16) : sa caisse, en lien direct.
    expect(titres('LABORATOIRE')).toEqual(['PILOTAGE', 'MESSAGERIE.NAV', 'STRUCTURE.NAV', 'CAISSE', 'LABO', 'EQUIPE', 'PARAMETRES.NAV']);
    const r = routes('LABORATOIRE');
    for (const attendu of ['/laboratoire/pilotage', '/laboratoire/caisse', '/laboratoire/demandes', '/laboratoire/agents', '/laboratoire/acces-urgence', '/laboratoire/dossier', '/laboratoire/apparence']) {
      expect(r).toContain(attendu);
    }
    expect(r.some((x) => x.startsWith('/hopital'))).toBe(false);
    expect(r).not.toContain('/laboratoire/conseillees');
    expect(r).not.toContain('/laboratoire/services');
  });

  it('tant que la structure n est pas connue : l essentiel', () => {
    expect(titres(null)).toEqual(['PILOTAGE', 'MESSAGERIE.NAV', 'STRUCTURE.NAV', 'ACCUEIL', 'EQUIPE', 'PARAMETRES.NAV']);
  });

  // Tout, sauf le soin. Lot T2 : l'onglet « Teleconsultations » de l'accueil
  // n'est pas du soin : le responsable y accepte ou refuse les demandes en
  // ligne, comme il oriente les demandes au cabinet.
  it('aucune entree ne mene au soin', () => {
    for (const type of ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'LABORATOIRE'] as TypeStructure[]) {
      expect(routes(type, true)
        .filter((r) => r !== '/hopital/teleconsultations')
        // Lot T7 : les reglages de la consultation en ligne, pas un soin.
        .filter((r) => !r.endsWith('/teleconsultation'))
        .filter((r) => /consultation|ordonnance|resultat|dossier-medical|medecin|alertes/.test(r))).toEqual([]);
    }
  });

  it('chaque route n apparait qu une fois', () => {
    const r = routes('CHU', true);
    expect(new Set(r).size).toBe(r.length);
  });
});

describe('les anciennes adresses de l administration', () => {
  it('menent a l ecran equivalent de l espace', () => {
    expect(traduireAncienneAdresse('/admin-structure', 'CHU')).toBe('/hopital/pilotage');
    expect(traduireAncienneAdresse('/admin-structure/dashboard', 'CHU')).toBe('/hopital/pilotage');
    expect(traduireAncienneAdresse('/admin-structure/agents', 'CHU')).toBe('/hopital/agents');
    expect(traduireAncienneAdresse('/admin-structure/accueil/episodes/ep-1', 'CHU')).toBe('/hopital/episodes/ep-1');
    expect(traduireAncienneAdresse('/admin-structure/laboratoire/demandes/d-1', 'CHU')).toBe('/hopital/laboratoire/demandes/d-1');
  });

  it('pour un laboratoire, son espace ; la requete est gardee', () => {
    expect(traduireAncienneAdresse('/admin-structure/dashboard', 'LABORATOIRE')).toBe('/laboratoire/pilotage');
    expect(traduireAncienneAdresse('/admin-structure/laboratoire/demandes', 'LABORATOIRE')).toBe('/laboratoire/demandes');
    expect(traduireAncienneAdresse('/admin-structure/dossier?piece=x', 'LABORATOIRE')).toBe('/laboratoire/dossier?piece=x');
  });

  it('tout etablissement de soins pose ses horaires et sa position pour la carte publique', () => {
    expect(routes('CLINIQUE')).toEqual(expect.arrayContaining(['/hopital/horaires', '/hopital/position']));
    expect(routes('LABORATOIRE')).toEqual(expect.arrayContaining(['/laboratoire/horaires', '/laboratoire/position']));
    expect(routes('CHU', true)).toEqual(expect.arrayContaining(['/hopital/horaires', '/hopital/position']));
    expect(routes('POSTE')).toEqual(expect.arrayContaining(['/hopital/horaires', '/hopital/position']));
  });

  it('un etablissement qui recoit des patients fixe ses prix ; pas un laboratoire', () => {
    expect(routes('CLINIQUE')).toContain('/hopital/tarifs');
    expect(routes('CHU', true)).toContain('/hopital/tarifs');
    expect(routes('LABORATOIRE').some((r) => r.endsWith('/tarifs'))).toBe(false);
  });

  it('le plan des lits, sous l hospitalisation, la ou il y a des chambres', () => {
    expect(routes('CLINIQUE')).toContain('/hopital/plan-lits');
    expect(routes('POSTE')).not.toContain('/hopital/plan-lits');
  });

  it('ses propres metiers, la ou l on accueille des patients', () => {
    expect(routes('CLINIQUE')).toContain('/hopital/metiers');
    expect(routes('POSTE')).toContain('/hopital/metiers');
    expect(routes('LABORATOIRE').some((r) => r.endsWith('/metiers'))).toBe(false);
  });

  it('ses chambres et leurs lits : la ou il y a des services', () => {
    expect(routes('CLINIQUE')).toContain('/hopital/chambres');
    expect(routes('CHU', true)).toContain('/hopital/chambres');
    expect(routes('POSTE').some((r) => r.endsWith('/chambres'))).toBe(false);
    expect(routes('LABORATOIRE').some((r) => r.endsWith('/chambres'))).toBe(false);
  });

  it('il voit l argent de son etablissement, dans sa rubrique ; pas un laboratoire', () => {
    expect(routes('CLINIQUE')).toContain('/hopital/finances');
    expect(routes('POSTE')).toContain('/hopital/finances');
    expect(routes('LABORATOIRE').some((r) => r.endsWith('/finances'))).toBe(false);
    expect(rubriquesDirecteur('CLINIQUE', false).find((r) => r.titreKey.endsWith('_ARGENT'))!.items.map((i) => i.route)).toEqual(['/hopital/finances']);
  });
});

// Le menu depliant, valide le 2026-12-05.
describe('les rubriques depliantes du directeur', () => {
  const contenu = (type: TypeStructure, hosp: boolean) => Object.fromEntries(
    rubriquesDirecteur(type, hosp).map((r) => [r.titreKey.replace('ADMIN_STRUCTURE.NAV_RUBRIQUE_', ''), r.items.map((i) => i.route.split('/').pop())]),
  );

  it('une clinique hospitaliere : le regroupement valide', () => {
    expect(contenu('CLINIQUE', true)).toEqual({
      PILOTAGE: ['pilotage'],
      'MESSAGERIE.NAV': ['messagerie'],
      'BOITE_STRUCTURE.NAV': ['boite'],
      ARGENT: ['finances'],
      ACCUEIL: ['tableau-de-bord', 'admission', 'demandes', 'teleconsultations', 'presences', 'episodes', 'identites'],
      HOSPITALISATION: ['plan-lits', 'hospitalisations'],
      LABO: ['tableau-de-bord', 'demandes'],
      PHARMACIE: ['pharmacies', 'stock'],
      EQUIPE: ['agents'],
      'PARAMETRES.NAV': ['parametres'],
    });
  });

  it('les liens directs : tableau de bord, messagerie, boite, argent, equipe, parametres ; les autres rubriques ont leur icone', () => {
    const DIRECTS = ['PILOTAGE', 'MESSAGERIE.NAV', 'STRUCTURE.NAV', 'ARGENT', 'CAISSE', 'STOCK', 'EQUIPE', 'PARAMETRES.NAV'];
    for (const type of ['POSTE', 'CENTRE', 'CHU', 'CLINIQUE', 'LABORATOIRE'] as TypeStructure[]) {
      const rubriques = rubriquesDirecteur(type, type !== 'CENTRE');
      const [pilotage, messagerie, boite] = rubriques;
      expect(boite!.items.map((i) => i.route)).toEqual([`${espaceDuDirecteur(type)}/boite`]);
      expect(pilotage!.items).toHaveLength(1);
      expect(messagerie!.items.map((i) => i.route)).toEqual([`${espaceDuDirecteur(type)}/messagerie`]);
      for (const r of rubriques) {
        if (DIRECTS.includes(r.titreKey.split('_').pop()!)) {
          expect(r.direct, r.titreKey).toBe(true);
          expect(r.items).toHaveLength(1);
        } else {
          expect(r.icon, r.titreKey).toMatch(/^pi-/);
          expect(r.direct).toBeFalsy();
          expect(r.items.length).toBeGreaterThan(0);
        }
      }
      // Les Parametres ferment le menu.
      expect(rubriques.at(-1)!.items.map((i) => i.route)).toEqual([`${espaceDuDirecteur(type)}/parametres`]);
    }
  });
});

// Lot A (2026-12-15) : ce qui se regle une fois quitte la barre pour la page Parametres.
describe('les parametres du directeur', () => {
  const groupes = (type: TypeStructure | null, hosp = false) => parametresDirecteur(type, hosp).map((g) => g.id);
  const cartes = (type: TypeStructure, hosp: boolean) => Object.fromEntries(
    parametresDirecteur(type, hosp).map((g) => [g.id, g.cartes.map((c) => c.route.split('/').pop())]),
  );

  it('une clinique hospitaliere : les cartes rangees par theme', () => {
    expect(cartes('CLINIQUE', true)).toEqual({
      IDENTITE: ['profil', 'apparence', 'entete'],
      NOTIFICATIONS: ['notifications'],
      PUBLIC: ['horaires', 'position', 'conseillees'],
      ORGANISATION: ['equipes', 'services', 'metiers', 'chambres'],
      ARGENT: ['tarifs', 'regles-caisse', 'argent', 'assurances'],
      EN_LIGNE: ['teleconsultation'],
      LABO: ['plateau-technique'],
      SECURITE: ['connexions', 'appareils', 'acces-urgence'],
      DONNEES: ['export'],
      DOSSIER: ['dossier'],
    });
  });

  // 2026-12-28 : pas de carte tant que le super admin ne l'a pas active.
  it('la securite de connexion du personnel : seulement quand la plateforme l a activee', () => {
    const securite = (dispo: boolean) => parametresDirecteur('CLINIQUE', true, dispo)
      .find((g) => g.id === 'SECURITE')!.cartes.map((c) => c.route);
    expect(securite(false)).not.toContain('/hopital/securite-connexion');
    expect(securite(true)).toContain('/hopital/securite-connexion');
    expect(parametresDirecteur('LABORATOIRE', false, true).find((g) => g.id === 'SECURITE')!.cartes.map((c) => c.route))
      .toContain('/laboratoire/securite-connexion');
  });

  it('un laboratoire : ses regles de caisse, sans tarifs, ni consultation en ligne, ni conseilles', () => {
    expect(groupes('LABORATOIRE')).toEqual(['IDENTITE', 'NOTIFICATIONS', 'PUBLIC', 'ARGENT', 'LABO', 'SECURITE', 'DONNEES', 'DOSSIER']);
    // A1a (2026-12-16) : il regle sa caisse ; ses prix sont ceux du plateau.
    expect(param('LABORATOIRE')).toContain('/laboratoire/regles-caisse');
    expect(param('LABORATOIRE')).toEqual(expect.arrayContaining(['/laboratoire/plateau-technique', '/laboratoire/horaires', '/laboratoire/position', '/laboratoire/entete']));
    expect(param('LABORATOIRE').some((r) => r.startsWith('/hopital'))).toBe(false);
  });

  it('un poste de sante : ses heures d equipes et ses prix, ni services ni chambres', () => {
    expect(param('POSTE')).toEqual(expect.arrayContaining(['/hopital/equipes', '/hopital/tarifs', '/hopital/regles-caisse', '/hopital/metiers']));
    expect(param('POSTE')).not.toContain('/hopital/services');
    expect(param('POSTE')).not.toContain('/hopital/chambres');
    // 2026-12-26 : ses conventions d'assurance, comme un hopital.
    expect(param('POSTE')).toContain('/hopital/assurances');
  });

  it('tant que la structure n est pas connue : l essentiel', () => {
    expect(groupes(null)).toEqual(['IDENTITE', 'NOTIFICATIONS', 'PUBLIC', 'SECURITE', 'DONNEES', 'DOSSIER']);
  });

  it('aucun reglage ne reste dans la barre, aucune carte ne double un lien de la barre', () => {
    for (const type of ['POSTE', 'CENTRE', 'CHU', 'CLINIQUE', 'LABORATOIRE', null] as (TypeStructure | null)[]) {
      const barre = new Set(menu(type, true));
      expect(param(type, true).filter((r) => barre.has(r))).toEqual([]);
      for (const r of ['tarifs', 'regles-caisse', 'profil', 'apparence', 'dossier', 'horaires', 'position', 'metiers', 'services', 'chambres']) {
        expect([...barre].some((x) => x.endsWith(`/${r}`)), r).toBe(false);
      }
    }
  });

  it('chaque carte a son libelle, son icone et sa phrase', () => {
    for (const g of parametresDirecteur('CHU', true)) {
      expect(g.titreKey).toBe(`PARAMETRES.GROUPE_${g.id}`);
      for (const c of g.cartes) {
        expect(c.icon).toMatch(/^pi-/);
        expect(c.descKey).toMatch(/^PARAMETRES\.DESC_/);
      }
    }
  });
});
