// S4 : la politique de contenu (CSP) des pages du site, posee par nginx.
//
// Pour l'instant en observation (Report-Only) : le navigateur ne bloque rien
// et ecrit dans la console ce qu'il aurait refuse. Ce test garde la politique
// coherente avec ce que l'application charge vraiment : si un ecran ajoute
// une source (une autre carte, une police exterieure, un script en ligne), il
// echoue ici avant que la console ne se remplisse en production.
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

function politique(): Map<string, string[]> {
  const ligne = lire('apps/web/nginx-securite.conf')
    .split('\n')
    .find((l) => l.startsWith('add_header Content-Security-Policy'));
  if (!ligne) throw new Error('aucune ligne Content-Security-Policy dans nginx-securite.conf');
  const valeur = /"([^"]+)" always;$/.exec(ligne)?.[1] ?? '';
  return new Map(
    valeur.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const [nom, ...sources] = d.split(/\s+/);
      return [nom!, sources] as [string, string[]];
    }),
  );
}

function fichiersDuFront(dossier = join(RACINE, 'apps/web/src')): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiersDuFront(chemin);
    return /\.(ts|html|scss)$/.test(nom) && !nom.endsWith('.spec.ts') ? [chemin] : [];
  });
}

describe('S4 CSP : la politique posee par nginx', () => {
  const csp = politique();

  it('est en observation, sur chaque page (le fichier est inclus partout, s3-transport)', () => {
    const ligne = lire('apps/web/nginx-securite.conf').split('\n').filter((l) => l.startsWith('add_header Content-Security-Policy'));
    expect(ligne).toHaveLength(1);
    expect(ligne[0]).toMatch(/^add_header Content-Security-Policy-Report-Only "/);
    expect(ligne[0]).toMatch(/ always;$/);
  });

  it('ne laisse passer aucun script en ligne, aucun eval, aucun plugin', () => {
    expect(csp.get('default-src')).toEqual(["'self'"]);
    // Seul ajout : Google reCAPTCHA, la case « Je ne suis pas un robot ».
    expect(csp.get('script-src')).toEqual(["'self'", 'https://www.google.com', 'https://www.gstatic.com']);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'self'"]);
    for (const [nom, sources] of csp) {
      expect({ nom, large: sources.some((s) => s === '*' || s === 'https:' || s === 'http:' || s === "'unsafe-eval'") }).toEqual({ nom, large: false });
    }
  });

  it('les pages du site n ont pas de script en ligne (sinon script-src self les bloquerait)', () => {
    for (const index of ['apps/web/src/index.html', 'apps/web/src/espaces/pro/index.html', 'apps/web/src/espaces/admin/index.html']) {
      // Sauf les donnees structurees pour Google (referencement, 2026-12-28) :
      // un bloc application/ld+json n'est jamais execute, la CSP ne le vise pas.
      const html = lire(index).replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
      expect({ index, enLigne: /<script(?![^>]*\bsrc=)[^>]*>/i.test(html) || /\son[a-z]+="/i.test(html) }).toEqual({ index, enLigne: false });
    }
  });

  it('autorise ce que l application charge vraiment', () => {
    const code = fichiersDuFront().map((f) => readFileSync(f, 'utf8')).join('\n');

    if (code.includes('tile.openstreetmap.org')) expect(csp.get('img-src')).toContain('https://*.tile.openstreetmap.org');
    if (code.includes('createObjectURL')) {
      for (const d of ['img-src', 'media-src', 'frame-src']) expect({ d, blob: csp.get(d)?.includes('blob:') }).toEqual({ d, blob: true });
    }
    if (code.includes('toDataURL')) expect(csp.get('img-src')).toContain('data:');
    if (code.includes('www.google.com/recaptcha')) {
      expect(csp.get('script-src')).toEqual(expect.arrayContaining(['https://www.google.com', 'https://www.gstatic.com']));
      expect(csp.get('frame-src')).toContain('https://www.google.com');
    }
    if (code.includes('getUserMedia')) expect(csp.get('media-src')).toContain('mediastream:');
    expect(csp.get('connect-src')).toEqual(["'self'", 'wss://$host']);

    // Aucune police ni feuille de style exterieure : elles seraient refusees.
    expect(code).not.toMatch(/fonts\.googleapis|fonts\.gstatic|@import url\(['"]?https?:/);
  });
});
