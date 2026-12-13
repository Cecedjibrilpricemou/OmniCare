/**
 * S7a : la configuration des alertes par e-mail (2026-12-13).
 *
 * Tests statiques : ils lisent les fichiers du depot. On garde ce qui ne doit
 * pas regresser sans bruit : les reglages arrivent a l'API, l'API lit l'etat
 * des sauvegardes **en lecture seule** et jamais les archives, et le service
 * sauvegarde publie ses fichiers d'etat, lisibles par l'API.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

const COMPOSE = lire('docker/docker-compose.prod.yml');
const EXEMPLE = lire('docker/.env.prod.example');

/** Le bloc d'un service du compose, jusqu'au service suivant. */
function service(nom: string): string {
  const debut = COMPOSE.indexOf(`\n  ${nom}:\n`);
  if (debut < 0) throw new Error(`service ${nom} absent du compose`);
  const suite = COMPOSE.slice(debut + 1).search(/\n {2}[a-z][a-z0-9-]*:\n/);
  return suite < 0 ? COMPOSE.slice(debut) : COMPOSE.slice(debut, debut + 1 + suite);
}

describe('S7a : les reglages arrivent a l API', () => {
  it.each([
    ['ALERTES_EMAILS', ''],
    ['ALERTE_SEUIL_CONNEXIONS_ECHOUEES', '30'],
    ['ALERTE_SEUIL_REFUS', '50'],
    ['ALERTE_SEUIL_ERREURS', '20'],
    ['ALERTE_SEUIL_EXPORTS', '5'],
  ])('%s : dans le service api et dans .env.prod.example', (v, defaut) => {
    expect(service('api')).toContain(`${v}: \${${v}:-${defaut}}`);
    expect(EXEMPLE).toMatch(new RegExp(`^${v}=${defaut}$`, 'm'));
  });
});

describe('S7a : l etat des sauvegardes, partage en lecture seule', () => {
  it('l API monte le dossier d etat en lecture seule, et aucun dossier d archives', () => {
    const api = service('api');
    expect(api).toContain('- etat_sauvegarde:/etat-sauvegarde:ro');
    expect(api).toContain('ETAT_SAUVEGARDE_DIR: /etat-sauvegarde');
    expect(api).not.toMatch(/\$\{SAUVEGARDE_DIR|:\/sauvegardes\b/);
  });

  it('le service sauvegarde publie dans ce dossier', () => {
    const s = service('sauvegarde');
    expect(s).toContain('- etat_sauvegarde:/etat');
    expect(s).toContain('SAUVEGARDE_ETAT: /etat');
    expect(COMPOSE).toMatch(/\n {2}etat_sauvegarde:\n/);
  });

  it.each(['sauvegarder.sh', 'copier-distant.sh', 'essayer-restauration.sh'])('%s publie son etat, lisible par l API', (script) => {
    const code = lire(`docker/sauvegarde/${script}`);
    expect(code).toContain('chmod 0644 "$SAUVEGARDE_ETAT/$2.tmp"');
    expect(code).toMatch(/publier_etat "\$DEST\/DERNIER/);
  });

  it('l essai publie son compte rendu avant son etat', () => {
    const code = lire('docker/sauvegarde/essayer-restauration.sh');
    const rendu = code.indexOf('publier_etat "$RAPPORT" DERNIER_ESSAI_COMPTE_RENDU.txt');
    const etat = code.indexOf('publier_etat "$DEST/DERNIER_ESSAI_RESTAURATION"');
    expect(rendu).toBeGreaterThan(-1);
    expect(rendu).toBeLessThan(etat);
  });

  it('jamais une archive dans le dossier partage', () => {
    for (const script of ['sauvegarder.sh', 'copier-distant.sh', 'essayer-restauration.sh', 'demarrer.sh']) {
      const code = lire(`docker/sauvegarde/${script}`);
      expect(code).not.toMatch(/(cp|mv)[^\n]*\.tar\.enc[^\n]*SAUVEGARDE_ETAT/);
    }
  });
});
