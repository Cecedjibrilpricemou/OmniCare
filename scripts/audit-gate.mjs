#!/usr/bin/env node
/**
 * Portillon d'audit de securite pour la CI.
 *
 * `npm audit --audit-level=high` ne sait pas faire la difference entre une
 * faille qui nous expose et une faille qu'aucun correctif amont ne permet de
 * fermer. Resultat : la CI echouait a chaque poussee, et une alerte qui se
 * declenche toujours n'alerte plus personne.
 *
 * Ce script garde la meme exigence — tout avis « high » ou « critical » fait
 * echouer la CI — mais autorise des exceptions nommees, une par identifiant
 * GHSA, chacune avec sa justification et sa date de reexamen. Une faille
 * nouvelle n'est jamais couverte par accident : il faut l'ajouter ici, donc
 * l'examiner.
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Le portillon est appele depuis apps/api et apps/web, mais `npm audit` ne
// voit que le sous-arbre du repertoire courant. On l'ancre donc a la racine,
// ou se trouve l'unique package-lock.json, pour que les deux jobs auditent
// exactement le meme arbre.
const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Exceptions. Chaque entree doit dire *pourquoi* l'avis ne nous expose pas,
 * pas seulement qu'il gene.
 */
/** Les avis tar apparus le 2026-12-02 : meme cause, meme correctif, meme echeance. */
const TAR_2026_12_02 = [
  'GHSA-mhqm-9wj8-w7r4',
  'GHSA-jmj2-9c5q-vw73',
  'GHSA-hqgx-p3r3-2cfg',
  'GHSA-gvrf-jx37-rjv5',
  'GHSA-6wwr-g865-f46r',
  'GHSA-4pf9-5fpx-xmr6',
  'GHSA-3wwj-8j6r-q339',
  'GHSA-98v3-7xjr-fg83',
  'GHSA-wpwg-r92p-fjjh',
  'GHSA-rgjp-p5j7-w36x',
  'GHSA-qv2w-fc3h-pm27',
  'GHSA-p96f-8xj2-g85p',
  'GHSA-mpg7-vg3p-wc3m',
  'GHSA-ffhw-4r4q-5cwv',
  'GHSA-7c32-79xj-j3jp',
  'GHSA-72fp-85cc-g945',
  'GHSA-ph3c-p786-j4rp',
  // Apparus le 2026-12-04, meme famille (archives qui epuisent la memoire),
  // meme correctif (tar 8.x), meme echeance.
  'GHSA-xm6h-2993-3ch9',
  'GHSA-9hmx-4f52-v64x',
  // Apparu le 2026-12-05 : decompression sans limite de memoire, corrige
  // par tar 8.0.0 (meme correctif, meme echeance).
  'GHSA-9239-v992-p74f',
  // Apparus le 2026-12-07 : liens symboliques profonds qui epuisent la
  // memoire a l'extraction, touchent < 8.0.0 (meme correctif, meme echeance).
  'GHSA-5qxq-cgm8-6j7r',
  'GHSA-343g-5v7x-x325',
];

const EXCEPTIONS = [
  {
    ghsa: 'GHSA-37g9-w4hg-h9qr',
    paquet: 'ws',
    reexamen: '2026-12-31',
    motif:
      "Deni de service par epuisement memoire : des pings en rafale font " +
      "accumuler les reponses pong. Avis apparu dans la CI le 2026-12-01, " +
      "corrige par ws 8.23.0. Le serveur est corrige depuis le 2026-12-04 " +
      "(engine.io 6.6.13, socket.io-adapter 2.5.9, ws 8.23.0). Reste une " +
      "copie ws 8.21.0 sous engine.io-client (client web) : aucune version " +
      "d engine.io-client ne passe encore a ws ^8.23.0 (6.6.8, la derniere, " +
      "reste en ~8.21.0). Elle n est pas dans le site : pour le navigateur, " +
      "engine.io-client remplace son transport ws par le WebSocket natif " +
      "(champ browser de son package.json). A monter des qu une version " +
      "corrigee d engine.io-client a deux semaines.",
  },
  {
    ghsa: 'GHSA-g3hv-75wg-m249',
    paquet: 'minimatch',
    reexamen: '2026-12-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. A reexaminer le " +
      "2026-12-31 : monter alors les outils qui l embarquent.",
  },
  {
    ghsa: 'GHSA-cf2h-pxjq-68xw',
    paquet: 'minimatch',
    reexamen: '2026-12-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. A reexaminer le " +
      "2026-12-31 : monter alors les outils qui l embarquent.",
  },
  {
    ghsa: 'GHSA-c859-jr93-m5j4',
    paquet: 'minimatch',
    reexamen: '2026-12-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. A reexaminer le " +
      "2026-12-31 : monter alors les outils qui l embarquent.",
  },
  {
    ghsa: 'GHSA-hqmv-qgp3-jx75',
    paquet: 'minimatch',
    reexamen: '2026-12-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. A reexaminer le " +
      "2026-12-31 : monter alors les outils qui l embarquent.",
  },
  {
    ghsa: 'GHSA-25mm-r35j-6hgm',
    paquet: 'tar',
    reexamen: '2026-12-12',
    motif:
      "Une extraction synchrone ne se termine jamais apres une entree en echec. " +
      "Avis apparu dans la CI le 2026-12-01 ; corrige seulement par tar 8.0.x, une " +
      "nouvelle majeure publiee le 2026-11-28 : trop recente pour la regle du " +
      "projet. tar ne sert qu a l outillage (@capacitor/cli, node-gyp, pacote " +
      "pour Angular CLI), sur des archives du registre npm, et n est pas dans " +
      "l image de production. A reexaminer le 2026-12-12.",
  },
  // La vague du 2026-12-02 sur tar : liens symboliques qui sortent du dossier
  // d extraction, en-tetes PAX forges, archives qui epuisent la memoire.
  // Toutes corrigees seulement par tar 8.0.2 et plus (publie le 2026-11-28).
  ...TAR_2026_12_02.map((ghsa) => ({
    ghsa,
    paquet: 'tar',
    reexamen: '2026-12-12',
    motif:
      "Avis apparus dans la CI le 2026-12-02, sur l extraction d archives : liens " +
      "symboliques sortant du dossier d extraction, en-tetes PAX forges, archives " +
      "qui epuisent la memoire. Corriges seulement par tar 8.0.2 et plus, une " +
      "nouvelle majeure publiee le 2026-11-28 : trop recente pour la regle du " +
      "projet. tar ne sert qu a l outillage (@capacitor/cli, node-gyp, pacote " +
      "pour Angular CLI), sur des archives du registre npm, et n est pas dans " +
      "l image de production. A reexaminer le 2026-12-12 avec GHSA-25mm-r35j-6hgm : " +
      "monter alors tar en 8.0.2 ou plus.",
  })),
  {
    ghsa: 'GHSA-ghv9-86vm-4v8m',
    paquet: 'cross-spawn',
    reexamen: '2026-12-13',
    motif:
      "Injection de commande sous Windows, quand cross-spawn lance un fichier " +
      "batch (.bat, .cmd). Corrige par cross-spawn 7.1.0, publie le " +
      "2026-11-28 : trop recent pour la regle du projet (une version publiee " +
      "depuis au moins deux semaines). cross-spawn ne sert qu a l outillage " +
      "de developpement (eslint, execa, jest par foreground-child) ; le " +
      "serveur de production tourne sous Linux, dans une image qui ne " +
      "l execute pas. A reexaminer le 2026-12-13, quand 7.1.2 aura deux " +
      "semaines : monter alors la version par un override.",
  },
  {
    ghsa: 'GHSA-m6qr-m48x-3xhh',
    paquet: 'cross-spawn',
    reexamen: '2026-12-13',
    motif:
      "Injection d arguments sous Windows, par des barres obliques inversees " +
      "placees avant un guillemet. Apparu le 2026-12-04 ; meme correctif que " +
      "GHSA-ghv9-86vm-4v8m (cross-spawn 7.1.x, publie le 2026-11-28, trop " +
      "recent pour la regle du projet) et meme exposition : l outillage de " +
      "developpement seulement, pas l image de production sous Linux. A " +
      "reexaminer le 2026-12-13 avec lui.",
  },
  {
    ghsa: 'GHSA-w3gc-668g-rf8f',
    paquet: 'cross-spawn',
    reexamen: '2026-12-13',
    motif:
      "Injection de commande sous Windows quand la commande lancee n est pas " +
      "un simple nom de programme ou chemin. Apparu le 2026-12-05 ; corrige " +
      "par cross-spawn 7.1.1, publie le 2026-11-28, trop recent pour la regle " +
      "du projet. Meme exposition que GHSA-ghv9-86vm-4v8m : l outillage de " +
      "developpement seulement, pas l image de production sous Linux. Le " +
      "passage prevu a 7.1.2 le 2026-12-13 le corrige aussi.",
  },
  {
    ghsa: 'GHSA-7589-6fvf-x4pw',
    paquet: 'effect',
    reexamen: '2027-01-31',
    motif:
      "ReDoS dans Schema.TemplateLiteral : deux spans Schema.String ou plus " +
      "dans un meme gabarit produisent une expression reguliere a " +
      "retour-arriere catastrophique. Corrige en amont par effect 3.22.1, " +
      "mais ce correctif est hors d'atteinte ici : un seul paquet de l'arbre " +
      "depend d'effect, @prisma/config, et il l'epingle en version exacte " +
      "3.20.0. Un override vers 3.22.1 a ete essaye le 2026-11-19 : npm " +
      "resout le conflit en n'installant pas effect du tout, et prisma ne " +
      "demarre plus (Cannot find module 'effect'). Monter prisma ne donne " +
      "rien non plus : 7.10.1 est la derniere 7.x, et latest est une " +
      "release candidate de Prisma 8. " +
      "Surtout, @prisma/config sert a la CLI prisma, pas au client : " +
      "@prisma/client ne depend que de @prisma/client-runtime-utils, et le " +
      "Dockerfile retire deja la CLI et ce qu'elle tire de l'image de " +
      "production. Ce qui tourne en Guinee ne contient donc pas effect. " +
      "Enfin, ce que @prisma/config decode avec ces gabarits est notre " +
      "propre prisma.config.ts, un fichier du depot : aucune entree " +
      "d'utilisateur n'atteint ce code. A reexaminer quand Prisma 8 sera " +
      "stable, ou des que @prisma/config desepingle effect.",
  },

  // Historique.
  //
  // Le 18/11/2026, l'exception picomatch (GHSA-fc5q-39xc-vjpf, ReDoS par
  // extglobs, CVSS 7.5) est retiree : le portillon la signalait comme
  // obsolete, l'avis n'apparait plus dans l'audit, et l'arbre ne porte plus
  // que picomatch 4.0.4 et 2.3.2 — les versions corrigees de la famille
  // d'avis ReDoS sur les extglobs. Elle etait toleree parce que picomatch
  // n'arrive ici que par l'outillage de developpement et de construction, et
  // n'evalue que des motifs ecrits dans les fichiers de configuration du
  // depot, jamais recus d'un utilisateur.
  //
  // Le 04/11/2026, @angular/build et @angular/cli 21.2.29 ont ferme les 17 avis
  // toleres jusque-la, tous dans l'outillage de developpement et de
  // construction : vite 7.3.6 -> 7.3.7 (5 avis), @modelcontextprotocol/sdk
  // 1.31.0 -> 1.32.1 (4 avis), undici 7.29.1 -> 7.30.1 (8 avis, dont
  // GHSA-2m5v-pch6-74hx, contournement de la validation TLS). Ils devaient
  // etre reexamines le 30/11/2026 ; sans cette montee, la CI aurait echoue
  // des le 01/12. Angular 22 n'a pas ete necessaire.
  //
  // Historique : du 13/09 au 17/10/2026, trois avis etaient toleres —
  // GHSA-ggr8-5vv4-36mx (deepmerge-ts, via @prisma/config) et
  // GHSA-3f6p-5ww8-9rcr / GHSA-rgwj-5xj2-c3m3 (mysql2, via la CLI prisma).
  // prisma 7.10.1 embarque deepmerge-ts 8.0.2 et mysql2 3.24.4, versions
  // corrigees : les exceptions ont ete retirees (le portillon les signalait
  // comme obsoletes). GHSA-vfj7-8cjw-p6xm (braces, via jest 29), tolere
  // sur develop depuis le 03/10, disparait avec le passage a jest 30.
  // Le mecanisme reste pour la prochaine faille sans
  // correctif amont : ghsa, paquet, date de reexamen et motif.
];

const AUTORISES = new Set(EXCEPTIONS.map((e) => e.ghsa));
const BLOQUANTS = new Set(['high', 'critical']);

function lireAudit() {
  let brut;
  try {
    brut = execFileSync('npm', ['audit', '--json'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: process.platform === 'win32',
      cwd: RACINE,
    });
  } catch (err) {
    // `npm audit` sort en code non nul des qu'il trouve quelque chose : c'est
    // le cas nominal ici, et la sortie JSON reste exploitable.
    brut = err.stdout;
  }
  if (!brut) {
    console.error("audit-gate : npm audit n'a rien renvoye.");
    process.exit(1);
  }
  return JSON.parse(brut);
}

/** L'identifiant GHSA n'est expose que dans l'URL de l'avis. */
function idGhsa(avis) {
  const m = String(avis.url ?? '').match(/GHSA-[0-9a-z-]+/i);
  return m ? m[0] : String(avis.source ?? '');
}

/**
 * Un paquet n'est blanchi que si tous ses avis directs sont autorises et si
 * tous les paquets dont il herite une faille le sont aussi. On itere jusqu'au
 * point fixe : `prisma` herite de `@prisma/config`, qui herite de
 * `deepmerge-ts` ; la chaine entiere doit tomber pour que `prisma` tombe.
 */
function blanchir(vulnerabilites) {
  const concernes = Object.entries(vulnerabilites).filter(([, d]) =>
    BLOQUANTS.has(d.severity)
  );
  const nomsConcernes = new Set(concernes.map(([n]) => n));

  const blanchis = new Set();
  let progresse = true;

  while (progresse) {
    progresse = false;
    for (const [nom, detail] of concernes) {
      if (blanchis.has(nom)) continue;

      const via = detail.via ?? [];
      const avisDirects = via.filter((v) => typeof v === 'object');
      const heritages = via.filter((v) => typeof v === 'string');
      if (!avisDirects.length && !heritages.length) continue;

      const directsOk = avisDirects.every((a) => AUTORISES.has(idGhsa(a)));
      const heritagesOk = heritages.every(
        (p) => blanchis.has(p) || !nomsConcernes.has(p)
      );

      if (directsOk && heritagesOk) {
        blanchis.add(nom);
        progresse = true;
      }
    }
  }

  return { concernes, blanchis };
}

// -- Execution -------------------------------------------------------
const rapport = lireAudit();
const { concernes, blanchis } = blanchir(rapport.vulnerabilities ?? {});
const restants = concernes.filter(([nom]) => !blanchis.has(nom));

const rencontres = new Set();
for (const [, detail] of concernes) {
  for (const v of detail.via ?? []) {
    if (typeof v === 'object') rencontres.add(idGhsa(v));
  }
}

const aujourdHui = new Date().toISOString().slice(0, 10);
const exceptionsExpirees = [];

console.log('-- Audit de securite ---------------------------------------');
console.log(
  `   avis high/critical : ${concernes.length}   |   couverts par exception : ${blanchis.size}`
);

for (const e of EXCEPTIONS) {
  const echu = e.reexamen < aujourdHui;
  if (echu) exceptionsExpirees.push(e);

  if (!rencontres.has(e.ghsa)) {
    console.log(
      `   [!] exception obsolete : ${e.ghsa} (${e.paquet}) n'apparait plus dans l'audit.` +
        `\n       A supprimer de scripts/audit-gate.mjs.`
    );
    continue;
  }
  console.log(
    `   ${echu ? '[!]' : ' - '} ${e.ghsa} (${e.paquet}) reexamen ${e.reexamen}` +
      (echu ? '  DEPASSE, a reevaluer' : '')
  );
}

if (exceptionsExpirees.length > 0) {
  console.error('\n   Exceptions depassees : la CI est bloquee jusqu a leur reevaluation :');
  for (const e of exceptionsExpirees) {
    console.error(`\n   * ${e.ghsa} (${e.paquet}), reexamen depasse depuis ${e.reexamen}`);
  }
  process.exit(1);
}

if (restants.length === 0) {
  console.log('   Aucun avis bloquant non couvert.');
  process.exit(0);
}

console.error('\n   Avis bloquants NON couverts par une exception :');
for (const [nom, detail] of restants) {
  console.error(`\n   * ${nom} (${detail.severity})`);
  for (const v of detail.via ?? []) {
    if (typeof v === 'object') console.error(`       ${idGhsa(v)}  ${v.title}`);
    else console.error(`       herite de ${v}`);
  }
}
console.error(
  "\n   Corrigez la dependance, ou ajoutez une exception justifiee dans\n" +
    "   scripts/audit-gate.mjs si aucun correctif amont n'existe.\n"
);
process.exit(1);
