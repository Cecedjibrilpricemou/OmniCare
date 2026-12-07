# Mettre la V2 en ligne

> Pour la personne qui gère le domaine et Dokploy. Écrit le **2026-11-22**.
> Le cadrage est dans `docs/V2-TROIS-ESPACES.md`.
>
> Les libellés de Dokploy peuvent légèrement changer selon sa version : cherchez
> l'équivalent le plus proche, le principe reste le même.

---

## 1. Ce qui change

Le déploiement compte désormais **trois services de site** au lieu d'un :

| Service | Ce qu'il sert | Adresse |
|---|---|---|
| `web` | **La V1** (par défaut), puis le **front-office** après la bascule | `omnicare.pariso.tech` |
| `web-pro` | L'espace professionnel | `pro.omnicare.pariso.tech` |
| `web-admin` | Le back-office | `admin.omnicare.pariso.tech` |

Les autres services (`api`, `postgres`, `redis`, `migrate`, `sauvegarde`) ne
changent pas. L'API n'a toujours **aucune adresse publique**.

**Tant que vous ne changez aucune variable, rien ne change en ligne** : `web`
reste la V1. `web-pro` et `web-admin` sont construits à chaque déploiement, mais
personne ne les atteint tant que leur domaine n'est pas déclaré.

Le déploiement compile trois sites au lieu d'un : il prend **plus de temps**.

---

## 2. Avant de commencer

- [ ] Les PR de la V2 sont fusionnées sur `main` (jusqu'à `v2/deploiement`).
- [ ] **Les sauvegardes sont en service** (`docs/SAUVEGARDES.md`) : la clé
      `BACKUP_ENCRYPTION_KEY` est posée, et la dernière sauvegarde a réussi.
- [ ] Vous connaissez **l'adresse IP de votre serveur** (celle vers laquelle
      pointe déjà `omnicare.pariso.tech`).

---

## 3. Étape A — Les adresses (une seule fois)

Chez le gestionnaire du domaine **`pariso.tech`** (là où `omnicare.pariso.tech`
a été créé), ouvrez la **zone DNS** et ajoutez **une** entrée :

| Type | Nom | Valeur |
|---|---|---|
| `A` | `*.omnicare` | l'adresse IP du serveur |

Cette seule ligne couvre `pro.`, `admin.`, `test.`, `pro-test.` et
`admin-test.omnicare.pariso.tech`.

**Si le gestionnaire refuse l'étoile `*`**, ajoutez une ligne `A` par nom :
`pro.omnicare`, `admin.omnicare`, `test.omnicare`, `pro-test.omnicare`,
`admin-test.omnicare`.

La prise en compte peut demander de quelques minutes à quelques heures. Pour
vérifier, depuis un ordinateur : `nslookup pro.omnicare.pariso.tech` doit
rendre l'adresse du serveur.

---

## 4. Étape B — L'environnement de test

Un **second projet** Dokploy, avec **sa propre base** et des données de
démonstration : on y essaie la V2 complète sans toucher à la production.

### 4.1 Créer le projet

1. Dokploy → **Projects** → **Create Project** : `OmniCare-test`.
2. Dans ce projet → **Create Service** → **Compose**.
3. Même source que la production : le **dépôt GitHub**, branche **`main`**,
   chemin du fichier **`docker/docker-compose.prod.yml`**.

### 4.2 Les variables (onglet **Environment**)

Reprenez la liste de `docker/.env.prod.example`, avec **ces différences** :

| Variable | Valeur pour le test | Pourquoi |
|---|---|---|
| `POSTGRES_PASSWORD` | **un nouveau mot de passe** | une base à part |
| `DB_ENCRYPTION_KEY` | **une nouvelle clé** (64 caractères hexadécimaux) | rien de commun avec la production |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | **de nouvelles valeurs** | une session de test n'ouvre pas la production |
| `FRONTEND_URL` | `https://test.omnicare.pariso.tech` | |
| `PRO_URL` | `https://pro-test.omnicare.pariso.tech` | |
| `ADMIN_URL` | `https://admin-test.omnicare.pariso.tech` | |
| `ALLOWED_ORIGINS` | les trois adresses ci-dessus, séparées par des virgules | l'API refuse une origine inconnue |
| `WEB_APPLI` | `omnicare-front` | le test tourne directement en V2 |
| `WEB_ESPACE` | `front` | |
| `POSTGRES_PORT_LOCAL` | `5433` | la production occupe `5432` |
| `WEB_PORT` | `9080` | la production occupe `8080` |
| `WEB_PRO_PORT` | `9081` | |
| `WEB_ADMIN_PORT` | `9082` | |
| `SAUVEGARDE_DIR` | `/var/backups/omnicare-test` | ne pas mêler les sauvegardes |
| `BACKUP_ENCRYPTION_KEY` | une nouvelle clé | |
| `CHAPCHAP_API_KEY`, `CHAPCHAP_HMAC_KEY`, `CHAPCHAP_CALLBACK_URL` | **vides** | aucun vrai paiement depuis le test |

Les autres variables (courriel, SMS…) peuvent reprendre celles de la
production. Pour ne rien envoyer à de vraies personnes depuis le test,
n'utilisez que les comptes de démonstration.

### 4.3 Les domaines (onglet **Domains**)

Ajoutez **trois** domaines, un par service. Pour chacun : le **nom du
service**, l'**adresse**, le **port du conteneur `8080`**, **HTTPS activé**,
certificat **Let's Encrypt**.

| Service | Adresse |
|---|---|
| `web` | `test.omnicare.pariso.tech` |
| `web-pro` | `pro-test.omnicare.pariso.tech` |
| `web-admin` | `admin-test.omnicare.pariso.tech` |

### 4.4 Déployer et remplir

1. **Deploy**. Attendez la fin (trois sites à compiler).
2. **Données de démonstration** : dans le terminal du serveur, depuis le
   dossier du déploiement de test (Dokploy l'indique), lancez :
   ```
   docker compose -p <projet-test> -f docker/docker-compose.prod.yml run --rm \
     -e SEED_DEMO_PASSWORD='<un mot de passe de 12 caractères au moins>' \
     -e DB_ENCRYPTION_KEY='<la clé du test>' \
     migrate npx tsx prisma/seed-demo.ts
   ```
   `<projet-test>` est le nom du projet Docker du test, que Dokploy affiche
   (voir aussi `docs/SAUVEGARDES.md`, « Restaurer », pour le retrouver). Si le
   jeu de démonstration réclame une autre variable, il le dit en s'arrêtant :
   ajoutez-la de la même façon.

### 4.5 Ce qu'il faut vérifier

| Essai | Attendu |
|---|---|
| `https://test.omnicare.pariso.tech` | La page d'accueil habituelle |
| Sa page de connexion | « Espace patient », avec « Créer un compte » |
| `https://pro-test.omnicare.pariso.tech` | « Espace professionnel », sans « Créer un compte » |
| `https://admin-test.omnicare.pariso.tech` | « Administration de la plateforme », panneau sobre |
| Un patient de démonstration, au front-office | Il entre dans son espace patient |
| Un médecin de démonstration, au front-office | Refusé : « Votre compte professionnel se connecte sur https://pro-test… » |
| Le même médecin, à l'espace pro | Il entre |
| Un administrateur, au front-office ou à l'espace pro | Refusé, sans indication d'adresse |
| L'administrateur au back-office | Il entre |
| `https://test.omnicare.pariso.tech/medecin` | Renvoyé vers `pro-test.…/medecin` |
| `https://test.omnicare.pariso.tech/admin` | « Page introuvable » |
| La page « Professionnels » du site, bouton « Se connecter » | Mène à la connexion de l'espace pro |
| Le lien d'un courriel « mot de passe oublié » d'un médecin | Mène à `pro-test.…` |
| Les notifications d'un médecin arrivent en direct | Oui (cloche) |
| `http://test.omnicare.pariso.tech` (sans « s ») | Renvoyé tout de suite vers `https://…` |
| Le cadenas du navigateur, sur chacun des trois sites | Certificat valide, aucun avertissement |
| Le journal de démarrage de l'API | Aucune ligne « ALLOWED_ORIGINS : … retirée » ni « … remplacée par https:// » |
| La console du navigateur (F12, onglet « Console »), en parcourant chaque écran : carte, photos, messages vocaux, appel, aperçu d'un PDF | Aucune ligne « Content-Security-Policy » ni « Report Only » ; s'il y en a, notez l'écran et la ligne |

La redirection de `http://` vers `https://` est faite par Traefik (Dokploy,
« HTTPS activé ») : nginx ne la fait pas, car derrière un relais comme
Cloudflare en mode « Flexible » elle tournerait en boucle. Les en-têtes de
sécurité (HSTS, etc.) sont posés par nginx et par l'API.

La politique de contenu (CSP) est pour l'instant **en observation** : elle ne
bloque rien, elle écrit seulement dans la console ce qu'elle aurait refusé.
Quand la console reste vide sur tous les écrans, elle devient bloquante.

Notez tout ce qui ne va pas : on corrige avant la production.

---

## 5. Étape C — La production

### 5.1 Ouvrir l'espace pro et le back-office (la V1 reste en place)

Dans le projet de **production** :

1. **Environment** : ajoutez
   - `PRO_URL=https://pro.omnicare.pariso.tech`
   - `ADMIN_URL=https://admin.omnicare.pariso.tech`
   - `ALLOWED_ORIGINS=https://omnicare.pariso.tech,https://pro.omnicare.pariso.tech,https://admin.omnicare.pariso.tech`
2. **Domains** : ajoutez
   - service `web-pro` → `pro.omnicare.pariso.tech`, port `8080`, HTTPS ;
   - service `web-admin` → `admin.omnicare.pariso.tech`, port `8080`, HTTPS.
3. **Deploy**.

À ce stade, `omnicare.pariso.tech` est **toujours la V1** : tout le monde peut
encore s'y connecter. Les professionnels peuvent déjà utiliser
`pro.omnicare.pariso.tech`, et les administrateurs `admin.omnicare.pariso.tech`.
Prévenez-les.

### 5.2 La bascule

Quand les professionnels connaissent leur adresse :

1. **Environment** : ajoutez
   - `WEB_APPLI=omnicare-front`
   - `WEB_ESPACE=front`
2. **Deploy**.

`omnicare.pariso.tech` devient le front-office : les patients y restent, les
professionnels sont renvoyés vers leur espace, et l'administration n'y entre
plus.

Refaites la liste de vérification du § 4.5 avec les vraies adresses.

### 5.3 Revenir en arrière

Si quelque chose ne va pas après la bascule : **retirez `WEB_APPLI` et
`WEB_ESPACE`**, puis **Deploy**. `omnicare.pariso.tech` redevient la V1, où
tout le monde se connecte. L'espace pro et le back-office restent en place ;
rien n'est perdu.

---

## 6. Après la bascule

- **Le VPN du back-office** (`docs/V2-TROIS-ESPACES.md`, section 8) : à
  installer ensuite, avec son accès de secours.
- **Les renvois des anciennes adresses** des professionnels : à retirer dans
  six mois environ.
- **La V1** (`baobaoheath-web`) : retirée du code une fois la V2 stable.
