// scripts/pages-referencement.ts — ecrit les pages publiques lisibles sans
// JavaScript dans un site compile (voir src/app/core/referencement/pages-statiques.ts).
//
//   SITE_NOM=OmniCare SITE_URL=https://omnicare.pariso.tech \
//     npx tsx scripts/pages-referencement.ts dist/omnicare-front/browser
//
// Lance par le Dockerfile apres `ng build`, pour le front-office et la V1.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import FR from '../src/app/shared/i18n/fr.json';
import { pagesStatiques, type TextesReferencement } from '../src/app/core/referencement/pages-statiques';

const dossier = process.argv[2];
const nom = (process.env['SITE_NOM'] ?? '').trim();
const url = (process.env['SITE_URL'] ?? '').trim().replace(/\/+$/, '');

if (!dossier || !nom || !url) {
  console.error('Usage : SITE_NOM=... SITE_URL=https://... tsx scripts/pages-referencement.ts <dossier du site compile>');
  process.exit(1);
}

const index = readFileSync(join(dossier, 'index.html'), 'utf8');
const pages = pagesStatiques(index, { nom, url, textes: (FR as { SEO: TextesReferencement }).SEO });
for (const { fichier, html } of pages) {
  const chemin = join(dossier, fichier);
  mkdirSync(dirname(chemin), { recursive: true });
  writeFileSync(chemin, html);
}
console.log(`${pages.length} pages publiques ecrites dans ${dossier}`);
