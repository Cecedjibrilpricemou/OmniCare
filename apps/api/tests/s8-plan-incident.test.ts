// S8 : le plan en cas d'attaque (docs/PLAN-INCIDENT.md).
//
// Un plan qui renvoie vers un document disparu, une variable renommee ou un
// bouton qui n'existe plus trahit le jour ou on en a besoin. Ce fichier tient
// le plan a jour avec le code : documents, variables, boutons, adresse de
// sante. Il verifie aussi que le plan ne contient aucun contact (le depot est
// public) et qu'il interdit de changer les cles de chiffrement.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

const PLAN = lire('docs/PLAN-INCIDENT.md');

describe('le plan en cas d attaque', () => {
  it('renvoie seulement vers des documents qui existent', () => {
    const documents = [...new Set(PLAN.match(/[A-Z][A-Z-]+\.md/g) ?? [])];
    expect(documents.length).toBeGreaterThanOrEqual(8);
    for (const nom of documents) {
      expect({ nom, existe: existsSync(join(RACINE, 'docs', nom)) }).toEqual({ nom, existe: true });
    }
  });

  it('nomme seulement des variables que la production connait', () => {
    const connues = lire('apps/api/src/config/env.ts') + lire('docker/.env.prod.example');
    const variables = [...new Set((PLAN.match(/`([A-Z][A-Z0-9]*_[A-Z0-9_]+)`/g) ?? []).map((v) => v.slice(1, -1)))]
      // `SAUVEGARDE_DISTANT_CLE_ID` et `_SECRETE` : le second est ecrit court.
      .filter((v) => !v.startsWith('_'));
    expect(variables.length).toBeGreaterThanOrEqual(15);
    for (const nom of variables) {
      expect({ nom, connue: new RegExp(`\\b${nom}\\b`).test(connues) }).toEqual({ nom, connue: true });
    }
  });

  it('cite les boutons tels que l ecran les ecrit', () => {
    const fr = JSON.parse(lire('apps/web/src/app/shared/i18n/fr.json')) as Record<string, any>;
    const libelles = [
      fr['ADMIN']['JOURNAL']['TITLE'],
      fr['ADMIN']['JOURNAL']['ONGLET_JOURNAL'],
      fr['ADMIN']['JOURNAL']['ONGLET_CONNEXIONS'],
      fr['ADMIN']['JOURNAL']['ONGLET_ALERTES'],
      fr['ADMIN']['JOURNAL']['EXPORT'],
      fr['ADMIN']['JOURNAL']['DETAIL']['VOIR_CONNEXIONS'],
      fr['ADMIN']['NAV_COMPTES'],
      fr['PROFIL_MODAL']['TAB_APPAREILS'],
      fr['PROFIL_MODAL']['APPAREILS_TOUS'],
    ];
    for (const libelle of libelles) {
      expect(typeof libelle).toBe('string');
      expect(PLAN.replace(/\s+/g, ' ')).toContain(libelle);
    }
  });

  it('donne l adresse de sante que la surveillance utilise', () => {
    expect(PLAN).toContain('/api/v1/sante');
    expect(lire('apps/api/src/index.ts')).toContain("'/api/v1/sante'");
  });

  it('interdit de changer les deux cles de chiffrement', () => {
    const regles = PLAN.split('## 1.')[0]!;
    expect(regles).toMatch(/Ne jamais changer `DB_ENCRYPTION_KEY` ni `MESSAGERIE_FICHIERS_KEY`/);
    expect(PLAN).toMatch(/\*\*Ne la changez pas dans Dokploy\.\*\*/);
  });

  it('dit vrai sur l outil de rotation : pas encore code', () => {
    // Le jour ou la rotation sans perte existe (une variable pour l ancienne
    // cle), la rubrique 6 du plan doit changer : ce test le rappellera.
    expect(lire('apps/api/src/config/env.ts')).not.toMatch(/DB_ENCRYPTION_KEY_ANCIENNE/);
    expect(PLAN).toMatch(/n'est pas encore codé/);
  });

  it('ne contient aucun contact : ni e-mail, ni telephone', () => {
    expect(PLAN).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(PLAN).not.toMatch(/\+?\d[\d .]{7,}\d/);
    expect(PLAN).toContain('OmniCare - Contacts d\'urgence');
  });

  it('ne pointe que vers le site de la plateforme', () => {
    const adresses = PLAN.match(/https?:\/\/[^\s)`]+/g) ?? [];
    for (const adresse of adresses) expect(adresse).toMatch(/^https:\/\/omnicare\.pariso\.tech\//);
  });

  it('est cite par les documents qui y renvoient', () => {
    for (const doc of ['ALERTES.md', 'GESTION-DES-SECRETS.md', 'PLAN-ROTATION-CLE-CHIFFREMENT.md', 'SURVEILLANCE-DISPONIBILITE.md']) {
      expect({ doc, cite: lire(`docs/${doc}`).includes('PLAN-INCIDENT.md') }).toEqual({ doc, cite: true });
    }
  });
});
