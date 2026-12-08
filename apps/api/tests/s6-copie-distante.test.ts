/**
 * S6a : copie des sauvegardes hors du serveur (Backblaze B2).
 *
 * Tests statiques : ils lisent les fichiers du dépôt. L'essai réel (envoi,
 * mauvaise clé, empreinte fausse, restauration depuis la copie) a été fait
 * avec l'image du service ; voir docs/SAUVEGARDES.md. Ici, on garde ce qui
 * ne doit pas régresser sans bruit.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

const VARIABLES = [
  'SAUVEGARDE_DISTANT_ENDPOINT',
  'SAUVEGARDE_DISTANT_BUCKET',
  'SAUVEGARDE_DISTANT_CLE_ID',
  'SAUVEGARDE_DISTANT_CLE_SECRETE',
];

const SCRIPT = lire('docker/sauvegarde/copier-distant.sh');
const SAUVEGARDER = lire('docker/sauvegarde/sauvegarder.sh');
const DOCKERFILE = lire('docker/sauvegarde/Dockerfile');
const COMPOSE = lire('docker/docker-compose.prod.yml');
const EXEMPLE = lire('docker/.env.prod.example');

/** Le bloc d'un service du compose, jusqu'au service suivant. */
function service(nom: string): string {
  const debut = COMPOSE.indexOf(`\n  ${nom}:\n`);
  if (debut < 0) throw new Error(`service ${nom} absent du compose`);
  const suite = COMPOSE.slice(debut + 1).search(/\n {2}[a-z][a-z0-9-]*:\n/);
  return suite < 0 ? COMPOSE.slice(debut) : COMPOSE.slice(debut, debut + 1 + suite);
}

/** Lignes du script hors commentaires. */
const CODE = SCRIPT.split('\n')
  .filter((l) => !l.trim().startsWith('#'))
  .join('\n');

describe('S6a : les réglages arrivent jusqu’au service', () => {
  it.each(VARIABLES)('%s est transmis au service sauvegarde, vide par défaut', (v) => {
    expect(service('sauvegarde')).toContain(`${v}: \${${v}:-}`);
  });

  it.each(VARIABLES)('%s est présenté dans .env.prod.example, sans valeur', (v) => {
    expect(EXEMPLE).toMatch(new RegExp(`^${v}=$`, 'm'));
  });

  it('les réglages passent à la tâche de nuit (cron) par demarrer.sh', () => {
    const demarrer = lire('docker/sauvegarde/demarrer.sh');
    expect(demarrer).toContain('SAUVEGARDE_[A-Z_]+');
  });
});

describe('S6a : la sauvegarde appelle la copie, sans en dépendre', () => {
  it('sauvegarder.sh lance copier-distant.sh sur l’archive rangée', () => {
    expect(SAUVEGARDER).toMatch(/copier-distant\.sh "\$ARCHIVE" \|\| echo /);
  });

  it('l’appel vient après l’écriture de DERNIERE_SAUVEGARDE', () => {
    const appel = SAUVEGARDER.indexOf('copier-distant.sh "$ARCHIVE"');
    const etat = SAUVEGARDER.lastIndexOf('DERNIERE_SAUVEGARDE');
    expect(appel).toBeGreaterThan(-1);
    expect(etat).toBeLessThan(appel);
  });

  it('l’image installe curl et copie le script', () => {
    expect(DOCKERFILE).toMatch(/apk add --no-cache[^\n]*\bcurl\b/);
    expect(DOCKERFILE).toMatch(/COPY [^\n]*copier-distant\.sh/);
    expect(DOCKERFILE).toMatch(/chmod 0755 [^\n]*copier-distant\.sh/);
  });

  it('une copie échouée rend le service « unhealthy »', () => {
    const sante = DOCKERFILE.slice(DOCKERFILE.indexOf('HEALTHCHECK'));
    expect(sante).toContain("! grep -q '^ECHEC ' /sauvegardes/DERNIERE_COPIE_DISTANTE");
  });
});

describe('S6a : le script de copie', () => {
  it('ne met jamais la clé secrète sur la ligne de commande', () => {
    expect(CODE).toMatch(/curl -K "\$CONFIG"/);
    const appelCurl = CODE.slice(CODE.indexOf('curl -K'), CODE.indexOf('"$ENDPOINT/$BUCKET/$cle"'));
    expect(appelCurl.length).toBeGreaterThan(0);
    expect(appelCurl).not.toMatch(/--user\b|\s-u\s/);
    expect(CODE).not.toMatch(/--user\b/);
    // La clé secrète n'est que testée (vide ou non) et écrite dans le
    // fichier de configuration de curl. Rien d'autre.
    const usages = CODE.split('\n')
      .map((l) => l.trim())
      .filter((l) => l.includes('$CLE_SECRETE'));
    const permis = [
      /^if \[ -z "\$ENDPOINT\$BUCKET\$CLE_ID\$CLE_SECRETE" \]; then$/,
      /^\[ -n "\$CLE_SECRETE" \] \|\| MANQUE=/,
      /^printf 'user = "%s:%s"\\n' "\$CLE_ID" "\$CLE_SECRETE" > "\$CONFIG"$/,
    ];
    expect(usages).toHaveLength(3);
    for (const l of usages) expect(permis.some((p) => p.test(l))).toBe(true);
  });

  it('le fichier de configuration naît lisible par son seul propriétaire', () => {
    expect(CODE.indexOf('umask 077')).toBeGreaterThan(-1);
    expect(CODE.indexOf('umask 077')).toBeLessThan(CODE.indexOf('> "$CONFIG"'));
  });

  it('envoie l’empreinte (Content-MD5) que le stockage vérifie', () => {
    expect(CODE).toContain('--header "Content-MD5: $md5"');
    expect(CODE).toMatch(/--fail\b/);
  });

  it('signe en S3 (sigv4) et n’accepte qu’une adresse https', () => {
    expect(CODE).toContain('--aws-sigv4 "aws:amz:$REGION:s3"');
    expect(CODE).toMatch(/https:\/\/\*\) ;;\n\s*\*\) exit 1 ;;/);
    expect(CODE).not.toMatch(/--insecure|\s-k\s/);
  });

  it('ne sait qu’ajouter : aucun effacement ni listage', () => {
    expect(CODE).not.toMatch(/DELETE|-X\s|--request/);
  });

  it('écrit son état pour le healthcheck, y compris en cas d’échec', () => {
    expect(CODE).toContain('trap fin EXIT');
    expect(CODE).toContain('ecrire_etat ECHEC "$ETAPE"');
    expect(CODE).toContain('ecrire_etat OK "$NOM"');
    expect(CODE).toContain('ecrire_etat INACTIVE "-"');
  });

  it('nomme les réglages manquants, jamais leur valeur', () => {
    for (const v of VARIABLES) expect(CODE).toContain(`MANQUE="$MANQUE ${v}"`);
    expect(CODE).not.toMatch(/echo[^\n]*\$CLE_(SECRETE|ID)/);
  });

  it('reste en fins de ligne LF (lu par sh dans l’image)', () => {
    const brut = readFileSync(join(RACINE, 'docker/sauvegarde/copier-distant.sh'), 'utf8');
    expect(brut.includes('\r')).toBe(false);
    expect(brut.startsWith('#!/bin/sh\n')).toBe(true);
  });
});
