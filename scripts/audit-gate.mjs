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
const EXCEPTIONS = [
  {
    ghsa: 'GHSA-g3hv-75wg-m249',
    paquet: 'minimatch',
    reexamen: '2027-01-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. Reexamine le " +
      "2026-12-31 : minimatch 10.2.6 reste la derniere 10, glob 13 et test-exclude " +
      "8 restent en ^10.2.2 ; seules les nouvelles majeures d ignore-walk et " +
      "@tufjs/models passent a la 11, et elles arrivent par l outillage npm.",
  },
  {
    ghsa: 'GHSA-cf2h-pxjq-68xw',
    paquet: 'minimatch',
    reexamen: '2027-01-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. Reexamine le " +
      "2026-12-31 : minimatch 10.2.6 reste la derniere 10, glob 13 et test-exclude " +
      "8 restent en ^10.2.2 ; seules les nouvelles majeures d ignore-walk et " +
      "@tufjs/models passent a la 11, et elles arrivent par l outillage npm.",
  },
  {
    ghsa: 'GHSA-c859-jr93-m5j4',
    paquet: 'minimatch',
    reexamen: '2027-01-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. Reexamine le " +
      "2026-12-31 : minimatch 10.2.6 reste la derniere 10, glob 13 et test-exclude " +
      "8 restent en ^10.2.2 ; seules les nouvelles majeures d ignore-walk et " +
      "@tufjs/models passent a la 11, et elles arrivent par l outillage npm.",
  },
  {
    ghsa: 'GHSA-hqmv-qgp3-jx75',
    paquet: 'minimatch',
    reexamen: '2027-01-31',
    motif:
      "Deni de service et correspondances fausses sur des motifs glob construits " +
      "expres. Avis apparus dans la CI le 2026-12-01 ; corrige seulement par minimatch " +
      "11.0.8 et plus, alors que glob, ignore-walk, test-exclude et @tufjs/models " +
      "epinglent les majeures 9 et 10 : forcer la 11 changerait leur majeure sans " +
      "garantie. minimatch ne sert qu a l outillage de developpement (Angular CLI, " +
      "Jest, rimraf), sur des motifs ecrits par le projet, jamais par un " +
      "utilisateur ; il n est pas dans l image de production. Reexamine le " +
      "2026-12-31 : minimatch 10.2.6 reste la derniere 10, glob 13 et test-exclude " +
      "8 restent en ^10.2.2 ; seules les nouvelles majeures d ignore-walk et " +
      "@tufjs/models passent a la 11, et elles arrivent par l outillage npm.",
  },
  {
    ghsa: 'GHSA-hjrx-998g-jwmr',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-9pfw-68pj-348w',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-2h56-6pjq-xv8m',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-5vw7-xqq4-x9hg',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-q6pp-gp3x-fc7h',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-qxp6-2fh7-hvwj',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-5mp5-f8vr-fwgg',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-qm2x-gh7j-rqqf',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-8282-h5g3-523j',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-844h-fxvq-x544',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-p4w4-63wp-74wq',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-4fq2-59rh-c7cw',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-q375-c72j-q2hj',
    paquet: 'tar',
    reexamen: '2027-01-08',
    motif:
      "Archives tar forgees : en-tetes PAX, GNU et ustar lus autrement que par " +
      "GNU tar, lien symbolique hors du dossier, memoire divulguee, deni de service. " +
      "Avis apparus dans la CI le 2026-12-30 ; corriges par tar 8.2.1, publie le " +
      "2026-12-25 : il aura deux semaines le 2027-01-08. tar n arrive que par " +
      "l outillage de developpement (@capacitor/cli, pacote, node-gyp, override " +
      "8.0.2), sur des archives du registre npm, jamais recues d un utilisateur ; " +
      "il n est pas dans l image de production. Le 2027-01-08 : passer l override " +
      "a 8.2.1 et retirer ces exceptions.",
  },
  {
    ghsa: 'GHSA-p9q2-3w37-w9wr',
    paquet: 'minimatch',
    reexamen: '2027-01-08',
    motif:
      "Deni de service a la compilation de motifs glob construits expres (mergeRows). " +
      "Avis apparu dans la CI le 2026-12-30 ; corrige par minimatch 11.0.25, publie " +
      "le 2026-12-25, qui aura deux semaines le 2027-01-08. Meme exposition que les " +
      "avis minimatch ci-dessus : outillage de developpement seulement, sur des " +
      "motifs ecrits par le projet, jamais par un utilisateur ; pas dans l image " +
      "de production.",
  },
  {
    ghsa: 'GHSA-49wm-jrhm-7jr8',
    paquet: 'minimatch',
    reexamen: '2027-01-08',
    motif:
      "Cache de motifs empoisonne par des options null, NaN ou Infinity. Avis " +
      "apparu dans la CI le 2026-12-31 ; ne touche que la copie minimatch 11.0.4 " +
      "de rimraf. Corrige en 11.0.12, mais l avis GHSA-69rp-mmxg-f33g sur la meme " +
      "copie demande 11.0.23, publie le 2026-12-25 : les deux seront fermes " +
      "ensemble le 2027-01-08 (minimatch 11.0.25 ou plus). Outillage de " +
      "developpement seulement, sur des motifs ecrits par le projet ; pas dans " +
      "l image de production.",
  },
  {
    ghsa: 'GHSA-69rp-mmxg-f33g',
    paquet: 'minimatch',
    reexamen: '2027-01-08',
    motif:
      "Memoire retenue par le cache DFA avec des motifs fixes. Avis apparu dans " +
      "la CI le 2026-12-31 ; touche la copie minimatch 11.0.4 de rimraf et " +
      "@isaacs/nonrecursive-glob-match 1.0.3 qu elle embarque. Corrige par " +
      "minimatch 11.0.23 et nonrecursive-glob-match 1.1.11, publies le " +
      "2026-12-25 : deux semaines le 2027-01-08. Outillage de developpement " +
      "seulement (rimraf), pas dans l image de production.",
  },
  {
    ghsa: 'GHSA-8862-65x6-997w',
    paquet: 'ws',
    reexamen: '2027-01-01',
    motif:
      "Deni de service : decompression non interrompue apres la limite de taille. " +
      "Avis apparu dans la CI le 2026-12-31. Ici le serveur EST concerne (ws de " +
      "socket.io). Corrige seulement par ws 8.23.4, publie le 2026-12-18 : deux " +
      "semaines le 2027-01-01. ws est deja monte a 8.23.3 (override) pour fermer " +
      "GHSA-rx28-c24h-x234 et GHSA-w7p6-25gg-jppr. Le 2027-01-01 : passer " +
      "l override a 8.23.4 et retirer cette exception.",
  },
  {
    ghsa: 'GHSA-25qv-j4h4-x525',
    paquet: 'ws',
    reexamen: '2027-01-01',
    motif:
      "Deni de service : boucle d evenements bloquee par des trames forgees. " +
      "Avis apparu dans la CI le 2026-12-31. Le serveur EST concerne (ws de " +
      "socket.io). Corrige seulement par ws 8.23.4, publie le 2026-12-18 : deux " +
      "semaines le 2027-01-01. Le 2027-01-01 : passer l override a 8.23.4 et " +
      "retirer cette exception.",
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
  {
    ghsa: 'GHSA-42h4-gpjh-8xhf',
    paquet: 'domutils',
    reexamen: '2027-01-31',
    motif:
      "Avis du 2026-12 sur domutils (documents tres imbriques : temps " +
      "quadratique ou debordement de pile). domutils 3.2.2 arrive par " +
      "beasties 0.4.1, via css-select et htmlparser2. beasties est epingle " +
      "en version exacte par @angular/build 21.2.31 ; la version corrigee " +
      "(domutils 4.1, via beasties 0.5.7) n'arrive qu'avec Angular 22. Un " +
      "override beasties 0.5.7 a ete essaye le 2026-12-25 : npm ne " +
      "l'applique pas. beasties ne sert qu'au build du web, pour inliner " +
      "le CSS critique de notre propre index.html : rien de tout cela " +
      "n'est dans l'image de production, et aucune page recue d'un " +
      "utilisateur n'atteint ce code. A reexaminer au passage a Angular 22.",
  },
  {
    ghsa: 'GHSA-qx47-vpjg-465w',
    paquet: 'domutils',
    reexamen: '2027-01-31',
    motif:
      "Avis du 2026-12 sur domutils (documents tres imbriques : temps " +
      "quadratique ou debordement de pile). domutils 3.2.2 arrive par " +
      "beasties 0.4.1, via css-select et htmlparser2. beasties est epingle " +
      "en version exacte par @angular/build 21.2.31 ; la version corrigee " +
      "(domutils 4.1, via beasties 0.5.7) n'arrive qu'avec Angular 22. Un " +
      "override beasties 0.5.7 a ete essaye le 2026-12-25 : npm ne " +
      "l'applique pas. beasties ne sert qu'au build du web, pour inliner " +
      "le CSS critique de notre propre index.html : rien de tout cela " +
      "n'est dans l'image de production, et aucune page recue d'un " +
      "utilisateur n'atteint ce code. A reexaminer au passage a Angular 22.",
  },
  {
    ghsa: 'GHSA-f3vc-4w2g-4762',
    paquet: 'domutils',
    reexamen: '2027-01-31',
    motif:
      "Avis du 2026-12 sur domutils (documents tres imbriques : temps " +
      "quadratique ou debordement de pile). domutils 3.2.2 arrive par " +
      "beasties 0.4.1, via css-select et htmlparser2. beasties est epingle " +
      "en version exacte par @angular/build 21.2.31 ; la version corrigee " +
      "(domutils 4.1, via beasties 0.5.7) n'arrive qu'avec Angular 22. Un " +
      "override beasties 0.5.7 a ete essaye le 2026-12-25 : npm ne " +
      "l'applique pas. beasties ne sert qu'au build du web, pour inliner " +
      "le CSS critique de notre propre index.html : rien de tout cela " +
      "n'est dans l'image de production, et aucune page recue d'un " +
      "utilisateur n'atteint ce code. A reexaminer au passage a Angular 22.",
  },
  {
    ghsa: 'GHSA-5pwf-qwq7-cwxj',
    paquet: 'domutils',
    reexamen: '2027-01-31',
    motif:
      "Avis du 2026-12 sur domutils (documents tres imbriques : temps " +
      "quadratique ou debordement de pile). domutils 3.2.2 arrive par " +
      "beasties 0.4.1, via css-select et htmlparser2. beasties est epingle " +
      "en version exacte par @angular/build 21.2.31 ; la version corrigee " +
      "(domutils 4.1, via beasties 0.5.7) n'arrive qu'avec Angular 22. Un " +
      "override beasties 0.5.7 a ete essaye le 2026-12-25 : npm ne " +
      "l'applique pas. beasties ne sert qu'au build du web, pour inliner " +
      "le CSS critique de notre propre index.html : rien de tout cela " +
      "n'est dans l'image de production, et aucune page recue d'un " +
      "utilisateur n'atteint ce code. A reexaminer au passage a Angular 22.",
  },
  {
    ghsa: 'GHSA-pvqx-4ghw-x6gp',
    paquet: 'domutils',
    reexamen: '2027-01-31',
    motif:
      "Avis du 2026-12 sur domutils (documents tres imbriques : temps " +
      "quadratique ou debordement de pile). domutils 3.2.2 arrive par " +
      "beasties 0.4.1, via css-select et htmlparser2. beasties est epingle " +
      "en version exacte par @angular/build 21.2.31 ; la version corrigee " +
      "(domutils 4.1, via beasties 0.5.7) n'arrive qu'avec Angular 22. Un " +
      "override beasties 0.5.7 a ete essaye le 2026-12-25 : npm ne " +
      "l'applique pas. beasties ne sert qu'au build du web, pour inliner " +
      "le CSS critique de notre propre index.html : rien de tout cela " +
      "n'est dans l'image de production, et aucune page recue d'un " +
      "utilisateur n'atteint ce code. A reexaminer au passage a Angular 22.",
  },
  {
    ghsa: 'GHSA-67qx-9g9r-35qr',
    paquet: 'domutils',
    reexamen: '2027-01-31',
    motif:
      "Avis du 2026-12 sur domutils (documents tres imbriques : temps " +
      "quadratique ou debordement de pile). domutils 3.2.2 arrive par " +
      "beasties 0.4.1, via css-select et htmlparser2. beasties est epingle " +
      "en version exacte par @angular/build 21.2.31 ; la version corrigee " +
      "(domutils 4.1, via beasties 0.5.7) n'arrive qu'avec Angular 22. Un " +
      "override beasties 0.5.7 a ete essaye le 2026-12-25 : npm ne " +
      "l'applique pas. beasties ne sert qu'au build du web, pour inliner " +
      "le CSS critique de notre propre index.html : rien de tout cela " +
      "n'est dans l'image de production, et aucune page recue d'un " +
      "utilisateur n'atteint ce code. A reexaminer au passage a Angular 22.",
  },
  {
    ghsa: 'GHSA-f763-mv98-7rv9',
    paquet: 'mysql2',
    reexamen: '2027-01-31',
    motif:
      "Injection SQL quand le serveur MySQL tourne en mode " +
      "NO_BACKSLASH_ESCAPES. Corrige par mysql2 3.25.0, mais prisma 7.10.1 " +
      "(derniere 7.x) epingle mysql2 3.24.4 en version exacte ; un override " +
      "essaye le 2026-12-25 n'est pas applique par npm, et Prisma 8 est " +
      "exclu. mysql2 n'est tire que par la CLI prisma, retiree de l'image " +
      "de production par le Dockerfile, et notre base est PostgreSQL : " +
      "mysql2 n'est jamais charge. A reexaminer avec la prochaine prisma.",
  },

  // Historique.
  //
  // Le 13/12/2026, les 3 exceptions cross-spawn (GHSA-ghv9-86vm-4v8m,
  // GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f : injections de commande et
  // d arguments sous Windows) sont retirees : le verrou passe a cross-spawn
  // 7.1.2, publie le 2026-11-29, le jour ou il a deux semaines.
  //
  // Le 12/12/2026, les 23 exceptions tar (GHSA-25mm-r35j-6hgm et la vague
  // du 2026-12-02 au 2026-12-07 : liens symboliques, en-tetes PAX forges,
  // archives qui epuisent la memoire) sont retirees : un override force tar
  // 8.0.2, publie le 2026-11-28, pour @capacitor/cli, pacote et node-gyp.
  // C est la seule version corrigee qui avait alors deux semaines.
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
  //
  // Le 31/12/2026, l exception ws GHSA-37g9-w4hg-h9qr est retiree :
  // engine.io-client 6.6.9 passe a ws ^8.23.0 et l override force ws 8.23.3
  // partout, client compris. js-yaml monte a 4.3.3 et 3.15.3
  // (GHSA-2xrw-5p2q-h55j), outillage de developpement seulement.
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
