# OmniCare — dossier de passation

> Écrit le **2026-11-19** pour qu'une personne, ou une IA, reprenne ce projet
> sans rien deviner. Mis à jour le **2026-11-24** (PR #196) : chaque chiffre a
> été recompté dans le dépôt ce jour-là.
>
> **Pour savoir ce qui reste à faire, allez directement à la section 9** : elle
> commence par la liste courte, en séparant ce qui revient au propriétaire et ce
> qui reste à développer.
>
> **Si ce fichier et le code se contredisent, le code a raison** : corrigez ce
> fichier.
>
> `docs/REPRISE-PROJET.md` reste la référence de fond — architecture, parcours
> métier, feuille de route. Mais il date du **2026-10-02** et ses compteurs
> sont périmés : il annonce 568 tests API et 21 tests web, il y en a
> aujourd'hui 3313 et 996. Lisez-le pour le *pourquoi*, pas pour les chiffres.

---

## 1. Ce qu'est le projet

Une plateforme de santé numérique pour la **Guinée**. Elle relie sur un dossier
unique : patients, agents de santé communautaire, hôpitaux, laboratoires,
médecins, pharmacies, livreurs à moto, compagnies d'assurance et
administrations.

La promesse : **le patient ne se déplace qu'une fois**. Analyses, consultation,
ordonnance, pharmacie, paiement et livraison suivent depuis son dossier.

Le produit s'appelle **OmniCare** ; le dépôt et beaucoup de fichiers portent
encore les noms historiques *KÈNÈYA* et *BaoBaoHealth*. Ce sont les mêmes.

**Le dépôt GitHub est public.** Aucun secret, aucune donnée réelle de patient,
aucune information personnelle ne doit y entrer — ni dans le code, ni dans les
tests, ni dans les messages de commit.

---

## 2. L'état au 2026-11-24

| | |
|---|---|
| Monorepo | npm workspaces : `apps/api`, `apps/web`, `packages/shared-types`. **Un seul `package-lock.json`, à la racine.** |
| API | Node 24, Express, TypeScript, Prisma 7 / PostgreSQL 16 — 45 fichiers de routes, 89 services |
| Web | Angular 21 **standalone + signaux + zoneless**, Angular Material, i18n maison FR/EN — 106 composants dans `features/`, **quatre applications** (la V1 et les trois espaces de la V2, section 6) |
| Modèle | **89 modèles Prisma, 53 enums, 101 migrations, 15 rôles** |
| Tests API | **3313 tests, 156 suites** (Jest 30) |
| Tests web | **996 tests, 128 fichiers** (Vitest 4) |
| Feuille de route | **74 faites, 13 partielles, 11 restantes, 1 abandonnée sur 99** ; P0, P1, P3, P5 et P9 finis, P6 n'a plus qu'une case partielle |
| Hébergement | VPS **Hostinger** piloté par **Dokploy**, tout en conteneurs Docker. Domaine `pariso.tech` chez Hostinger |
| En ligne | `omnicare.pariso.tech` (**encore la V1**, ouverte à tous), `pro.omnicare.pariso.tech` et `admin.omnicare.pariso.tech` (V2, depuis le 2026-11-22) |

Branche de référence : **`main`**. Le travail se fait sur une branche par sujet,
poussée, puis fusionnée par pull request.

---

## 3. Comment travailler ici

### Démarrer

```bash
npm ci                     # à la racine, installe les trois workspaces
npm run dev                # API + web ensemble
```

### Les commandes qui comptent

```bash
# API — depuis apps/api
npx tsc --noEmit                                   # types
npx jest --silent                                  # 3253 tests
npx jest tests/<fichier>.test.ts                   # une suite

# Web — depuis apps/web
npm test -- --watch=false                          # 956 tests
npx ng test baobaoheath-web --include='src/app/features/x/x.spec.ts' --watch=false
npm run build                                      # la V1
npm run build:front && npm run build:pro && npm run build:admin   # les trois espaces

# Racine
node scripts/audit-gate.mjs                        # portillon de sécurité
```

**Les trois doivent passer avant tout commit** : types, tests, build.

**Une commande `ng` nomme toujours son projet** depuis la V2 (section 5).

### Le portillon d'audit

`scripts/audit-gate.mjs` fait échouer la CI sur tout avis **high** ou
**critical** de `npm audit`. Il n'y a aujourd'hui **aucune exception en cours**.
Si une faille sans correctif amont apparaît, on l'ajoute dans `EXCEPTIONS` avec
son identifiant GHSA, une date de réexamen et **un motif écrit qui explique
pourquoi elle ne nous expose pas** — pas seulement qu'elle gêne.

---

## 4. Les règles, sans exception

### Git

- **Jamais `git add -A`.** On ajoute les fichiers un par un, explicitement.
- Les messages de commit sont en **français**, à l'impératif, forme
  `type(portee): resume`. Ils décrivent le défaut corrigé et pourquoi.
- **Aucune mention d'une IA, d'un assistant ou d'un outil de génération** dans
  un message de commit, un push ou un texte de pull request. Pas de ligne
  `Co-Authored-By`, pas d'emoji, aucune information personnelle.
- Une branche par sujet, jamais de travail direct sur `main`.

### Fins de ligne et encodage

- `.ts`, `.html`, `.scss`, `.json` : **CRLF**, UTF-8 **sans BOM**.
- `schema.prisma` et `migrations/*.sql` : **LF**.
- Un fichier neuf écrit en LF casse les outils qui cherchent une ancre sur
  plusieurs lignes, et produit un diff entier au prochain checkout. Vérifiez.

### Internationalisation

- **Aucun texte en dur dans un gabarit.** Tout passe par le pipe `translate`.
- Toute clé ajoutée va dans **`apps/web/src/app/shared/i18n/fr.json` ET
  `en.json`**, au même endroit de l'arborescence.
- Les deux catalogues doivent rester du JSON valide et porter exactement les
  mêmes clés. Une clé absente s'affiche telle quelle à l'écran : l'utilisateur
  lit `PUBLIC.LIVREUR_REQUEST.SUBMIT` sur un bouton.
- Insérez par **manipulation textuelle** avec des ancres, jamais par
  `JSON.parse` + `JSON.stringify` : reformater le catalogue entier produit un
  diff de 4000 lignes où la vraie modification devient invisible.

### Tests

- API : **Jest**. Web : **Vitest** — `vi.fn()`, jamais `jasmine.createSpy()`.
- Les composants se montent avec `provideZonelessChangeDetection()`, et
  `provideRouter([])` dès qu'un gabarit contient un `routerLink`.
- **Un test ne se modifie pas pour le faire passer.** S'il casse, c'est le code
  nouveau qui est en cause — sauf si la règle métier a changé, et alors on
  corrige le test en disant pourquoi dans le commit.
- Les commentaires de test expliquent **quel défaut réel** ils empêchent de
  revenir, pas ce que fait la ligne suivante.

### Ce qu'on ne touche pas sans accord explicite

- `apps/api/prisma/schema.prisma` et les migrations existantes.
- `withFieldEncryption`, `DB_ENCRYPTION_KEY`, `reset-demo-passwords.ts`.
- `features/patient/dossier/`.
- `npm audit fix --force` et Prisma 8 : interdits.
- Les mots de passe ne s'affichent jamais, nulle part.
- **Une dépendance npm nouvelle** s'installe en version exacte, publiée depuis
  **au moins deux semaines** — ses dépendances transitives comprises. C'est
  ce qui a fait écarter `read-excel-file` (une dépendance publiée cinq jours
  plus tôt) : le `.xlsx` du catalogue se lit avec `fflate`, déjà présent, et
  l'analyseur XML du navigateur (`shared/utils/tableur.ts`).

---

## 5. Les pièges qui ont déjà coûté cher

### Angular : le `computed` figé

Un `computed()` qui lit une **propriété ordinaire** (non-signal) n'a aucune
dépendance réactive : il est évalué une fois, puis figé pour toujours. Dans ce
cas, écrivez une **méthode**.

> Vécu : `exigeUnDossier` était un `computed` lisant `newStructure.type`.
> Choisir « Clinique » ne faisait pas apparaître le dossier réglementaire,
> l'écran laissait partir la création, et le serveur la refusait sur des champs
> qu'il n'avait jamais montrés.

### Angular : l'identité des entrées

Angular compare les entrées de composant **par identité**, et n'accepte pas de
comparateur sur une entrée. Un parent qui construit un tableau avec `.map()`
dans une méthode produit une valeur neuve à chaque détection de changement :
tout ce qui lit cette entrée se rejoue en boucle.

> Vécu : la correction du `computed` figé ci-dessus a introduit ce défaut. Un
> fichier joint était effacé à l'instant où on le choisissait, et la détection
> de changement bouclait (NG0103). La parade : interposer un
> `computed(() => this.entree(), { equal: comparaisonDeContenu })` — `computed`,
> lui, accepte une égalité.

### Prisma : l'index trigramme

`medicaments_recherche_trgm` existe en base mais **n'est pas déclaré dans
`schema.prisma`**. Prisma ne le connaît donc pas, et **chaque migration générée
veut le supprimer**. Retirez ce `DROP INDEX` à la main avant d'appliquer une
migration, sinon la recherche de médicaments tombe en production.

**Même règle pour `commandes_origine_par_ordonnance`** (migration
`20261120180000_commande_prise_partielle`) : un index unique **partiel**
(`WHERE "idCommandeOrigine" IS NULL`), écrit en SQL brut parce que Prisma ne
sait pas les déclarer. Il garantit **une seule commande d'origine par
ordonnance** depuis que les reliquats y ont droit à plusieurs commandes. Si une
migration générée propose de le supprimer, retirez la ligne : sans lui, deux
lancements simultanés feraient deux commandes complètes pour la même
ordonnance.

### Prisma : ne pas lancer `prisma format`

Il réaligne **tout** `schema.prisma` : une modification de trois lignes devient
un diff de plusieurs dizaines, qui entre en conflit avec chaque branche ouverte.
Ajoutez les champs à la main, alignés sur leurs voisins, puis
`npx prisma validate`. Pour générer la migration, `prisma migrate diff
--from-config-datasource --to-schema prisma/schema.prisma --script` contre une
base jetable où toutes les migrations sont appliquées, puis retirez le
`DROP INDEX` de l'index trigramme (ci-dessus).

### Prisma : retirer le `DROP INDEX` par son texte, jamais par sa place

Le `DROP INDEX "medicaments_recherche_trgm"` n'est **pas toujours en tête** du
script généré. Le 2026-11-22, il a été coupé avec `sed '1,3d'` en supposant
qu'il ouvrait le fichier : il était au milieu. La migration est partie à
moitié sur la base locale et a **supprimé l'index**. Remède appliqué :
recréer l'index (`CREATE INDEX IF NOT EXISTS "medicaments_recherche_trgm" ON
"medicaments" USING gin ("rechercheTexte" gin_trgm_ops)`), marquer la
migration `prisma migrate resolve --rolled-back <nom>`, la réécrire, la
rejouer.

D'où trois règles :

- filtrez **la ligne qui porte ce texte**, ou écrivez la migration à la main
  en relisant le script ligne par ligne ;
- un ajout de valeur d'énumération s'écrit `ALTER TYPE … ADD VALUE IF NOT
  EXISTS` : une migration interrompue peut l'avoir déjà ajoutée, et
  `ADD VALUE` ne se défait pas ;
- avant de pousser, **jouez toutes les migrations sur une base neuve**
  (conteneur `postgres:16` jetable) et vérifiez que `migrate diff` ne montre
  plus que l'écart connu de l'index trigramme.

### Angular : plusieurs applications, toujours nommer le projet

L'espace de travail compte quatre projets : `baobaoheath-web` (la V1),
`omnicare-front`, `omnicare-pro`, `omnicare-admin`. Une commande `ng build`,
`ng serve` ou `ng test` **sans nom de projet échoue** (« Cannot determine
project for command »). C'est arrivé en CI le 2026-11-22 ; le Dockerfile de
production, qui passe par `npm run build`, aurait cassé de la même façon au
déploiement. Les scripts de `apps/web/package.json` nomment leur projet, et
`commandes-ng.spec.ts` refuse une commande qui ne le fait pas.

**Deux `ng serve` lancés en même temps** se bloquent sur « Building... » : ils
se disputent le cache de compilation. Lancez-les l'un après l'autre.

### Configuration : une variable facultative ne doit jamais arrêter l'API

Le 2026-11-22 vers 23 h 26, `PRO_URL` et `ADMIN_URL` mal saisies dans Dokploy
ont empêché l'API de démarrer : **toute la plateforme**, site public compris,
est restée sans serveur jusqu'à la correction des deux lignes dans Dokploy.
Ces adresses ne servent qu'aux liens des courriels.
`src/config/adresse-facultative.ts` retire désormais guillemets et espaces, et
ignore une adresse invalide avec un avertissement.

Deux leçons : **une variable facultative se valide sans jamais pouvoir arrêter
le démarrage** ; et avec la version de zod du projet, un champ dont la sortie
peut être vide n'est pas pour autant facultatif dans un `z.object` (« expected
nonoptional ») - la première version de la correction a fait tomber toute la
CI faute de `PRO_URL`. **Testez une règle de configuration dans un objet**,
comme dans `env.ts`, pas seule.

### Commandes : le stock vérifié, et la prise partielle

Quand une commande arrive, chaque ligne est confrontée au stock de la
pharmacie (`disponibilite-stock.service.ts`) : **seuls les lots non périmés
comptent**, une ligne est disponible, insuffisante ou absente, et un
**équivalent** (même DCI, même dosage, comparés sans casse ni espaces) est
**signalé, jamais substitué**. Le bilan éclaire, il ne décide pas.

La pharmacie peut **prendre tout**, **proposer une partie** ou **refuser**. Une
proposition réserve la commande (`ATTENTE_ACCORD_PATIENT`) ; le patient choisit
sous **deux heures** (`DELAI_REPONSE_PARTIELLE_MINUTES`) :

| Choix | Suite |
|---|---|
| Accepter et relancer | la commande ne sert plus que les lignes proposées (`lignesOrdonnance`) ; le manquant devient un **reliquat**, seconde commande sur la même ordonnance (`idCommandeOrigine`), appelée sans la pharmacie d'origine |
| Accepter seul | même chose, sans reliquat |
| Refuser, ou pas de réponse | retour au quartier ; la pharmacie qui a proposé n'est plus sollicitée, et le délai final repart du retour |

`lignesOrdonnance` vide veut dire « toutes les lignes » : c'est le cas de
toute commande antérieure. Le chiffrage, la vue et le stock ne lisent que les
lignes servies. Les notifications ne nomment aucun produit (P9).

### Connexion : l'email est obligatoire pour les professionnels

Seuls **PATIENT** et **LIVREUR** peuvent se connecter avec leur téléphone. Tous
les autres rôles doivent utiliser leur **email professionnel**, et reçoivent
ensuite un **code à usage unique par email**. Sans expéditeur configuré
(`BREVO_API_KEY`, `EMAIL_EXPEDITEUR`), ils ne peuvent pas se connecter du tout.

### Windows : Vitest et la casse de la lettre du lecteur

Lancé depuis `c:\Pricemou\...` (c minuscule), `ng test` peut échouer sur
**toutes** les suites avec « Vitest failed to find the runner » — y compris
celles que personne n'a touchées. Le même lancement depuis `C:\Pricemou\...`
passe. Vitest charge alors deux fois son propre module. Avant de chercher une
erreur dans le code, relancez depuis un chemin en `C:` majuscule
(`Set-Location C:\Pricemou\...` sous PowerShell). Vider le cache Angular n'y
change rien.

### Windows : Git Bash cache les `\r`

`sed`, `od` et `cat -A` lancés depuis Git Bash peuvent montrer un fichier en LF
alors qu'il est en CRLF — les catalogues `fr.json` et `en.json` le sont. Un
script qui cherche `"\n    \"CLE\""` ne trouve alors rien. Pour une
manipulation textuelle, lisez le fichier en Python avec `newline=''`,
normalisez en `\n`, et rétablissez le CRLF à l'écriture. `git ls-files --eol`
dit la vérité.

**Et `sed -i` de Git Bash retire les `\r` du fichier entier** : une seule
ligne modifiée, et tout le fichier passe en LF (constaté deux fois le
2026-11-21, sur un service et sur la feuille de route). Git le signale par
« LF will be replaced by CRLF ». Même remède : Python, ou l'outil d'édition.

### Une API locale restée ouverte fausse les essais

Arrêter une tâche de fond (`npx tsx src/index.ts`) ne ferme pas toujours le
processus Node qu'elle a lancé : il garde le port 3000, et la nouvelle API
s'arrête sur `EADDRINUSE` sans que rien ne le signale à l'écran. **Les essais
partent alors vers l'ancien code.**

> Vécu le 2026-11-23 : l'essai du mot de passe oublié a d'abord tourné contre
> l'API de l'après-midi ; le code de développement n'apparaissait pas. Avant
> un essai, vérifier qui tient le port (`netstat -ano | findstr :3000`) et
> fermer le processus `tsx` resté ouvert.

De même, **Docker Desktop arrêté** (base et Redis locaux) : l'API démarre, ses
tâches planifiées échouent, et elle s'arrête au bout de quelques secondes sur
`unhandledRejection`. Les pages de connexion, elles, s'affichent sans API.

### Dokploy : ne jamais nettoyer les volumes

Dans Dokploy, **Settings → Web Server → Space** propose plusieurs nettoyages.
**« Clean unused images »** et **« Clean Docker Builder »** sont sans risque.
**« Clean unused volumes »** et **« Clean all »** effacent tout volume
qu'aucun conteneur n'utilise à cet instant : si les conteneurs d'OmniCare sont
arrêtés, **la base et les fichiers déposés disparaissent**.

> Vécu le 2026-11-24 : « Clean unused volumes » a été cliqué par erreur pendant
> un déploiement bloqué. Les conteneurs tournaient encore : rien n'a été perdu
> (vérifié en ligne : identité, produits, logo). C'est la raison de plus pour
> mettre les sauvegardes en service (section 9).

### Un déploiement bloqué : une fusion à la fois

Chaque fusion sur `main` lance un déploiement, qui construit **en parallèle**
les trois sites (trois compilations Angular) et l'API sur un serveur de 8 Go.
Le 2026-11-24, celui de la PR #193 est resté « Running » une heure, arrêté au
milieu des compilations ; pendant ce temps, deux tâches planifiées ont échoué,
la base ne répondant plus. Le site restait en ligne sur l'ancienne version.

Ce qui a débloqué : **Kill Build**, nettoyage des images et du cache de
construction, puis **un seul** « Deploy ». **Ne pas fusionner deux PR coup sur
coup** : attendre que le déploiement de l'une soit vert. Si le blocage revient,
construire les sites l'un après l'autre (piste notée en section 9).

### Le message « Identifiants invalides » ne dit pas lequel

Il couvre deux cas : compte introuvable **et** mot de passe refusé. Pour les
distinguer, lisez `evenements_connexion` : quand le compte est introuvable,
`idUtilisateur` est nul ; quand c'est le mot de passe, il est renseigné.

---

## 6. Les règles métier structurantes

### Le dossier réglementaire

**Toute structure fournit ses pièces à la création**, sans exception et sans
pièce facultative. La création est refusée tant que le dossier est incomplet.
Ce qui est exigé dépend du type (`PIECES_REQUISES` dans
`apps/api/src/services/piece-agrement.service.ts`) :

| Type | Pièces |
|---|---|
| Pharmacie, clinique, laboratoire | agrément de création, agrément d'exploitation, diplôme du responsable, inscription à l'ordre |
| Hôpitaux publics (préfectoral, régional, CHU) | acte de création, diplôme, inscription à l'ordre |
| Poste et centre de santé | acte de création, diplôme |
| Assurance | **neuf pièces** (depuis le 2026-11-21) : agrément de la Banque Centrale, extrait RCCM, statuts de la société ; pour l'administrateur de la compagnie, carte d'identité, passeport, certificat de résidence, extrait de casier judiciaire, mandat de la compagnie qui le désigne, et photo d'identité (JPEG ou PNG, la seule pièce qui ne soit pas un PDF — `PIECES_IMAGE`) |

Les structures publiques n'ont **ni RCCM ni agrément d'exploitation** : le
serveur efface ces champs s'ils arrivent, et la même pièce porte un libellé
différent selon le type — « agrément de création » pour une officine, « acte de
création » pour un CHU.

Les pièces vivent dans `stockage-prive/`, **jamais** dans `uploads/` qui est
servi sans authentification. Chaque lecture passe par une route gardée et est
journalisée.

### Le rôle du responsable suit le métier de sa structure

Écrit **à un seul endroit** : `roleDuResponsable()` dans
`apps/api/src/utils/officine.util.ts`. Les trois portes de création le lisent.

| Structure | Rôle | En plus |
|---|---|---|
| Pharmacie | `PHARMACIEN` | profil d'officine `TITULAIRE`, `estResponsable: true` |
| Assurance | `ASSUREUR` | — |
| Tout le reste | `ADMIN_STRUCTURE` | — |

**Le rôle seul ne suffit pas pour une officine** : l'adjoint, le préparateur et
le caissier portent le même rôle que le titulaire. C'est le profil qui les
distingue, et le serveur reconnaît le titulaire à **ses deux marques** —
`estResponsable` ou `roleOfficine === 'TITULAIRE'` — parce que le menu du
navigateur filtre sur la seconde et que diverger exposerait à un écran vide.

### Le partenariat

`estPartenaire` décide quelles officines reçoivent les appels de commande du
quartier. Il est posé **à la création**, et se retire depuis le menu de la ligne
dans l'écran admin des structures (administration nationale seulement).
`partenaireDepuis` retient la date et s'efface au retrait.

### Les demandes d'agrément

Une structure privée peut candidater **sans compte** depuis
`/demande-agrement`. **Une compagnie d'assurance aussi, depuis le 2026-11-20** :
la tuile « Inscrire mon assurance » de l'accueil ouvre le même formulaire déjà
réglé (`?type=ASSURANCE`). Elle y propose le code de ses cartes (unique, vérifié
dès le dépôt contre les compagnies existantes et les demandes en cours) et son
mode d'échange ; sa seule référence d'agrément est celle de la BCRG, sans arrêté
d'exploitation. Ses pièces sont celles de la création directe.

**Chaque action de l'administration porte un motif, envoyé par courriel au
responsable** — mise en vérification, validation, refus, pour tous les types —
et s'inscrit dans l'historique du dossier (`evenements_demande_agrement`) avec
son auteur et **le sort du courriel** (`emailEnvoye`, posé après l'envoi,
jamais avant). La mise en vérification se répète : chaque fois, un nouveau
motif. La validation d'une assurance crée dans la même transaction la
structure, la compagnie (au code éventuellement corrigé par l'agent) et le
compte `ASSUREUR` ; le courriel de validation porte le motif, les identifiants
et le code retenu. Le mot de passe ne sort jamais dans la réponse : si le
courriel échoue, l'écran et l'historique le disent, et c'est à l'administration
de prévenir le responsable.

### La pharmacie d'un hôpital

**L'administrateur d'un hôpital ne crée plus sa pharmacie : il la demande**
(depuis le 2026-11-21). Avant, il ouvrait seul une officine et le compte de son
titulaire, sans que l'administration de la plateforme l'ait jamais vue passer.

- Seuls les hôpitaux (préfectoral, régional, CHU) et les cliniques peuvent la
  demander (`estStructureHospitaliere`), depuis leur page Pharmacies :
  `POST /admin-structure/pharmacies/demandes`. La création directe,
  `POST /admin-structure/pharmacies`, est réservée au super admin.
- La demande est une `DemandeAgrement` ordinaire, avec deux colonnes en plus :
  `idStructureParente` (l'hôpital) et `idDeposePar` (l'administrateur). Elle
  arrive dans l'écran d'examen avec les autres, marquée « Pharmacie de … ».
- **Aucune pièce n'est exigée** : la pharmacie opère sous l'autorisation de son
  hôpital (`piecesExigees`, qui renvoie à `SOUS_AUTORISATION_DU_PARENT`). Le
  dossier se montre donc complet sans pièce.
- **Aucun mot de passe n'est reçu ni gardé** au dépôt. L'adresse du titulaire
  est obligatoire : ses identifiants y partent à la validation.
- **Les courriels vont à l'administrateur qui a déposé la demande**, pas au
  pharmacien, qui n'a rien déposé : accusé de réception, puis chaque étape avec
  son motif (`envoyerSuiviPharmacieHospitaliere`). À la validation, le
  titulaire reçoit ses identifiants, et l'administrateur la décision sans eux.
  Un administrateur sans adresse suit sa demande à l'écran, où s'affichent
  l'état et le dernier motif (`GET /admin-structure/pharmacies/demandes`).
- La validation crée la pharmacie **fille de l'hôpital**, partenaire, et son
  titulaire (`PHARMACIEN`, profil `TITULAIRE`). Elle est refusée si l'hôpital
  a été désactivé entre-temps.
- Deux demandes ouvertes pour le même nom dans le même hôpital, à la casse
  près, sont refusées.

### La candidature des livreurs

**Tout livreur a un dossier, quelle que soit la porte.** Six pièces — carte
d'identité recto et verso, permis, carte grise, assurance, certificat de
résidence —, photo (JPEG, PNG) ou PDF, 5 Mo maximum, **vérifiées dans leurs
octets** (`typeMimeReel`), jamais sur l'en-tête du navigateur. Majeur, sexe `M`
ou `F`, quartier obligatoire (le profil livreur ne sait pas s'en passer).

- **Dépôt public** : `/devenir-livreur` → `POST /livreurs/candidatures`, sans
  compte, limité à dix par heure. Refuse un téléphone déjà porté par un compte
  ou dont un dossier est en cours. **Aucun compte n'est créé au dépôt.**
- **Examen** : `/admin/candidatures-livreurs`, ouvert aux mêmes rôles que
  `/admin/livreurs` (`SUPER_ADMIN`, `ADMIN_NATIONAL`, `ADMIN_REGIONAL`).
  Prise en charge, validation (crée le compte `LIVREUR` et son profil), refus
  avec motif d'au moins dix caractères. Une décision ne se reprend pas, et la
  mise à jour porte le statut dans son filtre : deux agents ne décident pas
  le même dossier.
- **Création par l'administration** : `POST /comptes/livreurs` exige les
  mêmes six pièces et enregistre un dossier **déjà validé**
  (`deposeParAdministration`). Les deux portes n'exigent pas moins l'une que
  l'autre.
- **Mot de passe temporaire** : par courriel si le livreur a un email, et il
  n'est alors **pas** rendu à l'agent. Sans email, ou si l'envoi échoue, il
  est rendu **une fois** et affiché sur la page — pas dans la fenêtre du
  dossier — jusqu'à ce que l'agent dise l'avoir noté. Les SMS ne partent pas
  encore : sans ce repli, un motard sans email n'apprendrait jamais son mot
  de passe. Un livreur se connecte par téléphone, sans code par email, qu'il
  ait une adresse ou non.

Le code est dans `apps/api/src/services/candidature-livreur.service.ts` et,
côté web, `core/services/candidature-livreur.service.ts`, qui porte aussi le
contrôle des fichiers partagé par les deux écrans. Les pièces vivent dans
`stockage-prive/livreurs/`.

### L'accès du médecin à l'historique du patient

**La visite se soigne sans rien demander ; l'historique suit l'accord du
patient.** Le médecin d'un rendez-vous voit l'épisode, le rendez-vous, la
consultation du jour et les analyses de cette visite. Au-delà, il lui faut
l'accord du patient, donné à ce médecin pour cet épisode : consultations
passées (toutes structures), fiche médicale, résultats suivis, vaccinations,
export FHIR.

| Moment | Ce qui se passe |
|---|---|
| Rendez-vous fixé (`fixerRendezVous`, `accepterDemande`) | une demande `DEMANDEE` est créée, avec une notification et un courriel au patient s'il a une adresse. Elle n'est pas refaite pour un même épisode. Si elle échoue, le rendez-vous est quand même pris. |
| Le patient répond (`/patient/acces-dossier`) | accepter, refuser, ou retirer plus tard (effet immédiat). Il peut accorder après un refus ou un retrait. |
| Durée | jusqu'à la clôture de l'épisode, **plus trente jours** (`JOURS_APRES_CLOTURE`) |
| Sans réponse | le médecin relance, **une fois par jour au plus** |
| Urgence | le bris de glace, inchangé : déclaré, notifié, relu |

Le courriel **ne permet pas d'accepter** : son lien ouvre l'application, où le
patient se connecte. Un courriel transféré ne doit pas suffire à ouvrir un
dossier. Ni le courriel ni la notification ne nomment la structure.

La règle est écrite une seule fois, dans `acces-dossier.service.ts`
(`peutLireHistorique`, `filtrePatientsLisibles`), puis posée sur les lectures
existantes : fiche patient, recherche par QR, liste des patients, résultats
suivis, export FHIR. **Elle ne vise que le rôle `MEDECIN`** : l'ASC et
l'administration gardent leurs règles. La lecture d'une consultation par son
identifiant reste ouverte à la structure ; c'est un choix, pas un oubli.

### Les couleurs de l'interface, par structure

**Une structure, une palette**, choisie par son responsable (administrateur,
titulaire d'officine, assureur) depuis « Apparence ». Tout son personnel la
voit dès son chargement suivant ; le responsable la voit changer sous ses yeux.
Les patients, l'administration nationale et les pages publiques gardent le
vert d'origine.

- **Une liste fermée** (`PALETTES_STRUCTURE`, shared-types) : Émeraude,
  Océan, Indigo, Sarcelle, Améthyste, Ardoise. Pas de rouge ni d'orange :
  ce sont les couleurs du danger et de l'avertissement. Le serveur refuse tout
  autre nom.
- **Construites, pas choisies à l'œil** : chaque palette reprend les
  luminosités de l'émeraude (en OKLCH) et change seulement la teinte.
  `core/theme/palettes-structure.spec.ts` remesure les contrastes (WCAG AA, en
  clair et en sombre, Material compris) : une couleur retouchée à la main qui
  rendrait un texte difficile à lire ne passe pas.
- **Rien n'est recompilé** : la palette pose `data-palette` et une feuille
  de style sur `<html>`, qui redéfinit les jetons `--bb-*` et `--mat-sys-*`.
  Émeraude ne pose rien : c'est la feuille de style elle-même.
- **Les couleurs sémantiques ne bougent jamais** (`--bb-success`, `danger`,
  `warning`, `info`). Pour une teinte de marque (étiquette, survol, liseré),
  utilisez `--bb-accent-bg` / `--bb-accent-border`, **pas** `--bb-success-bg` :
  ils ont la même valeur en émeraude, mais seul le premier suit la palette.
  De même, n'écrivez plus de vert en dur : `var(--bb-primary)`,
  `var(--bb-bright)`, ou `color-mix(in srgb, var(--bb-bright) 14%, transparent)`
  pour une transparence.

### Les images des pages publiques

Le super-admin les remplace depuis **Paramètres > Images**, emplacement par
emplacement : la photo de la page d'accueil, celle des écrans de connexion,
et une par étape de « Comment ça marche » (neuf en tout,
`EMPLACEMENTS_VISUELS`). Il change l'image, pas la page : le cadrage reste
celui du CSS (`object-fit: cover`).

- **Rien n'est gardé tel que reçu.** L'API refuse une image trop petite pour
  son emplacement (elle serait floue) ou trop allongée, la redresse, la
  réduit, la convertit en WebP et en fait une version pour petits écrans
  (`visuels.service.ts`). L'original et ses métadonnées (lieu de prise de vue)
  ne sont jamais écrits. Pas de SVG : ce sont des photos.
- **Une adresse d'image ne se saisit pas** : seul le téléversement en
  enregistre une, avec un chemin qu'il fabrique. Le PUT des paramètres ne
  laisse pas passer la section `visuels`.
- **L'image remplacée reste servie dix minutes** (`DELAI_CONSERVATION_MS`),
  puis part au changement suivant : `/parametres/publics` reste une minute
  dans les navigateurs, et une suppression immédiate afficherait une image
  cassée à qui vient de charger la page.
- **Les images d'origine** sont déclarées dans
  `shared/utils/visuels-publics.ts`, qui sert aussi de repli tant que l'API
  n'a pas répondu. Une étape sans photo garde son icône.
- Les fichiers vivent dans `uploads/visuels/`, donc dans le volume
  `api_uploads` : ils survivent aux redéploiements, mais ne sont pas dans la
  sauvegarde de la base (section 7).

### Le directeur travaille dans l'espace de son établissement

**Pas d'interface à part** (depuis le 2026-11-21). Comme le titulaire d'une
officine, qui tient son comptoir et gère son officine depuis l'espace
pharmacie, le directeur (`ADMIN_STRUCTURE`) entre dans l'espace de son
personnel et y voit **en plus** les menus de gestion. Ses droits ne changent
pas : tout, sauf le soin.

| Structure | Espace | Ce que le directeur voit en plus |
|---|---|---|
| Poste, centre, hôpitaux, CHU, clinique | `/hopital` (celui de l'accueil) | pilotage, laboratoire de l'établissement (`/hopital/laboratoire/...`), agents, services, pharmacies et assurances (hospitalières), laboratoires conseillés, dossier, apparence |
| Laboratoire | `/laboratoire` | pilotage, agents, dossier, apparence |

- **Le rôle choisit l'espace et les menus ; le type de structure choisit
  l'espace du seul directeur** (`core/navigation/menu-directeur.ts` :
  `espaceDuDirecteur`, `rubriquesDirecteur`). La coquille de l'espace
  (`hopital-layout`, `labo-layout`) montre au personnel son menu d'un seul
  tenant, au directeur ses rubriques.
- Les pages de gestion sont déclarées une fois
  (`features/admin-structure/pages-directeur.routes.ts`) et montées dans les
  deux espaces, gardées par `roleGuard` : le personnel qui tape leur adresse est
  renvoyé à son accueil.
- **Les anciennes adresses `/admin-structure/...` mènent à l'écran
  équivalent** (`traduireAncienneAdresse`, `ancienneAdresseDirecteurGuard`) :
  un favori ou un lien reçu continue de marcher. Un directeur qui tape
  l'adresse de l'autre espace est ramené à son pilotage
  (`espaceDirecteurGuard`).
- La structure du directeur est lue une fois par compte
  (`DirecteurService`, `GET /admin-structure/ma-structure`) : l'API garde ses
  routes `/admin-structure/...`, seule l'interface a changé.
- **Les écrans de l'accueil et du laboratoire** partent d'une racine injectée
  (`core/navigation/racines.ts` : `RACINE_ACCUEIL`, `RACINE_LABO`) au lieu d'un
  chemin écrit en dur : le laboratoire d'un hôpital vit sous
  `/hopital/laboratoire`. **Tout nouveau lien de ces écrans doit partir de
  `racine`.**

Aucun acte de soin ne lui est proposé : ni prescription, ni clôture, ni
saisie, validation ou impression de résultats. L'API les lui refuse de toute
façon.

### La structure à la place de la plateforme

**Le nom de la plateforme n'apparaît que chez son administration** (super
admin, administrations nationale et régionale), et sur les pages publiques.
Partout ailleurs, l'interface porte la structure :

- **le personnel** : le nom et le logo de son établissement en tête de la
  barre latérale, et dans l'onglet du navigateur ;
- **le patient** : sa structure par défaut (`idStructurePreferee`, celle où
  partent ses demandes de rendez-vous), pour la lui rappeler. Il garde les
  couleurs d'origine : une palette est celle d'une équipe ;
- **sans structure** (patient qui n'en a pas, livreur) : « Mon espace
  santé », « Espace livreur ».

`/auth/me` porte `structure` (`apparence.service.ts`, `espaceDeLUtilisateur`)
; la barre latérale l'affiche avec `<app-brand portee="espace">`. Sans logo,
un **monogramme** : les initiales (`CHU` pour « CHU Donka », `CP` pour
« Clinique Pasteur »), aux couleurs de la palette. **Un logo qui ne se charge
pas** (fichier perdu, réseau coupé) laisse place au monogramme, jamais à une
image cassée ; il est de nouveau essayé quand le logo change.

**Le logo** se téléverse depuis Apparence, par le responsable. Il est stocké
dans `StructureSante.photoUrl` (champ jusque-là inutilisé), réduit à 512 px
en PNG, dans `uploads/structures/`.

**Les documents imprimés** (ordonnance, compte rendu, bon d'examen, reçu)
portent en tête la structure qui les émet : nom, logo, téléphone, adresse
(`document-emetteur.service.ts`). Une ligne discrète en pied de page dit où les
vérifier : le site de la plateforme, sinon son nom.

### L'administrateur de structure et le secret médical

**L'administrateur dirige tout, sauf le soin.** Il voit les admissions, les
rendez-vous, les épisodes, le plateau et la file du laboratoire, l'avancement
des analyses. Il ne lit ni les consultations, ni la fiche médicale, ni les
résultats, ni les commentaires du laboratoire ou du médecin, et ne fait aucun
acte de soin (prescrire, ouvrir une consultation, clore une prise en charge,
saisir un résultat). S'il est aussi médecin, il a un compte médecin à part.

- **Le filtre est posé une fois, sur le routeur** :
  `sansValeursDAnalysePour(...)` (`middlewares/secret-medical.middleware.ts`)
  retire les valeurs et les commentaires cliniques de **toute** réponse JSON
  de l'accueil (`/hopital`, pour l'accueil et l'administration) et du
  laboratoire (`/laboratoire`, pour l'administration). Une nouvelle route de
  ces routeurs en hérite sans rien faire.
- **Les routes de soin ne laissent plus passer `ADMIN_STRUCTURE`** :
  actes médicaux de l'hôpital, saisie et compte rendu du laboratoire, espace
  médecin, consultations, fiche patient, résultats, export FHIR,
  synchronisation hors ligne, rappels de vaccination nominatifs.
- **L'alerte « résultat critique en attente » est un contenu médical** : sans
  valeur, elle dit pourtant l'état du patient. Le même filtre ramène
  `alerteCritiqueEnAttente` à faux pour l'accueil et l'administration.
- Ce qui lui reste ouvert : son administration, les chiffres (statistiques,
  couverture vaccinale), la relecture des accès d'urgence de son personnel.

### Le personnel : des métiers, pas des rôles

L'administrateur crée **un métier** : médecin généraliste, médecin spécialiste
(avec sa spécialité), chirurgien-dentiste, agent d'accueil, technicien de
laboratoire, agents de santé communautaire. Le métier se traduit en rôle
technique côté serveur ; un dentiste ou un pédiatre ont les écrans du médecin.

- **Les spécialités sont une liste fermée** de vingt-deux codes
  (`SPECIALITES_MEDICALES`, dans `shared-types`), traduits. Les spécialités
  saisies à la main avant la liste sont reconnues (`normaliserSpecialite`,
  `utils/specialite.util.ts`) ; un texte inconnu reste tel quel.
- **Seuls les métiers du type de structure sont proposés, et l'API refuse le
  reste** (`rolesCreablesPour`) : pas d'agent communautaire à l'hôpital, des
  techniciens seuls au laboratoire, plus aucun compte pharmacien créé par
  l'administrateur.
- Changer le numéro d'ordre retire sa vérification au registre, qui ne valait
  que pour l'ancien numéro.
- Un compte désactivé reste dans la liste et se réactive.
- Réinitialiser un mot de passe : temporaire, envoyé par courriel et montré une
  seule fois ; toutes les sessions de l'agent sont fermées.
- Sage-femme et infirmier sont des métiers à part entière (ci-dessous).

### La sage-femme : les écrans et les actes du médecin

Rôle `SAGE_FEMME`. Elle consulte, prescrit, demande des analyses, libère des
résultats, clôt une prise en charge, tient son agenda et lit l'historique sur
l'accord de la patiente : **les droits du médecin**, dans l'espace `/medecin`,
étiqueté « Sage-femme ».

- **Une seule liste des praticiens** (`utils/praticien.util.ts` :
  `ROLES_PRATICIENS`, `estPraticien`), lue par toutes les gardes de route et
  les services. `tests/role-sage-femme.test.ts` fait tomber toute garde qui
  s'ouvrirait au médecin sans s'ouvrir à elle, et tout service qui comparerait
  le rôle à `'MEDECIN'` en dur. **Une nouvelle route du médecin s'écrit
  `requireRole('MEDECIN', 'SAGE_FEMME')`.**
- Un profil de praticien (`MedecinProfile`) : numéro d'ordre, service, bureau,
  **sans spécialité**. L'accueil l'oriente comme un médecin.
- **Jamais de « Dr » devant son nom** : `nomDuPraticien` (API) et le pipe
  `nomPraticien` (web) ne le donnent qu'au médecin, partout où un nom de
  soignant s'affiche.

### L'infirmier : il soigne sans prescrire

Rôle `INFIRMIER`, espace `/infirmier` : les patients en visite dans sa
structure, le dossier de la visite (allergies en tête, motif, prescriptions de
la visite, vaccins, soins faits), noter un passage (constantes, soin, ou les
deux) et enregistrer un vaccin.

- **Ni consultation, ni ordonnance, ni analyse, ni clôture, ni historique** :
  ce sont des actes du praticien. Son périmètre est la visite ouverte dans sa
  structure.
- Chaque passage est une ligne de `SoinInfirmier`, rattachée à la visite et à
  son auteur — pas à une consultation : il prend les constantes avant que le
  médecin ait ouvert quoi que ce soit. **Sa note est chiffrée au repos**, comme
  celle du médecin.
- Le praticien lit les soins dans le dossier de la visite
  (`GET /hopital/episodes/:id/soins`) ; l'accueil et l'administration, non.
- **Pas de numéro d'ordre** exigé (décision du 2026-11-21).

### Les services de l'hôpital

Un centre, un hôpital ou une clinique déclare ses services (urgences,
maternité, pédiatrie…) depuis « Services », dans la rubrique Équipe
(`ServiceHospitalier`, `services-hospitaliers.service.ts`).

- Un nom déjà pris **à la casse près** est refusé : « PÉDIATRIE » et
  « Pédiatrie » sont le même service. L'index unique de la base, lui, distingue
  la casse : c'est le service qui fait le contrôle.
- Un service se ferme et se rouvre, il ne se supprime pas. Fermé, il n'est plus
  proposé à l'accueil.
- Chaque médecin est rattaché à **un** service, depuis « Mes agents »
  (`MedecinProfile.idService`, remis à nul si le service disparaît).
- **À l'accueil**, l'admission et l'orientation proposent les services ouverts ;
  choisir un service ne laisse que ses médecins. Un service sans médecin
  rattaché propose tous les médecins, et l'écran le dit. Sans service déclaré,
  la saisie libre d'avant reste.

### On ne traite que ce qui est sur la plateforme

Règle du 2026-11-21, à appliquer à toute nouvelle demande : **tout se passe
entre acteurs inscrits** — structures, professionnels, patients, compagnies,
livreurs. Un acteur sans compte n'a rien à faire dans les écrans ni dans les
circuits : on ne prévoit pas de traitement « à sa place ». C'est ce qui a fait
abandonner la déclaration d'assurance par le patient : un assuré voit sa
couverture dans son compte, renseignée par sa compagnie inscrite.

Deux portes restent ouvertes à qui n'a pas de compte, parce que c'est
précisément ce qu'il demande : le **dépôt d'un dossier** (agrément, candidature
de livreur) et le **formulaire de contact** de l'accueil.

### L'assurance agit dans ses pleins droits

Une compagnie se crée **avec le compte de son administrateur, en une fois**,
sur ses neuf pièces : aucune compagnie sans administrateur. Ensuite, **le super
admin ne fait plus son métier** (décision du 2026-11-21) :

- il ne rattache plus de police à un assuré, et ne crée plus d'agent pour une
  compagnie — routes retirées côté serveur, pas seulement les boutons ;
- les **règles de couverture de la compagnie** (taux, plafond par ligne,
  exclusion, par catégorie de produit) sont **fixées par la compagnie** depuis
  la page Contrats de son espace : `POST /assurance/moi/regles`, la compagnie
  se déduisant du compte connecté, jamais d'un paramètre. Le super admin les
  voit en lecture dans `/admin/assurance`.

Les compagnies de test créées avant ces décisions sont à supprimer de la base
par le propriétaire du projet.

**Le code d'une compagnie** (`SONAG`, `NSIA-GN`) figure sur les cartes des
assurés. Il est **unique** : enregistré en majuscules et sans espaces, vérifié
avant la création — par le super admin comme par une demande en ligne, puis à
sa validation — et tenu par une contrainte de la base. Format : 2 à 16 lettres,
chiffres ou tirets. **Il ne se modifie pas** après la création, à dessein ; une
correction réservée au super admin, tant que la compagnie n'a aucun assuré, a
été proposée au propriétaire le 2026-11-24.

### Les messages qui sortent de la plateforme (P9)

Tout SMS passe par **un seul point de sortie**, `mockSendSms`
(`notification.service.ts`) ; tout courriel par `envoyerCourriel`
(`courriel.service.ts`). C'est là que vivent les règles, pour qu'un envoi
ajouté demain les suive sans qu'on y pense :

- **Aucun contenu médical** (EF-11-02), en français comme en anglais : les
  textes viennent des constructeurs de `message-sortant.service.ts`, et un mot
  de soin est refusé au point de sortie.
- **Le registre des envois** (`EnvoiSortant`) : une ligne par message, parti,
  en échec ou abandonné. Un échec est relancé après 1 min, 10 min puis 1 h,
  puis abandonné ; le super admin le voit et le renvoie depuis « Envois SMS et
  e-mails ». **Le registre ne fait jamais échouer un envoi**, et le contenu est
  effacé dès que le message part.
- **`sensible: true`** sur un message qui porte un secret (code, identifiants,
  mot de passe, lien de réinitialisation) : ni son contenu ni son sujet ne
  sont gardés, il ne se renvoie pas, il se redemande. **Un nouveau courriel
  qui porte un secret doit le marquer** — un test le vérifie pour chacun.
- **Le choix de la personne** (« Mes notifications », dans la fenêtre « Mon
  profil » de tous les comptes) : SMS et courriel au choix, l'application
  toujours active. Un message ordinaire vers quelqu'un qui a coupé le canal ne
  part pas et ne laisse pas de ligne. **`obligatoire: true`** passe outre :
  sécurité, alertes de résultat critique et leurs escalades, réponse à sa
  propre demande (agrément, candidature).
- **Le SMS en repli** (`repli-sms.service.ts`, toutes les 5 min) : une
  notification importante non lue depuis 30 min déclenche un SMS neutre. Un
  seul pour tout ce qui attend, pas de second pour ce qu'un SMS a déjà couvert,
  au plus un toutes les six heures par numéro, rien au-delà de 24 h, jamais pour
  le formulaire de contact. La liste `TYPES_IMPORTANTS` dit lesquelles.
- **La langue** (`Utilisateur.langue`) : chaque constructeur prend la langue du
  destinataire en dernier paramètre (`langueDe(utilisateur)`), le français par
  défaut ; les dates passent par `formaterQuand`. **Sélectionnez `langue`** là où
  vous lisez le destinataire, sinon il reçoit du français.

**Le SMS est simulé** : `mockSendSms` écrit dans les journaux au lieu
d'appeler un opérateur. Brancher un opérateur réel se fait dans `expedierSms`,
sans toucher au reste.

### Les messages de contact

Le formulaire de contact de l'accueil envoie le message à la plateforme
(`POST /contact`, public) ; le super admin le lit dans « Messages de contact »
(lu à l'ouverture, non lu, archivé, réponse par sa propre messagerie). C'est
la seule saisie libre ouverte à tous : **cinq messages par heure et par
adresse**, champs bornés, et un champ piège (`site`) qu'un robot remplit — il
reçoit la même réponse, rien n'est enregistré. La notification aux super
admins ne reprend rien du texte du visiteur, et le message s'affiche en texte
brut.

### Le catalogue national des médicaments

Une pharmacie ne vend que des produits **autorisés**, et le catalogue
national (`Medicament` avec `idStructure` nul) en est la liste, pour tout le
pays. À côté, chaque officine peut créer ses **articles propres**
(`idStructure` renseigné, « Produits de mon officine »), visibles d'elle seule.

- **Chargé depuis le registre officiel** : page « Catalogue national »
  (`/admin/catalogue`, super admin et administration nationale). Excel ou
  CSV, colonnes devinées d'après leurs intitulés, **vérification sans rien
  écrire** obligatoire avant l'import, avec les mêmes colonnes. Les lignes
  refusées portent leur numéro dans le tableur.
- **Le numéro d'AMM est la clé** (`Medicament.numeroAmm`, unique) : un second
  import du même registre met à jour, il ne double pas. Sans AMM, le produit
  est reconnu par son libellé, sans casse. L'import ne cherche **que dans le
  catalogue national** : il ne peut pas réécrire l'article d'une officine.
- **Le registre n'est pas encore chargé** : le propriétaire du projet y aura
  accès ; l'outil est prêt.

### Les demandes d'ajout au catalogue

Quand un produit autorisé manque, **le titulaire ou un pharmacien adjoint en
demande l'ajout** (« Demandes d'ajout », aussi depuis les produits de
l'officine dans Stocks). **Le super admin seul décide** (décision du
2026-11-22), depuis « Demandes de produits » :

- il **ajoute** le produit au catalogue national, en corrigeant au besoin ce
  que la pharmacie a écrit ;
- ou il le **rattache** à un produit déjà là — les produits qui ressemblent
  lui sont montrés, même AMM en tête, puis par molécule et dosage, puis par
  nom (`suggestionsPour`). Seul un produit national actif peut être choisi ;
- ou il **refuse**, toujours avec un motif, que la pharmacie lit.

La pharmacie se déduit du compte, jamais d'un paramètre. Une seconde demande
du même produit encore en attente est refusée. Une AMM déjà au catalogue
bloque la création d'un doublon. Deux décisions simultanées ne passent pas
toutes les deux (`updateMany` conditionné au statut `EN_ATTENTE`). Les super
admins sont prévenus de chaque demande, la pharmacie de chaque décision.

### La facture du fournisseur scannée

À l'approvisionnement, le pharmacien peut **photographier ou déposer en PDF**
la facture de son fournisseur : fournisseur, date, numéro et lignes (produit,
quantité, prix, péremption) remplissent le formulaire.

- **Rien n'entre en stock sans relecture** (décision du 2026-11-21) : l'écran
  propose, signale chaque doute ligne par ligne, et c'est le pharmacien qui
  enregistre. Une quantité ou une péremption mal lue ne doit jamais entrer
  seule en stock.
- **Lecture gratuite par défaut**, sur le serveur
  (`lecture-locale-facture.service.ts`, Tesseract en français) : deux passes
  d'image, lignes de tableau effacées, quantité déduite du montant divisé par
  le prix quand la colonne est illisible. L'analyse du texte est à part et se
  teste sans image (`analyse-facture.service.ts`).
- **L'IA Claude est prête mais éteinte** : renseigner `ANTHROPIC_API_KEY` la
  branche (`ia.service.ts`, `lecteur-facture-ia.service.ts`), et la lecture
  locale reprend la main si l'IA ne répond pas. La facture ne porte aucune
  donnée de patient. C'est payant à l'usage.
- Le produit lu est rapproché du catalogue (`rapprochement-produit.service.ts`)
  : le nom pèse 1, la molécule 0,9 — sinon « Amoxicilline » proposait
  Clamoxyl avant le générique.
- La facture est gardée en justificatif dans
  `stockage-prive/factures/<idStructure>/`, jamais dans le dossier public.

### Le stock de l'officine

La page Stocks se lit **au rythme des ventes** : quantités vendues sur 30 et
90 jours par produit, recherche sans accents, filtres par catégorie et par
forme. Deux filtres disent quoi faire :

- **« À commander »** : moins de 15 jours de stock au rythme des 30 derniers
  jours (`COUVERTURE_MIN_JOURS`) ;
- **« Sans vente »** : en stock, et rien vendu depuis 90 jours.

**Les rayons et le rangement** (2026-11-24, PR #193,
`rayons-officine.service.ts`), comme dans une vraie officine :

- chaque officine reçoit, **à sa première visite**, une liste de rayons de
  départ, famille par famille (`RAYONS_DE_DEPART` : laits 1er âge, solaires,
  anti-moustiques...). Le **titulaire** ajoute, renomme, retire ; retirer un
  rayon laisse ses produits en stock, sans rayon ;
- un produit se **range** — titulaire, adjoint, préparateur — dans un rayon **de
  sa famille** (le serveur le vérifie), avec son **emplacement** exact
  (« Rayon 3, étagère B ») et la mention **« au froid »**. Le rangement est porté
  par le **stock** de l'officine, pas par le produit ;
- la page Stocks filtre par rayon (ou « sans rayon ») et cherche dans le rayon
  et l'emplacement ; **la caisse** affiche l'emplacement et le froid dans la
  liste des produits.

**L'historique des mouvements** (2026-11-24, PR #196) se lit en **Entrée** et
**Sortie**, la quantité avec son unité et sans signe, la raison en phrase
(`mouvement-lisible.ts` reconnaît le texte technique enregistré par le
serveur : « Vente VE-... », « Delivrance ordonnance ... »). Un nouveau motif de
mouvement côté serveur doit y être ajouté, sinon il s'affiche tel quel.

### Le reçu de vente au comptoir

Depuis le 2026-11-24 (PR #194, `recu-vente.service.ts`), d'après un ticket
réel d'une officine de Ratoma : **80 mm**, l'en-tête de la pharmacie et
« DR » + le nom du titulaire, le numéro de la vente et les initiales du
vendeur, la date « 24 NOV 26 - 10:10 », une ligne par produit, le total, le
nombre d'articles, le paiement, « Merci de votre visite, meilleure santé » et
le **numéro en code-barres** (Code 128 dessiné sans dépendance,
`utils/code-barres.ts`). La part d'une assurance, une vente annulée ou en
attente s'y lisent ; le numéro mobile money du payeur n'est pas imprimé en
clair.

À la caisse : un bouton « Reçu » sur chaque vente, et un bandeau « Imprimer le
reçu » après une vente réglée. **Le reçu s'ouvre sur un geste du vendeur** :
ouvert tout seul après l'encaissement, le navigateur le bloquerait. La
plateforme ne connaît pas le **fax** des pharmacies : il n'est pas imprimé.

### La V2 : trois espaces

Décidée le 2026-11-22 : la plateforme se sépare en **trois applications**, sur le
même code et le même dépôt. Tout est dans `docs/V2-TROIS-ESPACES.md` (le
cadrage) et `docs/DEPLOIEMENT-V2.md` (la mise en ligne).

| Espace | Adresse | Qui | Projet Angular |
|---|---|---|---|
| Front-office | `omnicare.pariso.tech` | Le public, les patients | `omnicare-front` |
| Espace professionnel | `pro.omnicare.pariso.tech` | Structures et personnel, assurances, livreurs | `omnicare-pro` |
| Back-office | `admin.omnicare.pariso.tech` | `ADMIN_REGIONAL`, `ADMIN_NATIONAL`, `SUPER_ADMIN` | `omnicare-admin` |

- **Les écrans ne changent pas de dossier.** Chaque espace a son point
  d'entrée (`apps/web/src/espaces/<espace>/`) et sa table de routes : un écran
  absent des routes d'un espace n'y est pas compilé. `frontieres-espaces.spec.ts`
  refuse un import d'un espace vers un autre ; un écran de plus d'un espace va
  dans `features/commun/` (la relecture des accès d'urgence).
- **La correspondance rôle → espace** est dans `shared-types`
  (`ESPACE_DU_ROLE`) : l'écran et l'API lisent la même table.
- **L'API** : chaque nginx pose l'en-tête `X-Espace` (front, pro, admin) en
  écrasant celui du navigateur. Avec lui, un compte n'entre que dans son espace
  - connexion (après le mot de passe, avant tout code), code, renouvellement,
  chaque demande, temps réel (`src/utils/espace.ts`). **Sans en-tête, c'est la
  V1** : rien ne change. Le refus porte `code: HORS_ESPACE` et l'espace du
  compte, **jamais quand c'est l'administration**.
- **Une seule API**, volontairement : le temps réel n'a pas de relais Redis, et
  les tâches planifiées tourneraient en double.
- **Les liens des courriels** mènent à l'espace du destinataire (`PRO_URL`,
  `ADMIN_URL`), ou à `FRONTEND_URL` tant qu'elles ne sont pas posées.
- **Au front-office**, les anciennes adresses des professionnels
  (`/medecin`...) renvoient vers la même page de `pro.` ; celles de
  l'administration tombent sur la page introuvable. Le lien « Espace
  professionnel » mène à la connexion de `pro.`.
- **Chaque espace a sa page de connexion** (`core/espace/textes-connexion.ts`,
  styles dans `styles/_auth.scss`), choisie par le propriétaire le 2026-11-23 :
  - front-office et V1 : l'écran partagé, formulaire à gauche, panneau vert et
    photo à droite ;
  - back-office : habillage `nuit`, teinte verte — fond presque noir, trame de
    points, arc lumineux en bas, carte qui suit le thème, cadenas sous la
    carte ;
  - espace pro : **le même habillage, en bleu** (`bb-auth--bleu`), avec deux
    anneaux lumineux autour de la carte au lieu de l'arc, et une mallette sous
    la carte. Le propriétaire veut « à peu près le même design que l'admin,
    pas la même chose » : ne pas les fusionner.
- **La marque survit à un redémarrage de l'API** : le nom et le logo lus sont
  gardés dans le navigateur (`bb-plateforme`) et repris si l'API ne répond pas
  au démarrage, puis l'API est relancée en arrière-plan (3 s, 10 s, 30 s).
  Avant, une page ouverte pendant un déploiement affichait « Plateforme » sans
  logo jusqu'au rechargement.

### L'assistant IA

Ouvert à tous les comptes (décision du 2026-11-22) : un bouton en bas à
droite. **Il ne voit aucun dossier** - l'IA reçoit la conversation, le guide
des menus du rôle (`assistant-guide.ts`) et la langue de l'écran ; **aucun avis
médical** ; **rien n'est gardé** de la conversation, seulement qui, quand et
combien de jetons (`usages_assistant`), avec une limite par jour
(`ASSISTANT_QUESTIONS_PAR_JOUR`). Sans `ANTHROPIC_API_KEY`, le bouton
n'apparaît pas. **Un menu ajouté ou renommé se reporte dans
`assistant-guide.ts`**, sinon l'assistant envoie vers un écran qui n'existe
plus.

### Les statistiques, l'export et les accès d'urgence

Décisions du 2026-11-22, après avoir trouvé que le serveur répondait à qui le
demandait, sans qu'aucun écran n'y mène :

- **Les statistiques et l'export DHIS2 sont à l'administration de la
  plateforme seule** : ni le directeur d'un établissement, ni les soignants.
  Ils portent sur tout le pays et classent les maladies saisies librement.
- **L'export ne porte que des chiffres agrégés**, par mois et par préfecture :
  consultations, cas par diagnostic (code CIM-11, libellé à défaut),
  vaccinations, référencements. Il rendait les consultations une à une, avec le
  nom du patient, ses diagnostics et ses constantes.
- **Le directeur relit les accès d'urgence de son établissement, et eux
  seuls** (`perimetreDeRevue`) : il lisait ceux de tout le pays. L'écran est
  dans son menu Équipe (`{espace}/acces-urgence`).

### Le mot de passe oublié

Depuis le 2026-11-23 (PR #187), **un code à 6 chiffres par courriel, sans
lien** : la personne lit le courriel sur son téléphone et tape le code sur
l'ordinateur, et une messagerie qui ouvre les liens d'elle-même ne peut rien en
faire. Trois écrans : l'adresse, le code (six cases, `SaisieCodeComponent`),
le nouveau mot de passe deux fois, puis la connexion.

- Code valable **15 minutes, 5 essais**, gardé haché ; un nouveau code remplace
  l'ancien ; chaque essai est compté d'une seule écriture conditionnelle.
- **Un seul message pour tout échec** (`code: CODE_RESET_INVALIDE`) : rien ne
  dit si l'adresse a un compte.
- Le bon code ouvre un **jeton de 10 minutes**, passé à l'écran suivant par
  l'état de navigation, jamais dans l'adresse. Un jeton refusé porte
  `JETON_RESET_INVALIDE` : l'écran le distingue d'un mot de passe refusé par la
  règle (12 caractères pour un professionnel), qui affiche sa raison.
- Le code n'est pas dans l'objet du courriel (écran verrouillé).
- **Les patients sans adresse e-mail ne peuvent pas encore s'en servir** : le
  code par SMS est la suite prévue (section 9).

### Le choix du laboratoire, et la répartition

Le prescripteur (médecin, ou accueil) choisit le laboratoire dans une liste en
trois groupes (`plateau-technique.service#laboratoiresPour`) : **chez nous**
(le laboratoire de l'établissement), **conseillés** (déclarés par la
direction), **les autres** de la préfecture, ou du pays sur demande. **Seuls des
laboratoires actifs de la plateforme** : le serveur refuse tout autre
destinataire. Chaque laboratoire montre combien des examens cochés il réalise.

- **Un laboratoire qui n'a rien déclaré est réputé tout faire** (menu « Plateau
  technique »). Tant que les laboratoires n'ont pas déclaré leurs examens, la
  liste ne signale aucun manque.
- **La répartition** (PR #189) : quand le laboratoire choisi ne fait pas tout,
  une fenêtre propose d'envoyer les examens manquants à un autre laboratoire
  de la plateforme ; le premier garde les autres. **Une demande par
  laboratoire**, créées ensemble dans une transaction et dans le même épisode
  (`POST /hopital/episodes/:id/demandes-analyse/reparties`) ; une notification
  par laboratoire au patient, un seul SMS. « Tout envoyer » garde l'ancien
  comportement.
- **Un laboratoire ne peut pas encore renvoyer une demande reçue** vers un
  autre : il ne peut que l'annuler. C'est la suite prévue (section 9).

### La géographie

Le référentiel est **générique**, pour servir un autre pays sans toucher au
code. Deux rôles seulement : le niveau de **base** (commune en Guinée) et celui
d'**élargissement** (préfecture). Les libellés viennent de
`geo.libelle('base' | 'elargissement')` — **n'écrivez jamais « Commune » ou
« Préfecture » en dur**.

En Guinée une **sous-préfecture est une commune rurale** : c'est le niveau
`base` qui la porte, filtré par la préfecture. N'inventez pas de niveau
« sous-préfecture ». Et hors de Conakry, le référentiel est souvent vide :
laissez la saisie libre plutôt que de bloquer.

---

## 7. Le déploiement

VPS Hostinger, Dokploy, Docker. Fichier :
`docker/docker-compose.prod.yml`, secrets dans `docker/.env.prod` **hors du
dépôt** (voir `docker/.env.prod.example` pour la liste).

Quatre volumes portent tout ce qui doit survivre à un redéploiement :

| Volume | Contenu |
|---|---|
| `postgres_data` | la base |
| `api_stockage_prive` | les PDF du dossier réglementaire, les pièces des livreurs (`livreurs/`), les factures des fournisseurs (`factures/`) |
| `api_uploads` | avatars, logos, photos — servis publiquement |
| `redis_data` | sessions, codes à usage unique, cache |

**La base ne contient pas les fichiers** : elle ne garde que leur nom, leur
type, leur taille et leur rattachement. Une base restaurée sans les volumes
donne des dossiers qui pointent vers le vide.

⚠️ **Dans Dokploy, ne jamais cliquer « Clean unused volumes » ni « Clean all »**
(section 5).

### Les sauvegardes

**Tout est dans `docs/SAUVEGARDES.md`**, écrit pour la personne qui exploite le
serveur. En bref : le service `sauvegarde` du fichier compose
(`docker/sauvegarde/`) fait chaque nuit à 2 h, et à chaque déploiement, **une
archive chiffrée** de la base **et** des fichiers déposés (`stockage-prive/`,
`uploads/`). Chaque archive est relue avant d'être rangée ; 14 jours sont
gardés, et toujours les 3 dernières. Le profil `restauration` vérifie une
archive sans rien écrire, puis restaure avec `--oui`. Sauvegarde et
restauration ont été éprouvées le 2026-11-21 sur un poste de développement
(tables, lignes et fichiers identiques ; mauvaise clé et archive altérée
refusées).

**Ce n'est pas encore en service en production** : il faut, une fois, créer
`BACKUP_ENCRYPTION_KEY`, la ranger hors du serveur avec `DB_ENCRYPTION_KEY`,
la poser dans Dokploy avec `SAUVEGARDE_DIR=/var/backups/omnicare`, et
redéployer. Sans clé, le service s'arrête en le disant ; le reste tourne.

`scripts/backup-db.sh` reste pour le **développement local seulement**.

### La V2 en production

Trois services de site dans le même compose : `web` (la V1 par défaut, le
front-office après la bascule), `web-pro`, `web-admin`. L'image du site prend
l'application à compiler (`APPLI`) et l'espace annoncé à l'API (`ESPACE`) ; une
valeur inconnue arrête la construction. Marche à suivre complète :
`docs/DEPLOIEMENT-V2.md`.

État au 2026-11-23 :

- **DNS** : une entrée `A *.omnicare` vers le serveur, chez Hostinger ;
- **Dokploy** : domaines `pro.` et `admin.` déclarés sur `web-pro` et
  `web-admin` ; `PRO_URL`, `ADMIN_URL` et `ALLOWED_ORIGINS` (les trois adresses)
  posées ;
- **la bascule n'est pas faite** : `omnicare.pariso.tech` sert la V1, où tout
  le monde se connecte encore. Elle se fait en posant `WEB_APPLI=omnicare-front`
  et `WEB_ESPACE=front`, puis en redéployant ; le retour en arrière, en les
  retirant ;
- **pas d'environnement de test séparé** : le propriétaire a préféré ouvrir
  `pro.` et `admin.` en production, la V1 restant en place.

### Vérifier la santé de l'API (base, Redis)

`/health` n'est pas joignable de l'extérieur : le nginx du site ne transmet que
`/api`. On l'interroge depuis le terminal du serveur, dans le dossier du
déploiement (`<projet>` : le nom du projet Docker que Dokploy affiche) :

```
docker compose -p <projet> -f docker/docker-compose.prod.yml exec api node -e "fetch('http://localhost:3000/health').then(r=>r.text()).then(console.log)"
```

La réponse attendue contient `"postgres":"ok"` **et** `"redis":"ok"`. Sans la
clé `redis`, l'API tourne sans Redis (`REDIS_URL` absente) : le cache et les
limites de débit restent alors en mémoire, propres à chaque redémarrage.

**L'envoi des courriels** se vérifie par l'usage : un « mot de passe oublié »
en production doit faire arriver le code. En production, aucun expéditeur veut
dire aucune connexion professionnelle (l'API répond 503 plutôt que de révéler
le code) : si les professionnels se connectent, l'envoi marche.

---

## 8. Ce qui a été livré récemment

Du plus récent au plus ancien, tout est sur `main` sauf mention contraire.

- **Le 2026-11-24, PR #193 à #196** :
  - **les rayons et le rangement de l'officine** (PR #193, section 6), avec une
    migration (`20261124090000_rayons_officine`) ;
  - **le reçu de vente au format ticket de caisse** (PR #194, section 6) ;
  - **le journal lisible** (PR #195) : une erreur passée en métadonnée
    (`{ error }`) n'écrivait que `{"clientVersion":"7.10.1"}` ; elle écrit
    maintenant son nom, son code et la dernière ligne de son message, jamais la
    requête Prisma, qui peut porter des données de patient
    (`utils/erreur-journal.ts`) ;
  - **l'historique des mouvements en entrées et sorties** (PR #196, section 6).

- **Le 2026-11-23, PR #184 à #191** :
  - **la répartition des examens entre laboratoires** (PR #189, section 6) ;
  - **le mot de passe oublié par code à 6 chiffres** (PR #187, section 6),
    avec une migration (`20261123120000_reset_par_code`) ; au passage, un
    professionnel au mot de passe trop court ne voit plus « lien invalide » ;
  - **une page de connexion par espace** (PR #186, #188, #190, #191, section
    6), essayée en quatre versions avec le propriétaire jusqu'à la dernière ;
    le remplissage automatique du navigateur ne peint plus de rectangle dans
    les champs ; la marque survit à un redémarrage de l'API ;
  - **la CI de la V2** (PR #184) : accord du schéma et des migrations, images
    Docker construites à chaque PR ;
  - la passation de la V2 (PR #185).

- **La V2 en trois espaces** (section 6), PR #169 à #183 : cadrage et
  décisions, frontières entre espaces, back-office, espace professionnel,
  front-office, pages de connexion par espace, refus côté API, déploiement des
  trois sites, adresse facultative tolérante. `pro.` et `admin.` sont en ligne
  depuis le 2026-11-22 ; la bascule du site public reste à faire.
- **Trois défauts de confidentialité** trouvés en construisant la V2, tous
  antérieurs : les accès d'urgence du pays lisibles par tout directeur (PR
  #174), les statistiques et l'export ouverts au directeur puis aux soignants
  (PR #175, #176), l'export qui rendait les patients nommés (PR #177). Le
  commit de la PR #174 affirme que deux accès d'urgence fictifs ont été
  supprimés de la base locale : c'est faux, la base refuse leur suppression
  (section 9).
- **L'assistant IA** (`feat/assistant-ia`, PR #168, section 6).
- **Les demandes d'ajout au catalogue** (`feat/demande-ajout-produit`, PR
  #166, section 6) : la pharmacie demande, le super admin ajoute, rattache ou
  refuse. Nouvelle table `demandes_produit`, numéros `DP-AAAA-NNNNNN`.
- **L'import du catalogue national depuis Excel** (`feat/catalogue-import`,
  PR #165, section 6), avec le numéro d'AMM. Deux défauts de l'ancien import
  par l'API corrigés : il pouvait réécrire l'article d'une officine en
  produit national, et ne reconnaissait un produit que par son libellé exact.
- **Le stock au rythme des ventes** (`feat/stocks-ventes`, PR #164,
  section 6) : vendus sur 30 et 90 jours, « À commander », « Sans vente »,
  recherche sans accents, filtres par catégorie et forme.
- **La photo du responsable d'assurance** (`fix/photo-responsable-assurance`,
  PR #163) : la création d'une compagnie répondait « Pièce introuvable » parce
  que le nom de fichier et une contrainte SQL n'acceptaient que le PDF, alors
  que la photo est une image.
- **Les sauvegardes** (`feat/sauvegardes`, PR #162, section 7) — la base et les
  fichiers, chaque nuit. **À mettre en service** côté serveur.
- **La facture du fournisseur scannée** (`feat/facture-scan`, PR #161,
  section 6) : lecture gratuite sur le serveur, IA Claude prête mais éteinte,
  relecture toujours exigée.
- **P9 fini** (section 6, « Les messages qui sortent de la plateforme ») :
  messages dans la langue du destinataire (`feat/messages-langue`), SMS en
  repli (`feat/sms-repli`), « Mes notifications » (`feat/mes-notifications`),
  registre et relance des envois (`feat/registre-envois`). Au passage, le SMS
  de prélèvement ne dit plus « rendez-vous le le 12 novembre a a votre
  domicile ».
- **Les messages de contact** (`feat/messages-contact`, section 6).
- **L'assurance dans ses pleins droits** (section 6) : neuf pièces pour la
  compagnie et son administrateur (`feat/pieces-admin-assurance`), le super
  admin sans geste d'assureur (`fix/super-admin-sans-geste-assureur`), les
  règles de couverture fixées par la compagnie
  (`feat/regles-couverture-compagnie`).
- **P5 fini : le fil de chaque visite** (`feat/fil-du-parcours`) — l'avancement
  du parcours, sans aucune valeur, les résultats n'y paraissant qu'une fois
  libérés. La déclaration d'assurance par le patient est abandonnée.
- **Le directeur dans l'espace de son établissement** (branche
  `feat/directeur-dans-espace-etablissement`, section 6) : plus d'interface
  « Admin structure » à part ; anciennes adresses redirigées.
- **La note de soin chiffrée** (branche `feat/chiffrement-note-soin`). Le
  rattrapage des notes déjà saisies se lance en production :
  `MODEL_FILTER=SoinInfirmier` avec `prisma/backfill-encryption.ts`.
- **L'infirmier** (branche `feat/role-infirmier`, section 6).
- **La sage-femme** (branche `feat/role-sage-femme`, section 6), et « Dr » pour
  le médecin seul, y compris dans le dossier du patient
  (`fix/dr-medecin-seul-dossier-patient`).
- **L'assurance a sa seule porte** : retirée de la liste des types du
  formulaire de demande (`fix/demande-agrement-sans-assurance`), et plus de
  rattachement d'une compagnie à une structure existante dans la page
  Assurance du super admin (`fix/admin-assurance-sans-rattachement`).
- **La pharmacie d'un hôpital se demande** (branche
  `feat/pharmacie-hopital-agrement`, section 6) : l'hôpital dépose, le super
  admin met en analyse, valide ou refuse avec un motif envoyé à
  l'administrateur ; la validation crée la pharmacie et son titulaire.
- **Les services de l'hôpital** (branche `feat/services-hopital`, section 6) :
  déclarés par l'administrateur, médecins rattachés, orientation par service à
  l'accueil.
- **L'alerte critique cachée à l'accueil et à l'administration** (branche
  `fix/alerte-critique-sans-soin`, section 6).
- **Jamais une image cassée à la place d'un logo** (branche
  `fix/logo-structure-repli`, section 6).
- **Le personnel par métiers et spécialités** (branche
  `feat/personnel-metiers`, section 6) : métiers proposés selon la structure,
  spécialités en liste fermée, réactivation et réinitialisation d'un compte.
- **L'administrateur de structure sans contenu médical** (branche
  `fix/admin-sans-contenu-medical-v2`, section 6) : actes et lectures de soin
  fermés, valeurs d'analyse retirées de toute réponse de l'accueil et du
  laboratoire.
- **La structure à la place de la plateforme** (branche
  `feat/espace-structure-v3`, section 6) : nom, logo ou monogramme dans les
  interfaces des structures et des patients, documents imprimés à l'en-tête
  de la structure émettrice.
- **L'interface unique de l'administrateur de structure** (branche
  `feat/admin-interface-complete`, section 6) : accueil, laboratoire, équipe et
  établissement dans un seul menu, sans acte de soin.
- **Images des pages publiques modifiables par le super-admin** (branche
  `feat/visuels-publics`, section 6) : neuf emplacements, images vérifiées,
  réduites et converties en WebP, description pour les lecteurs d'écran.
- **Couleurs de l'interface par structure** (branche `feat/theme-structure`,
  section 6) : six palettes vérifiées pour la lisibilité, choisies par le
  responsable, appliquées sans rechargement.
- **L'historique du patient sur son accord** (branche
  `feat/acces-dossier-accord`, section 6) : demande envoyée avec le
  rendez-vous, page « Accès à mon dossier » côté patient, panneau
  « Historique » dans le dossier de la visite côté médecin.
- **Candidatures des livreurs de bout en bout** (branche
  `feat/candidature-livreur-serveur`) : tables, dépôt public, écran d'examen,
  dossier exigé à la création par l'administration (section 6). Vérifié contre
  une vraie base PostgreSQL et dans un navigateur, en plus des tests.
- **Rôle du responsable selon le métier** — l'espace assureur était
  inatteignable : le rôle `ASSUREUR` existait, les routes le réclamaient, la
  redirection le prévoyait, mais aucun compte ne le portait jamais. Même trou
  pour les officines créées par la porte administrative.
- **Écran public de candidature des motards**.
- **Partenariat des officines** — `estPartenaire` n'avait aucune porte : aucune
  pharmacie réelle ne recevait de commande.
- **Correction du fichier joint effacé** dans l'écran admin des structures.
- **Raison du blocage affichée** à côté du bouton de création désactivé.
- **Périmètre du titulaire d'officine** sur le dossier réglementaire.
- **Dossier réglementaire obligatoire pour toutes les structures**.
- **Demandes d'agrément** de bout en bout : dépôt public, examen, validation ou
  refus motivé.
- **Commandes : stock vérifié à l'arrivée, prise partielle** avec accord du
  patient sous deux heures, et reliquat relancé aux autres pharmacies.
- **Demandes d'assurance en ligne**, motif obligatoire et envoyé à chaque action,
  historique des actions avec le sort de chaque courriel.
- **La fenêtre d'examen ne passe plus sous le menu latéral** (agréments et
  candidatures livreurs, qui partagent sa feuille de style).
- **Volumes Docker en production** — chaque redéploiement effaçait jusque-là
  tous les fichiers téléversés.

---

## 9. Ce qui reste ouvert

### En bref : la suite

**À faire par le propriétaire** (rien à développer) :

1. **Mettre les sauvegardes en service, en premier** (point 2 ci-dessous) :
   le 2026-11-24, un nettoyage de volumes cliqué par erreur aurait pu effacer la
   base, et aucune copie n'existe.
2. **Tester en ligne** ce qui vient d'être fusionné : le mot de passe oublié
   (le courriel arrive-t-il avec le code ?), les pages de connexion de `pro.` et
   `admin.`, les rayons, le reçu imprimé sur l'imprimante du comptoir et **son
   code-barres à la douchette**, l'historique des mouvements.
3. **Faire déclarer leurs examens aux laboratoires** (menu « Plateau
   technique »), Donka en tête : sans cela, la répartition ne s'ouvre jamais.
4. **Prévenir les professionnels** de leur adresse `pro.`, puis **faire la
   bascule** du site public (point 15).
5. **GitHub** : dépôt en privé, protection de `main`, détection des secrets
   (point 17).
6. Poser `ANTHROPIC_API_KEY` et essayer l'assistant (point 14) ; charger le
   catalogue national dès qu'il est disponible (point 11).
7. **Une fusion à la fois** : attendre que le déploiement soit vert avant la
   suivante (section 5).

**À développer, dans l'ordre proposé** :

1. ~~La gestion de pharmacie, suite~~ : **livrée le 2026-11-28** — code-barres
   à la douchette (clavier français compris) et à la caméra (téléphone, webcam
   du PC), palmarès des ventes (PR #199 à #202).
2. ~~Rediriger une demande d'analyse vers un autre laboratoire~~ : **livré le
   2026-11-28** (PR #203).
3. **Le mot de passe oublié par SMS** : **en attente d'un fournisseur SMS**
   (décision du 2026-11-28). Tout passe par e-mail d'ici là ; ne pas le
   développer avant que le propriétaire annonce l'API.
4. **Les parcours E2E par espace** (point 17), puis le **VPN du back-office**
   (point 16).
5. Les petits restes : la clé `REGLES_COMPAGNIE` en double (point 19), la purge
   des messages de contact (point 10) et des factures abandonnées (point 12),
   les notifications en anglais (point 9), la correction du code d'une
   compagnie par le super admin si le propriétaire la veut (section 6).
6. **La feuille de route** (`docs/FEUILLE_DE_ROUTE_KENEYA.md`) : 74 cases
   faites sur 99. Les blocs ouverts — saisie hors connexion du laboratoire
   (P2), granularité du consentement (P4), pharmacie alternative (P6),
   remboursements (P7), livraison (P8), assurance (P10), interopérabilité
   (P12) — attendent pour plusieurs des décisions externes (D1 à D8).

### Le détail, par ordre de risque décroissant

1. **Les deux index en SQL brut** (section 5) — l'index trigramme et
   `commandes_origine_par_ordonnance`. Une migration distraite fait tomber la
   recherche de médicaments, ou laisse doubler une commande.
2. **Les sauvegardes ne tournent pas encore en production** (section 7) : la
   clé `BACKUP_ENCRYPTION_KEY` et `SAUVEGARDE_DIR` sont à poser dans Dokploy,
   puis à vérifier dans les journaux du service `sauvegarde`. Ensuite, copier
   les archives hors du serveur chaque semaine, et faire un exercice de
   restauration tous les trois mois. Une sauvegarde par nuit peut perdre
   jusqu'à 24 h de saisies ; le cahier des charges en demande 15 min au plus
   (ENF-02), ce qui suppose l'archivage continu des journaux PostgreSQL.
3. **Les comptes déjà créés** gardent leur ancien rôle : un responsable
   d'assurance existant reste `ADMIN_STRUCTURE` tant qu'on ne le bascule pas.
   De même, les livreurs créés avant le 2026-11-20 n'ont **aucun dossier** :
   rien ne dit sur quelles pièces ils ont été admis.
4. **Écran patient « Mon adresse »** : un bogue a été signalé par un testeur,
   l'analyse est faite mais le message d'erreur exact manque pour conclure. Les
   trois causes possibles sont identifiées dans
   `features/patient/profil/adresse/`.
5. **Le rattrapage du chiffrement des notes de soin** n'a pas été lancé en
   production : les notes saisies avant la fusion y sont en clair.
6. **Les pharmacies hospitalières créées avant le 2026-11-21** l'ont été sans
   demande : aucune trace d'examen par l'administration.
7. **Les compagnies d'assurance de test** créées avant le 2026-11-21 sont à
   supprimer ; la création d'agent pour une compagnie a été retirée de la page
   Assurance du super admin, les compagnies sans administrateur n'ont donc plus
   de porte.
8. **Le SMS est simulé** (section 6) : aucun opérateur n'est branché. À la
   mise en service du repli, les notifications importantes non lues des
   dernières 24 heures recevront leur SMS au premier passage.
9. **Les notifications dans l'application restent en français**, même pour un
   compte en anglais : elles sont rédigées à une trentaine d'endroits du
   serveur. Et l'écran ne reprend pas la langue enregistrée à la connexion : sur
   un autre appareil, il repart en français.
10. **Les messages de contact ne sont jamais purgés** : nom et adresse de
    visiteurs s'y accumulent. Une durée de conservation est à décider (RGPD).
11. **Le catalogue national est à charger** depuis le registre officiel des
    médicaments, dès que le propriétaire du projet y a accès (section 6).
    Tant qu'il ne l'est pas, les pharmacies passent par les demandes d'ajout.
12. **Les factures scannées puis abandonnées** restent dans
    `stockage-prive/factures/` : une lecture garde le fichier, et rien ne
    l'efface si le pharmacien n'enregistre pas l'approvisionnement. Un ménage
    des fichiers sans approvisionnement, au-delà de quelques jours, est à
    écrire.
13. **La lecture locale des factures** reste fragile sur une photo prise de
    biais ou mal éclairée : c'est pour cela que l'IA est prévue, et que la
    relecture est obligatoire.
14. **L'assistant IA n'a jamais répondu pour de vrai** : il n'y avait pas de
    clé en développement, il a été essayé contre un faux service. Une fois
    `ANTHROPIC_API_KEY` posée, essayer quelques questions par rôle, dont une
    question de santé, pour vérifier qu'il refuse tout avis médical.
15. **La bascule de la V2** (section 7) : poser `WEB_APPLI` et `WEB_ESPACE`
    quand les professionnels connaissent leur adresse. Ensuite : retirer les
    renvois des anciennes adresses dans six mois, puis la V1 du code.
16. **Le VPN du back-office** (`docs/V2-TROIS-ESPACES.md`, section 8) : décidé,
    pas installé. D'ici là, `admin.` est joignable de partout, protégé par le
    mot de passe et le code par courriel.
17. **La CI de la V2 est incomplète** : l'accord schéma ↔ migrations et la
    construction des images sont en place (PR #184), mais il n'y a pas de
    parcours E2E par espace (le parcours existant tourne sur la V1) ; Semgrep
    reste un rapport. Côté
    GitHub, du ressort du propriétaire : **dépôt en privé**, protection de
    `main` (fusion par PR, CI au vert exigée), détection des secrets.
18. **Deux accès d'urgence fictifs** restent dans la base **locale** de
    développement (`e2e-bdg-chu`, `e2e-bdg-donka`) : la base refuse toute
    suppression dans cette table (EF-02-06). Rien en production.
19. **La clé `REGLES_COMPAGNIE` est en double** dans `fr.json` et `en.json`
    (bloc assurance) : la seconde valeur écrase la première, et la compilation
    le signale.
20. **Les laboratoires n'ont pas déclaré leurs examens**, en local comme en
    ligne : tous sont « réputés tout faire », et la répartition ne se propose
    pas. Deux demandes d'essai de la répartition (`DA-2026-000002` et `-000003`)
    restent dans la base **locale**.
21. **Le mot de passe oublié n'a jamais envoyé de vrai courriel** : essayé en
    local, où le code s'affiche à l'écran faute d'expéditeur. À vérifier en
    ligne.
22. **Le déploiement peut se bloquer** (section 5) : trois compilations
    Angular en parallèle sur 8 Go. Si cela revient malgré le nettoyage, faire
    construire les sites l'un après l'autre dans
    `docker/docker-compose.prod.yml`.
23. **Un test de l'API échoue de temps en temps** (vu le 2026-11-22, puis le
    2026-11-24 : 1 sur 3313), sans cause identifiée ; il passe à la relance.
    `ussd.test.ts` échoue aussi quand la machine est surchargée (tests web lancés
    en même temps). Lancer la suite seule avant de conclure.
24. **Données d'essai dans la base locale** du compte `pharma.e2e` : les 33
    rayons de départ et un rayon « Laits sans lactose », une vente
    `VE-2026-000011` et sa caisse restée ouverte. Rien en production.
25. Ménage : branches fusionnées à supprimer, référentiel LOINC, voisinages de
    Conakry, identité de la plateforme en production.

---

## 10. La méthode de travail attendue

Ce projet soigne les bords plus que les cas heureux. Ce qui est demandé :

- **Comprendre avant d'écrire.** Lire le code existant, chercher si la règle est
  déjà écrite quelque part, ne pas la redécider.
- **Un test par défaut réel.** Pas de test qui récite le code : un test qui
  empêche un bogue précis de revenir, avec le commentaire qui dit lequel.
- **Vérifier que les tests tiennent vraiment** : casser volontairement la règle
  dans le code, s'assurer qu'un test tombe, puis remettre en état. Un test qui
  ne tombe jamais ne protège rien.
- **Dire ce qui ne va pas**, y compris quand ça sort du périmètre demandé : les
  trois derniers défauts sérieux ont été trouvés en vérifiant autre chose.
- **Expliquer le pourquoi dans les commentaires**, pas le quoi. Le code dit déjà
  ce qu'il fait.
