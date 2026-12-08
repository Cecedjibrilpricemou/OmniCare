/**
 * Une installation neuve n'a encore ni stockage-prive/ ni uploads/. La
 * sauvegarde doit quand même réussir : le tar de busybox (image alpine)
 * refuse « -T /dev/null » (« empty archive »), ce qui faisait échouer toute
 * la sauvegarde. Essai réel fait avec l'image ; ici, la garde statique.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const RACINE = join(__dirname, '..', '..', '..');
/** Le script sans ses commentaires. */
const SCRIPT = readFileSync(join(RACINE, 'docker/sauvegarde/sauvegarder.sh'), 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('#'))
  .join('\n');

describe('sauvegarde sans aucun dossier de fichiers', () => {
  it('ne demande pas à tar une archive sans entrée', () => {
    expect(SCRIPT).not.toMatch(/tar [^\n]*-T \/dev\/null/);
  });

  it('archive un dossier vide à la place', () => {
    expect(SCRIPT).toContain('mkdir "$TMP/vide"');
    expect(SCRIPT).toContain('tar -C "$TMP/vide" -czf "$TMP/fichiers.tar.gz" .');
  });
});
