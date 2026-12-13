/**
 * S6b : l'essai de restauration, chaque mois, dans une base jetable.
 *
 * Tests statiques : ils lisent les fichiers du depot. L'essai reel (reussite,
 * mauvaise cle, copie distante sans cle de lecture, stockage injoignable,
 * vraie base intacte) a ete fait avec l'image du service ; voir
 * docs/SAUVEGARDES.md. Ici, on garde ce qui ne doit pas regresser sans bruit,
 * d'abord : l'essai ne peut jamais atteindre la vraie base.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

const SCRIPT = lire('docker/sauvegarde/essayer-restauration.sh');
const DEMARRER = lire('docker/sauvegarde/demarrer.sh');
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
const CODE = SCRIPT.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');

describe('S6b : la vraie base est hors d atteinte', () => {
  it('les reglages de la vraie base sont effaces avant toute commande', () => {
    const efface = CODE.indexOf('unset PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE');
    expect(efface).toBeGreaterThan(-1);
    expect(efface).toBeLessThan(CODE.indexOf('psql'));
    expect(efface).toBeLessThan(CODE.indexOf('pg_restore'));
  });

  it('la base d essai n ecoute pas le reseau : une prise locale seulement', () => {
    expect(CODE).toContain("listen_addresses=''");
    expect(CODE).toMatch(/export PGHOST="\$PGESSAI\/prise"/);
  });

  it('avant d ecrire, le script verifie qu il parle a la base d essai', () => {
    const controle = CODE.indexOf("current_setting('data_directory')");
    expect(controle).toBeGreaterThan(-1);
    expect(controle).toBeLessThan(CODE.indexOf('pg_restore'));
  });

  it('la base d essai est arretee et effacee a la fin, reussite ou echec', () => {
    expect(CODE).toMatch(/trap fin EXIT/);
    const fin = CODE.slice(CODE.indexOf('fin() {'), CODE.indexOf('trap fin EXIT'));
    expect(fin).toContain('arreter_base');
    expect(fin).toContain('rm -rf "$TMP" "$PGESSAI"');
  });
});

describe('S6b : ce que l essai verifie', () => {
  it.each([
    ['l empreinte de l archive', 'sha256sum -c "$NOM.sha256"'],
    ['le manifeste', 'sha256sum -c MANIFESTE.sha256'],
    ['les migrations', '_prisma_migrations'],
    ['au moins un compte', 'aucun compte dans la base restauree'],
    ['le nombre de fichiers', 'nombre_fichiers'],
  ])('%s', (_quoi, extrait) => {
    expect(CODE).toContain(extrait);
  });

  it('un essai echoue est note, et rend le service « unhealthy »', () => {
    expect(CODE).toContain('ecrire_etat ECHEC "$ETAPE"');
    expect(CODE).toContain('ecrire_etat OK "$NOM $SOURCE"');
    const sante = DOCKERFILE.slice(DOCKERFILE.indexOf('HEALTHCHECK'));
    expect(sante).toContain("! grep -q '^ECHEC ' /sauvegardes/DERNIER_ESSAI_RESTAURATION");
  });

  it('le compte rendu ne contient que des comptes : aucune ligne de donnees n est lue', () => {
    const requetes = CODE.match(/psql -XtAc "[^\n]*"/g) ?? [];
    expect(requetes.length).toBeGreaterThan(0);
    for (const r of requetes) {
      expect(r).toMatch(/select (count\(\*\)|migration_name|current_setting)/);
    }
  });
});

describe('S6b : la copie distante, lue avec une cle a part', () => {
  it('la cle de l essai est une cle a part, jamais celle qui depose les copies', () => {
    expect(CODE).toContain('$SAUVEGARDE_ESSAI_CLE_ID');
    expect(CODE).not.toContain('SAUVEGARDE_DISTANT_CLE_ID');
    expect(CODE).not.toContain('SAUVEGARDE_DISTANT_CLE_SECRETE');
  });

  it('la cle secrete passe par un fichier, jamais par la ligne de commande', () => {
    expect(CODE).toMatch(/curl -K "\$CONFIG"/);
    expect(CODE).not.toMatch(/curl[^\n]*(--user|-u) /);
  });

  it('aucune requete d effacement ni d ecriture vers le stockage', () => {
    expect(CODE).not.toMatch(/-X (DELETE|PUT|POST)|--upload-file|--request/);
  });
});

describe('S6b : planification et reglages', () => {
  it('demarrer.sh pose l essai chaque mois, et « non » le retire', () => {
    expect(DEMARRER).toContain('ESSAI_CRON="${SAUVEGARDE_ESSAI_CRON:-0 4 1 * *}"');
    expect(DEMARRER).toMatch(/if \[ "\$ESSAI_CRON" != non \]; then\n[^\n]*essayer-restauration\.sh/);
  });

  it('l image copie le script et le rend executable', () => {
    expect(DOCKERFILE).toMatch(/COPY [^\n]*essayer-restauration\.sh/);
    expect(DOCKERFILE).toMatch(/chmod 0755 [^\n]*essayer-restauration\.sh/);
  });

  it.each([
    ['SAUVEGARDE_ESSAI_CRON', '0 4 1 * *'],
    ['SAUVEGARDE_ESSAI_SOURCE', 'auto'],
    ['SAUVEGARDE_ESSAI_CLE_ID', ''],
    ['SAUVEGARDE_ESSAI_CLE_SECRETE', ''],
  ])('%s arrive au service sauvegarde et figure dans .env.prod.example', (v, defaut) => {
    expect(service('sauvegarde')).toContain(`${v}: \${${v}:-${defaut}}`);
    expect(EXEMPLE).toMatch(new RegExp(`^${v}=${defaut.replace(/\*/g, '\\*')}$`, 'm'));
  });
});
