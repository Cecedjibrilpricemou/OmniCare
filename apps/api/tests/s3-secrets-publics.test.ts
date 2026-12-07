// S3 (2026-12-07) : aucun secret dans le depot, et aucun secret public en
// production. Le depot est public : tout ce qui y est ecrit est connu de tous.
import { execFileSync } from 'child_process';
import { readFileSync, statSync } from 'fs';
import { createHash, randomBytes } from 'crypto';
import { join } from 'path';

import { problemesDesSecrets, SECRETS_VERIFIES } from '../src/config/secrets-production';
import { EMPREINTES_DES_SECRETS_PUBLICS } from '../src/config/secrets-publics';
import { refusDuSemisDeTest } from '../prisma/base-jetable';

const RACINE = join(__dirname, '../../..');
const CE_FICHIER = 'apps/api/tests/s3-secrets-publics.test.ts';

/** Les fichiers suivis par Git, texte seulement. */
function fichiersSuivis(): { chemin: string; texte: string }[] {
  const liste = execFileSync('git', ['ls-files', '-z'], { cwd: RACINE }).toString().split('\0').filter(Boolean);
  return liste.flatMap((chemin) => {
    try {
      const plein = join(RACINE, chemin);
      if (statSync(plein).size > 2_000_000) return [];
      const brut = readFileSync(plein);
      if (brut.includes(0)) return [];
      return [{ chemin, texte: brut.toString('utf8') }];
    } catch {
      return [];
    }
  });
}

const fichiers = fichiersSuivis();
const empreinte = (v: string) => createHash('sha256').update(v).digest('hex');
const auHasard = () => randomBytes(32).toString('hex');

describe('aucun secret dans le depot', () => {
  it('lit bien le depot', () => {
    expect(fichiers.length).toBeGreaterThan(500);
  });

  it('aucun vrai fichier de secrets suivi : seulement des exemples', () => {
    const suspects = fichiers
      .map((f) => f.chemin)
      .filter((c) => /(^|\/)\.env(\.[^/]+)?$/.test(c) && !/\.example$/.test(c)
        || /\.(pem|key|p12|pfx|jks|keystore)$/i.test(c)
        || /(^|\/)id_(rsa|ed25519|ecdsa)$/.test(c));
    expect(suspects).toEqual([]);
  });

  it('aucune cle privee ni cle de service reconnaissable', () => {
    // Construits par morceaux : ce fichier ne doit pas se denoncer lui-meme.
    const formes: [string, RegExp][] = [
      ['cle privee', new RegExp('-----BEGIN [A-Z ]*' + 'PRIVATE KEY-----')],
      ['cle Brevo', new RegExp('xkey' + 'sib-[0-9a-f]{64}-[0-9A-Za-z]{16}')],
      ['cle Claude', new RegExp('sk-' + 'ant-(api|admin)[0-9]{2}-[0-9A-Za-z_-]{20,}')],
      ['cle AWS', new RegExp('AK' + 'IA[0-9A-Z]{16}')],
      ['cle Google', new RegExp('AI' + 'za[0-9A-Za-z_-]{35}')],
      ['jeton GitHub', new RegExp('gh' + '[pousr]_[0-9A-Za-z]{36}')],
      ['jeton Slack', new RegExp('xo' + 'x[baprs]-[0-9A-Za-z-]{10,}')],
    ];
    const trouves = fichiers
      .filter((f) => f.chemin !== CE_FICHIER)
      .flatMap((f) => formes.filter(([, re]) => re.test(f.texte)).map(([nom]) => `${f.chemin} : ${nom}`));
    expect(trouves).toEqual([]);
  });

  it('chaque valeur de secret ecrite dans le depot est declaree publique', () => {
    // Une valeur de test ajoutee sans sa declaration passerait en production
    // sans que l'API la reconnaisse.
    // [ \t] et non \s : une ligne vide « JWT_SECRET= » ne doit pas prendre la ligne suivante.
    const re = new RegExp(`(${SECRETS_VERIFIES.join('|')})["'\\]]*[ \\t]*(?:[:=]|\\?\\?=|\\|\\|=)[ \\t]*["'\`]?([^"'\`\\s,;)}]{8,})`, 'g');
    const inconnues: string[] = [];
    for (const f of fichiers) {
      if (f.chemin === CE_FICHIER || f.chemin.endsWith('secrets-publics.ts')) continue;
      for (const m of f.texte.matchAll(re)) {
        const v = m[2];
        if (/^(\$|process|env|\{|z\.|\()/.test(v)) continue;
        if (!EMPREINTES_DES_SECRETS_PUBLICS.has(empreinte(v))) inconnues.push(`${f.chemin} : ${m[1]}`);
      }
    }
    expect(inconnues).toEqual([]);
  });
});

describe('en production, aucun secret public', () => {
  const sains = () => ({
    JWT_SECRET: auHasard(), JWT_REFRESH_SECRET: auHasard(), DB_ENCRYPTION_KEY: auHasard(),
    MESSAGERIE_FICHIERS_KEY: auHasard(), TURN_SECRET: auHasard(), BREVO_ENTRANT_SECRET: auHasard(),
  });

  it('des secrets tires au hasard passent', () => {
    expect(problemesDesSecrets(sains())).toEqual([]);
    expect(problemesDesSecrets({ JWT_SECRET: auHasard(), JWT_REFRESH_SECRET: auHasard(), DB_ENCRYPTION_KEY: auHasard() })).toEqual([]);
  });

  it('refuse la cle de chiffrement de la CI, sans jamais l afficher', () => {
    const ci = readFileSync(join(RACINE, '.github/workflows/ci.yml'), 'utf8');
    const cle = /DB_ENCRYPTION_KEY:\s*['"]?([0-9a-fA-F]{64})/.exec(ci)?.[1];
    expect(cle).toBeDefined();
    const p = problemesDesSecrets({ ...sains(), DB_ENCRYPTION_KEY: cle! });
    expect(p).toEqual([expect.stringMatching(/^DB_ENCRYPTION_KEY est une valeur publiee/)]);
    expect(p.join(' ')).not.toContain(cle!);
  });

  it('refuse une valeur qui n est pas tiree au hasard', () => {
    expect(problemesDesSecrets({ ...sains(), DB_ENCRYPTION_KEY: '0'.repeat(64) })).toEqual([
      expect.stringMatching(/^DB_ENCRYPTION_KEY n'est pas tiree au hasard/),
    ]);
    expect(problemesDesSecrets({ ...sains(), JWT_SECRET: 'abcabcabcabcabcabcabcabcabcabcab' })).toHaveLength(1);
  });

  it('refuse un meme secret pour deux usages', () => {
    const s = sains();
    expect(problemesDesSecrets({ ...s, MESSAGERIE_FICHIERS_KEY: s.DB_ENCRYPTION_KEY })).toEqual([
      'MESSAGERIE_FICHIERS_KEY est identique a DB_ENCRYPTION_KEY : chaque secret doit avoir sa propre valeur.',
    ]);
  });

  it('la configuration applique ce controle en production, et seulement la', () => {
    const source = readFileSync(join(__dirname, '../src/config/env.ts'), 'utf8');
    expect(source).toMatch(/NODE_ENV === 'production'\) \{\s*const problemes = problemesDesSecrets\(result\.data\)/);
    expect(source).toMatch(/process\.exit\(1\)/);
  });
});

describe('le semis des tests de parcours : base jetable seulement', () => {
  it('accepte une base sur cette machine', () => {
    expect(refusDuSemisDeTest({ DATABASE_URL: 'postgresql://u:p@localhost:55433/e2e' })).toBeNull();
    expect(refusDuSemisDeTest({ DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/e2e' })).toBeNull();
  });

  it('refuse la production et toute base distante', () => {
    expect(refusDuSemisDeTest({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@localhost/e2e' })).toBe('NODE_ENV=production');
    expect(refusDuSemisDeTest({ DATABASE_URL: 'postgresql://u:p@db.exemple.org:5432/prod' })).toMatch(/pas sur cette machine/);
    expect(refusDuSemisDeTest({ DATABASE_URL: 'postgresql://u:p@postgres:5432/prod' })).toMatch(/pas sur cette machine/);
    expect(refusDuSemisDeTest({})).toBe('DATABASE_URL illisible');
  });

  it('le script s en sert avant toute ecriture', () => {
    const source = readFileSync(join(__dirname, '../prisma/seed-e2e.ts'), 'utf8');
    const garde = source.indexOf('refusDuSemisDeTest(process.env)');
    expect(garde).toBeGreaterThan(0);
    expect(garde).toBeLessThan(source.indexOf('hashPassword(E2E.motDePasse)'));
  });
});
