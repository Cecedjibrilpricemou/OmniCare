// S6c : la fiche des cles. Trois cles ne se recreent pas ; on compare leurs
// copies hors du serveur a celles qui servent vraiment, par leur empreinte,
// sans jamais les afficher.
//
// Ce que ce fichier tient : les trois outils (API, service de sauvegarde, PC)
// calculent la meme empreinte, aucun n'affiche la cle, et la fiche ne
// contient aucune valeur.
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import { CLES_API, empreinte, lignesEmpreintes } from '../src/commandes/empreintes-cles';

const RACINE = join(__dirname, '..', '..', '..');
const brut = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8');
const lire = (chemin: string) => brut(chemin).replace(/\r\n/g, '\n');

// Une valeur d'essai, qui n'est la cle de personne.
const CLE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const ATTENDUE = createHash('sha256').update(CLE).digest('hex').slice(0, 12);

describe('la commande de l API', () => {
  it('l empreinte : les 12 premiers caracteres du SHA-256, en minuscules', () => {
    expect(empreinte(CLE)).toBe(ATTENDUE);
    expect(empreinte(CLE)).toMatch(/^[0-9a-f]{12}$/);
  });

  it('un seul caractere change, et l empreinte change', () => {
    expect(empreinte(CLE.replace(/0$/, '1'))).not.toBe(ATTENDUE);
  });

  it('couvre les deux cles de l API', () => {
    expect([...CLES_API]).toEqual(['DB_ENCRYPTION_KEY', 'MESSAGERIE_FICHIERS_KEY']);
  });

  it('dit la longueur et l empreinte, jamais la valeur', () => {
    const lignes = lignesEmpreintes({ DB_ENCRYPTION_KEY: CLE, MESSAGERIE_FICHIERS_KEY: CLE });
    expect(lignes).toHaveLength(2);
    for (const ligne of lignes) {
      expect(ligne).toContain(ATTENDUE);
      expect(ligne).toContain('64 caracteres');
      expect(ligne).not.toContain(CLE);
      expect(ligne).not.toContain(CLE.slice(0, 16));
    }
  });

  it('dit « absente » pour une cle non posee', () => {
    const lignes = lignesEmpreintes({ DB_ENCRYPTION_KEY: CLE });
    expect(lignes[1]).toMatch(/^MESSAGERIE_FICHIERS_KEY\s+absente$/);
  });
});

describe('le script du service de sauvegarde', () => {
  const script = lire('docker/sauvegarde/empreinte-cle.sh');

  it('applique la meme formule, sur la valeur exacte (sans retour a la ligne)', () => {
    expect(script).toContain(`printf '%s' "$BACKUP_ENCRYPTION_KEY" | sha256sum | cut -c1-12`);
  });

  it('n affiche jamais la cle elle-meme', () => {
    const affichages = script.split('\n').filter((l) => /^\s*(echo|printf)/.test(l));
    for (const ligne of affichages) {
      expect(ligne).not.toMatch(/printf '%s' "\$BACKUP_ENCRYPTION_KEY"\s*$/);
      expect(ligne).not.toMatch(/echo .*\$BACKUP_ENCRYPTION_KEY/);
    }
  });

  it('est installe dans l image, executable', () => {
    const dockerfile = lire('docker/sauvegarde/Dockerfile');
    expect(dockerfile).toMatch(/^COPY .*empreinte-cle\.sh \/usr\/local\/bin\/$/m);
    expect(dockerfile).toMatch(/^RUN chmod 0755 .*\/usr\/local\/bin\/empreinte-cle\.sh$/m);
  });

  it('est en fins de ligne LF', () => {
    expect(brut('docker/sauvegarde/empreinte-cle.sh')).not.toContain('\r');
  });

  // Quand un shell est la (Linux, CI), on l'execute pour de bon.
  const sh = (() => {
    try {
      execFileSync('sh', ['-c', 'command -v sha256sum'], { stdio: 'pipe' });
      return true;
    } catch {
      return false;
    }
  })();
  (sh ? it : it.skip)('calcule la meme empreinte que l API', () => {
    const sortie = execFileSync('sh', [join(RACINE, 'docker/sauvegarde/empreinte-cle.sh')], {
      env: { ...process.env, BACKUP_ENCRYPTION_KEY: CLE },
      encoding: 'utf8',
    });
    expect(sortie).toContain(`empreinte ${ATTENDUE}`);
    expect(sortie).not.toContain(CLE);
  });
});

describe('le script du PC', () => {
  const script = lire('scripts/empreinte-cle.ps1');

  it('applique la meme formule', () => {
    expect(script).toContain('[Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($texte))');
    expect(script).toContain(".Substring(0, 12).ToLower()");
  });

  it('couvre les trois cles, en une seule execution', () => {
    expect(script).toContain("$cles = @('DB_ENCRYPTION_KEY', 'MESSAGERIE_FICHIERS_KEY', 'BACKUP_ENCRYPTION_KEY')");
  });

  it('vide le presse-papiers apres chaque lecture', () => {
    const lecture = script.indexOf('Get-Clipboard');
    expect(lecture).toBeGreaterThan(-1);
    expect(script.indexOf("Set-Clipboard -Value ' '", lecture)).toBeGreaterThan(lecture);
  });

  it('n affiche jamais la valeur lue', () => {
    expect(script).not.toMatch(/Write-Host[^\n]*\$valeur(?!\.Length|\.Trim)/);
  });

  // PowerShell 5.1 lit un script UTF-8 sans BOM comme du Windows-1252 : un
  // accent s'y affiche en deux caracteres illisibles.
  it('est ecrit sans accents', () => {
    expect(script).toMatch(/^[\x00-\x7F]*$/);
  });
});

describe('la fiche', () => {
  const fiche = lire('docs/FICHE-DES-CLES.md');

  it('ne contient aucune valeur de cle ni d empreinte', () => {
    expect(fiche).not.toMatch(/[0-9a-f]{32,}/i);
    expect(fiche).not.toMatch(/empreinte\s*:\s*[0-9a-f]{12}\b/i);
  });

  it('nomme les trois cles et les commandes qui existent', () => {
    for (const cle of ['DB_ENCRYPTION_KEY', 'MESSAGERIE_FICHIERS_KEY', 'BACKUP_ENCRYPTION_KEY']) {
      expect(fiche).toContain(cle);
    }
    expect(fiche).toContain('node dist/commandes/empreintes-cles.js');
    expect(fiche).toContain('empreinte-cle.sh');
    expect(fiche).toContain('scripts\\empreinte-cle.ps1');
  });

  it('est citee par les fiches des secrets et des sauvegardes', () => {
    expect(lire('docs/GESTION-DES-SECRETS.md')).toContain('FICHE-DES-CLES.md');
    expect(lire('docs/SAUVEGARDES.md')).toContain('FICHE-DES-CLES.md');
  });
});
