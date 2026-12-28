// Le referencement du site public (Google), 2026-12-28 : ce que nginx, le
// Dockerfile et index.html donnent aux moteurs, et les pages lisibles sans
// JavaScript.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAGES_PUBLIQUES_REFERENCEES } from '@baobaoheath/shared-types';

import FR from './shared/i18n/fr.json';
import EN from './shared/i18n/en.json';
import { contenuStatique, fichierDeLaPage, pageStatique, pagesStatiques, type TextesReferencement } from './core/referencement/pages-statiques';

const lire = (chemin: string) => readFileSync(join(process.cwd(), chemin), 'utf8').replace(/\r\n/g, '\n');
const conf = lire('nginx.conf');
const dockerfile = lire('Dockerfile');
const index = lire('src/index.html');
const textes = (FR as { SEO: TextesReferencement }).SEO;
const options = { nom: 'OmniCare', url: 'https://omnicare.exemple.gn', textes };

/** L'index.html tel que le Dockerfile le compile (nom et adresse remplaces). */
const indexCompile = index.replaceAll('__SITE_NOM__', 'OmniCare').replaceAll('__SITE_URL__', 'https://omnicare.exemple.gn');

function bloc(motif: string): string {
  const i = conf.indexOf(motif);
  if (i < 0) return '';
  const reste = conf.slice(i);
  return reste.slice(0, reste.indexOf('\n    }') + 6);
}

describe('les textes de chaque page publique', () => {
  it('existent en francais et en anglais, avec le nom de la plateforme dans le titre', () => {
    for (const langue of [FR, EN] as { SEO: TextesReferencement }[]) {
      for (const page of PAGES_PUBLIQUES_REFERENCEES) {
        const t = langue.SEO.PAGES[page.cle];
        expect(t?.TITRE, page.cle).toContain('{{nom}}');
        expect(t?.DESCRIPTION.length, page.cle).toBeGreaterThan(40);
        expect(t?.H1, page.cle).toBeTruthy();
      }
    }
  });

  it('des descriptions qui tiennent dans un resultat Google', () => {
    for (const page of PAGES_PUBLIQUES_REFERENCEES) {
      expect(textes.PAGES[page.cle]!.DESCRIPTION.replace('{{nom}}', 'OmniCare').length, page.cle).toBeLessThanOrEqual(170);
    }
  });
});

describe('index.html', () => {
  it("ne porte jamais le nom : il est ecrit au deploiement", () => {
    expect(index).toContain('<title>__SITE_NOM__');
    expect(index).not.toMatch(/OmniCare/);
    expect(index).toContain('<link rel="canonical" href="__SITE_URL__/" />');
  });

  it('decrit la plateforme pour les moteurs et les apercus de partage', () => {
    for (const balise of ['name="description"', 'property="og:title"', 'property="og:description"', 'property="og:url"', 'property="og:site_name"']) {
      expect(index).toContain(balise);
    }
    const ld = index.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    const donnees = JSON.parse(ld![1]!) as { '@graph': { '@type': string; parentOrganization?: { url: string } }[] };
    const organisation = donnees['@graph'].find((n) => n['@type'] === 'Organization');
    expect(organisation?.parentOrganization?.url).toBe('https://pariso.tech/');
  });

  it("l'espace professionnel et le back-office restent hors de Google", () => {
    for (const espace of ['pro', 'admin']) {
      expect(lire(`src/espaces/${espace}/index.html`)).toContain('<meta name="robots" content="noindex, nofollow" />');
    }
  });
});

describe('les pages lisibles sans JavaScript', () => {
  it('une par page publique, l accueil compris', () => {
    const pages = pagesStatiques(indexCompile, options);
    expect(pages.map((p) => p.fichier)).toContain('pages-publiques/accueil.html');
    expect(pages.map((p) => p.fichier)).toContain('pages-publiques/faq.html');
    expect(pages).toHaveLength(PAGES_PUBLIQUES_REFERENCEES.length);
  });

  it('son titre, sa description et son adresse de reference', () => {
    const faq = PAGES_PUBLIQUES_REFERENCEES.find((p) => p.chemin === 'faq')!;
    const html = pageStatique(indexCompile, faq, options);
    expect(html).toContain('<title>Questions fréquentes — OmniCare</title>');
    expect(html).toContain('<link rel="canonical" href="https://omnicare.exemple.gn/faq" />');
    expect(html).toContain('<meta property="og:url" content="https://omnicare.exemple.gn/faq" />');
    expect(html).toMatch(/<meta name="description" content="Les réponses à vos questions sur OmniCare/);
    // Le reste d'index.html (scripts, styles) ne bouge pas.
    expect(html.replace(/<title>[\s\S]*<\/app-root>/, '')).toBe(indexCompile.replace(/<title>[\s\S]*<\/app-root>/, ''));
  });

  it('un titre visible et les liens vers les autres pages, sans la page elle-meme', () => {
    const faq = PAGES_PUBLIQUES_REFERENCEES.find((p) => p.chemin === 'faq')!;
    const contenu = contenuStatique(faq, options);
    expect(contenu).toContain('<h1');
    expect(contenu).toContain('>Questions fréquentes</h1>');
    expect(contenu).toContain('href="/cliniques-laboratoires"');
    expect(contenu).toContain('href="/"');
    expect(contenu).not.toContain('href="/faq"');
    expect(pageStatique(indexCompile, faq, options)).toContain(`<app-root>${contenu}</app-root>`);
  });

  it('echappe le nom', () => {
    const accueil = PAGES_PUBLIQUES_REFERENCEES[0]!;
    expect(contenuStatique(accueil, { ...options, nom: 'A <b>' })).toContain('A &lt;b&gt;');
  });

  it("refuse un index.html qui n'a plus ce qu'il faut remplacer", () => {
    const accueil = PAGES_PUBLIQUES_REFERENCEES[0]!;
    expect(() => pageStatique(indexCompile.replace(/<link rel="canonical"[^>]*>/, ''), accueil, options)).toThrow(/reference/);
    expect(() => pageStatique(indexCompile.replace('<app-root></app-root>', ''), accueil, options)).toThrow(/app-root/);
  });

  it('le fichier de chaque page', () => {
    expect(fichierDeLaPage({ chemin: '', cle: 'ACCUEIL' })).toBe('pages-publiques/accueil.html');
    expect(fichierDeLaPage({ chemin: 'a-propos', cle: 'A_PROPOS' })).toBe('pages-publiques/a-propos.html');
  });
});

describe('nginx', () => {
  it("sert le plan du site depuis l'API, avec l'espace de l'application", () => {
    const plan = bloc('location = /sitemap.xml');
    expect(plan).toContain('proxy_pass http://api:3000/api/v1/plan-du-site;');
    expect(plan).toContain('proxy_set_header X-Espace "__ESPACE__";');
  });

  it("sert l'accueil et chaque page publique par leur page lisible sans JavaScript", () => {
    expect(bloc('location = / ')).toContain('try_files /pages-publiques/accueil.html /index.html;');
    expect(bloc('location / ')).toContain('try_files $uri /pages-publiques$uri.html $uri/ /index.html;');
    expect(bloc('location = / ')).toContain('include /etc/nginx/securite.conf;');
  });
});

describe('le Dockerfile', () => {
  it('ecrit le nom et l adresse dans index.html avant la compilation', () => {
    const ecriture = dockerfile.indexOf('s|__SITE_NOM__|$SITE_NOM|g; s|__SITE_URL__|$url|g');
    expect(ecriture).toBeGreaterThan(0);
    // Apres, le service worker refuserait un index.html dont l'empreinte a change.
    expect(ecriture).toBeLessThan(dockerfile.indexOf('npx ng build'));
  });

  it('refuse un nom ou une adresse qui casserait les pages', () => {
    expect(dockerfile).toContain('SITE_NOM invalide');
    expect(dockerfile).toContain("grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$'");
  });

  it('ecrit les pages publiques du front-office et de la V1 apres la compilation', () => {
    const pages = dockerfile.indexOf('npx tsx scripts/pages-referencement.ts');
    expect(pages).toBeGreaterThan(dockerfile.indexOf('npx ng build'));
    expect(dockerfile).toContain('for appli in baobaoheath-web omnicare-front; do');
  });

  it('un robots.txt par espace : le plan du site pour le public, rien pour les autres', () => {
    expect(dockerfile).toContain('pro|admin) cp /tmp/robots/robots-prive.txt /usr/share/nginx/html/robots.txt');
    const publicTxt = lire('referencement/robots-public.txt');
    expect(publicTxt).toContain('Sitemap: __SITE_URL__/sitemap.xml');
    for (const prive of ['/api/', '/patient', '/q/', '/structures/']) expect(publicTxt).toContain(`Disallow: ${prive}`);
    const priveTxt = lire('referencement/robots-prive.txt');
    expect(priveTxt).not.toContain('Sitemap');
    expect(priveTxt).toMatch(/^Disallow:$/m);
  });
});
