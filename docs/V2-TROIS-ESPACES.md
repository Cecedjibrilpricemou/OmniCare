# OmniCare V2 — trois espaces

> Cadrage écrit le **2026-11-22**, après la décision du propriétaire du projet.
> C'est l'étape 1 de la V2 : il fixe qui va où, comment le serveur sépare les
> espaces, et dans quel ordre on avance. Les étapes suivantes s'y réfèrent.
>
> **Si ce fichier et le code se contredisent, le code a raison** : corrigez ce
> fichier.

---

## 1. La décision

Aujourd'hui (V1), tout le monde passe par **une seule application** à
l'adresse `omnicare.pariso.tech` : le public, les patients, les
professionnels et l'administration de la plateforme. Les routes sont
protégées, mais :

- le code des écrans d'administration est envoyé à **tous** les navigateurs ;
- l'administration se connecte par **la même porte** que le public ;
- on ne peut rien fermer davantage pour l'administration sans le fermer
  pour tous.

La V2 sépare la plateforme en **trois espaces**, chacun avec son adresse et
son application. Décisions du propriétaire, le 2026-11-22 :

1. **Même dépôt** (monorepo). On **déplace** les écrans existants, on ne les
   réécrit pas. L'historique, les 98 migrations et les tests sont gardés.
2. **Trois espaces** (ci-dessous). Les structures ne vont **pas** au
   back-office : il deviendrait grand et impossible à fermer.
3. **Un environnement de test** avant la bascule.
4. **La V1 reste en ligne** jusqu'à la bascule. La feuille de route reprend
   ensuite dans la V2.

## 2. Les trois espaces

| Espace | Adresse | Pour qui | Connexion |
|---|---|---|---|
| **Front-office** | `omnicare.pariso.tech` (l'adresse actuelle) | Le public et les patients | Téléphone et mot de passe |
| **Espace professionnel** | `pro.omnicare.pariso.tech` | Les structures et leur personnel, les compagnies d'assurance, les livreurs | E-mail et code à usage unique (livreur : téléphone) |
| **Back-office** | `admin.omnicare.pariso.tech` | L'administration de la plateforme | E-mail et code à usage unique, règles renforcées (section 8) |

Environnement de test, mêmes applications, **base à part avec des données de
démonstration** — jamais de données réelles :

| Espace | Adresse de test |
|---|---|
| Front-office | `test.omnicare.pariso.tech` |
| Espace professionnel | `pro-test.omnicare.pariso.tech` |
| Back-office | `admin-test.omnicare.pariso.tech` |

L'**API n'a aucune adresse publique**, comme en V1 : chaque application la
joint en interne sous `/api` (proxy nginx).

## 3. Chaque rôle dans son espace

| Rôle | Espace |
|---|---|
| `PATIENT` | Front-office |
| `ASC`, `ASC_SUPERVISOR` | Espace professionnel |
| `MEDECIN`, `SAGE_FEMME`, `INFIRMIER` | Espace professionnel |
| `AGENT_ACCUEIL`, `TECHNICIEN_LABO` | Espace professionnel |
| `PHARMACIEN` (titulaire, adjoint, préparateur, caissier) | Espace professionnel |
| `ADMIN_STRUCTURE` (le directeur d'un établissement) | Espace professionnel |
| `ASSUREUR` | Espace professionnel |
| `LIVREUR` | Espace professionnel |
| `ADMIN_REGIONAL`, `ADMIN_NATIONAL`, `SUPER_ADMIN` | Back-office |

**Un compte n'appartient qu'à un espace.** Il ne peut se connecter que là ;
ailleurs, l'écran de connexion lui indique la bonne adresse.

> **Le livreur** se connecte par téléphone comme le patient, mais il exerce un
> métier : il va dans l'espace professionnel, avec les autres acteurs du
> circuit de commande.

## 4. Chaque écran dans son espace

D'après `apps/web/src/app/app.routes.ts` au 2026-11-22.

| Écrans actuels | Espace V2 |
|---|---|
| Accueil, `recherche`, `pharmacie/:id`, `demande-agrement`, `devenir-livreur`, `professionnels`, `a-propos`, `faq`, `confidentialite`, `conditions-utilisation`, `securite` | Front-office (pages publiques) |
| `patient/**` | Front-office |
| `auth/**` (connexion, code, mot de passe oublié) | **Dans chaque espace**, avec les seuls modes de connexion de ses rôles |
| `medecin/**`, `infirmier/**`, `hopital/**`, `laboratoire/**`, `asc/**`, `pharmacien/**`, `assureur/**`, `livreur/**` | Espace professionnel |
| `admin-structure/**` (anciennes adresses du directeur) | Espace professionnel |
| `admin/**` | Back-office, **sauf** les trois écrans ci-dessous |

**Trois écrans de `admin/**` servent aussi le directeur** d'établissement :
« Statistiques » (`admin/analytics`), « Export DHIS2 » (`admin/export`) et
« Accès d'urgence » (`admin/bris-de-glace`). En V1 il les ouvre dans l'espace
d'administration. En V2, il les retrouve **dans l'espace professionnel**, dans
son menu de directeur. Ce sont les mêmes composants, partagés et non copiés ;
leur périmètre reste celui de son établissement.

Le **paquet commun** (étape 2) regroupe ce que les trois espaces partagent :
mise en page, composants de `shared/`, services de `core/`, traductions,
garde de connexion, thème.

## 5. Le serveur : une API, trois portes

### Une seule API, volontairement

On garde **un seul processus API**, comme en V1, pour deux raisons vérifiées
dans le code :

- **Le temps réel** (`realtime/socket.server.ts`) n'a pas de relais Redis entre
  processus. Avec deux API, une pharmacie servie par l'une ne préviendrait
  plus en direct un patient connecté à l'autre.
- **Les tâches planifiées** (`job.service.ts` : relances, SMS de repli,
  élargissement des appels, purges…) tourneraient en double, et enverraient
  donc deux SMS.

Plusieurs API resteront possibles plus tard, avec un adaptateur Redis pour le
temps réel et une seule instance chargée des tâches. Ce n'est pas nécessaire
pour la séparation.

### Comment l'API sait d'où vient la demande

Chaque application a son propre nginx. Celui-ci **écrase** un en-tête posé sur
toute demande transmise à l'API :

```
proxy_set_header X-Espace front;   # ou pro, ou admin
```

Le navigateur ne peut pas choisir cet en-tête : nginx remplace toujours ce
qu'il envoie, et l'API n'est joignable que par le réseau Docker interne.

### Ce que l'API en fait

1. **Connexion** : un compte dont le rôle n'appartient pas à l'espace est
   refusé, avec un message qui donne la bonne adresse. Un compte
   d'administration ne peut donc pas se connecter depuis le site public.
2. **Chaque demande authentifiée** : le rôle du jeton doit appartenir à
   l'espace. Un jeton d'administrateur présenté au site public est refusé, et
   inversement. Cela s'ajoute aux gardes de rôle existantes, sans les
   remplacer.
3. **Routes publiques** (sans compte) : chacune déclare son espace. Le
   back-office n'en sert presque aucune.
4. **Rappels des prestataires** (paiement Chap Chap, USSD) : ils restent sur
   l'adresse actuelle (front-office). Les prestataires n'ont rien à changer.
5. **Le test de garde des routes** (`tests/routes-exhaustivite.test.ts`)
   s'étend : **chaque route déclare son espace**, et une route sans espace fait
   échouer la CI, comme une route sans garde aujourd'hui.

### Les sessions ne se partagent pas

Les cookies de session sont liés à l'adresse qui les a posés. Une session
ouverte sur `pro.` n'existe pas sur `admin.` ni sur le site public. Rien à
faire de plus : c'est le comportement des cookies sans attribut `Domain`. À
vérifier à l'étape 6.

### Les liens envoyés par message

Aujourd'hui, tous les liens des courriels partent de `FRONTEND_URL`
(réinitialisation du mot de passe, lien de connexion, accès au dossier). En
V2, chaque lien pointe vers **l'espace du destinataire**. Trois variables :
`FRONTEND_URL` (front-office), `PRO_URL` et `ADMIN_URL`.

## 6. L'organisation du code

**Les écrans ne changent pas de dossier.** Ils restent dans
`apps/web/src/app/features/`, avec le code commun (`core/`, `shared/`). Ce qui
s'ajoute, ce sont **trois points d'entrée**, un par espace, chacun avec sa
propre table de routes (précisé le 2026-11-22 : déplacer des centaines de
fichiers aurait rendu chaque PR illisible, sans rien apporter à la sécurité) :

```
apps/
  api/          le serveur, plus la séparation par espace (section 5)
  web/
    src/app/      le code actuel : features/, core/, shared/ — inchangé ;
                  app.ts et app.routes.ts y restent : c'est la V1 (toutes les
                  routes), en ligne jusqu'à la bascule
    espaces/
      front/      point d'entrée et routes du front-office
      pro/        point d'entrée et routes de l'espace professionnel
      admin/      point d'entrée et routes du back-office
packages/
  shared-types/  plus la correspondance rôle → espace, partagée par l'API et le web
```

Les écrans sont chargés à la demande, depuis la table de routes : **un écran
absent des routes d'un espace n'est pas compilé dans cet espace**. C'est ce
qui empêche le code d'administration d'arriver dans le navigateur d'un
patient. Deux contrôles le tiennent :

- **une règle d'imports**, vérifiée par un test : le code commun n'importe
  aucun écran, et un écran n'importe pas l'écran d'un autre espace (un écran
  partagé, comme les trois du directeur, passe par le code commun) ;
- **la compilation** : un test lit le résultat de la compilation du
  front-office et échoue s'il y trouve un écran d'administration.

**La V1 reste compilée et en ligne** à côté, sans changement, jusqu'à la
bascule. Elle est retirée ensuite.

**Les applications mobiles** (Capacitor, décision du 2026-11-22) : **deux
applications distinctes**, faites **après** la bascule de la V2 web :

| Application | Pour qui | Contenu |
|---|---|---|
| Application patients | Le public et les patients | Le front-office |
| Application professionnels | Les structures, les assurances, les livreurs | L'espace professionnel, avec verrouillage par empreinte ou code à l'ouverture |

Le back-office **n'a pas d'application mobile** : il reste sur ordinateur,
derrière le VPN (section 8). D'abord l'application patients, puis
l'application professionnels. Celle-ci peut être distribuée en privé aux
structures plutôt que publiquement sur le Play Store. Le Play Store refusant
parfois une application qui ne fait qu'afficher un site, chacune s'appuiera
sur des fonctions du téléphone : notifications, appareil photo pour les QR
codes et les factures.

## 7. Le déploiement

| Service Docker | Domaine dans Dokploy |
|---|---|
| `web` (front-office) | `omnicare.pariso.tech` |
| `web-pro` | `pro.omnicare.pariso.tech` |
| `web-admin` | `admin.omnicare.pariso.tech` |
| `api` | **aucun** — joint en interne seulement |
| `postgres`, `redis`, `migrate`, `sauvegarde` | aucun, inchangés |

**DNS, une seule fois** : chez le gestionnaire du domaine `pariso.tech`, une
entrée **`*.omnicare.pariso.tech`** vers l'adresse du serveur couvre toutes
les adresses, celles de test comprises. Dokploy obtient ensuite un
certificat HTTPS pour chaque domaine qu'on lui déclare.

**L'environnement de test** est un second projet Dokploy : mêmes images,
**sa propre base et ses propres fichiers**, des données de démonstration,
ses trois domaines `*-test`. Il ne voit jamais la base de production.

## 8. Le back-office, verrouillé

Ce que la séparation permet, et qui est impossible aujourd'hui sans gêner
tout le monde :

- **Connexion réservée** aux trois rôles d'administration (section 5) ;
- **Sessions plus courtes**, et déconnexion après inactivité ;
- **Pas d'indexation** par les moteurs de recherche (`X-Robots-Tag: noindex`),
  aucun lien depuis le site public ;
- **Accès par un VPN seulement** (décision du 2026-11-22) : un VPN WireGuard,
  gratuit, installé sur le serveur ; chaque administrateur l'active sur son
  ordinateur avant d'ouvrir le back-office, qui n'accepte que les connexions
  venues du VPN (règle Traefik dans Dokploy). Une simple liste d'adresses IP
  ne convient pas : en Guinée, les connexions 4G et beaucoup de box changent
  d'adresse, et une même adresse est souvent partagée entre abonnés. **Un
  accès de secours** est documenté (tunnel SSH depuis le serveur, réservé au
  propriétaire). Le VPN s'active **à l'étape 8**, une fois tout en place ;
- **Alerte** à chaque connexion d'administrateur depuis une adresse inconnue ;
- **En-têtes de sécurité** stricts (politique de contenu, cadres interdits).

Le nom `admin.` est facile à deviner : **la sécurité ne repose pas sur le
secret de l'adresse**, mais sur les points ci-dessus.

## 9. La CI/CD

Déjà en place (`.github/workflows/ci.yml`) : types, tests et compilation de
l'API et du web, audit des dépendances, analyse Semgrep, parcours E2E.

À ajouter :

- la compilation et les tests **des trois applications** ;
- les **parcours E2E par espace** : chaque rôle se connecte dans son espace, et
  **est refusé dans les deux autres** ;
- le **contrôle des migrations** : la CI joue toutes les migrations sur une base
  neuve, puis refuse un script qui supprime `medicaments_recherche_trgm` ou
  `commandes_origine_par_ordonnance` (le piège du 2026-11-22, `PASSATION.md`
  section 5) ;
- l'**analyse des images Docker** (failles connues) et la **détection de
  secrets** dans le code ;
- l'**analyse de sécurité** devient bloquante sur les alertes graves (elle est
  aujourd'hui en simple rapport) ;
- le **déploiement sur l'environnement de test** à chaque fusion sur `main`,
  puis en production sur décision.

Côté GitHub, du ressort du propriétaire : **dépôt en privé** (prévu),
protection de la branche `main` (fusion seulement par PR, CI au vert exigée).

## 10. Décidé le 2026-11-22

1. **Les anciennes adresses des professionnels** (`omnicare.pariso.tech/medecin`,
   `/pharmacien`…) **renvoient vers la même page de `pro.`**, pour ne pas
   perdre les favoris, pendant **six mois environ**, puis les renvois sont
   retirés. Les anciennes adresses d'administration **ne renvoient nulle part**
   (page introuvable) : le site public ne dévoile pas l'adresse du back-office.
2. **Le back-office n'est joignable que par un VPN**, avec un accès de secours
   (section 8). Activé à l'étape 8.
3. **Les professionnels sur mobile** : le navigateur du téléphone dès la
   bascule, puis **une application professionnels**, distincte de
   l'application patients (section 6), faite après la V2 web.

## 11. Les étapes

Une branche et une PR par étape. La V1 reste en ligne jusqu'à l'étape 8.

**État au 2026-11-23** : les étapes 1 à 6 et 8 sont fusionnées ; l'étape 7 est
en PR (contrôle schéma ↔ migrations, images Docker), sans parcours E2E par
espace. `pro.` et `admin.` sont en ligne ; **la bascule du site public n'est
pas faite**. Le propriétaire a préféré ne pas créer d'environnement de test
séparé : les deux nouveaux espaces ont été ouverts en production, la V1
restant en place. Le VPN du back-office reste à installer.

| # | Étape | Branche |
|---|---|---|
| 1 | Ce cadrage | `docs/v2-cadrage` |
| 2 | Le code commun séparé des écrans, sans rien changer à l'affichage | `v2/socle-commun` |
| 3 | Le back-office | `v2/back-office` |
| 4 | L'espace professionnel (avec les trois écrans du directeur) | `v2/espace-pro` |
| 5 | Le front-office allégé | `v2/front-office` |
| 6 | L'API par espace (section 5), les liens des messages | `v2/api-espaces` |
| 7 | La CI/CD (section 9) | `v2/ci-cd` |
| 8 | L'environnement de test, la vérification complète, puis la bascule | `v2/deploiement` |

**La bascule est réversible** : en cas de problème, Dokploy redéploie la
version précédente et le site public redevient la V1. Les sauvegardes
nocturnes (`docs/SAUVEGARDES.md`) doivent être **en service avant** la
bascule.
