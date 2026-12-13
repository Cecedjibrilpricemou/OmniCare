# Sauvegardes d'OmniCare

> Pour la personne qui exploite le serveur de production. Écrit le
> 2026-11-21. Si ce document et le code se contredisent, le code a raison :
> `docker/sauvegarde/` et le service `sauvegarde` de
> `docker/docker-compose.prod.yml`.

## Ce qui est sauvegardé

Chaque nuit à 2 h (heure de Conakry), et à chaque déploiement, une **seule
archive chiffrée** contient :

| Contenu | Pourquoi |
|---|---|
| La base PostgreSQL entière | Comptes, dossiers, ventes, stocks… |
| `stockage-prive/` | Les pièces d'agrément des structures, les pièces des livreurs, les factures scannées. **Personne ne peut les redéposer** après validation. |
| `uploads/` | Logos, avatars, images des pages publiques |

La base seule ne suffit pas : elle ne garde que le **nom** des fichiers. Une
base restaurée sans eux donne des dossiers qui pointent vers le vide.

Chaque archive est **relue avant d'être rangée** : déchiffrée, contenu vérifié
par empreintes, base listée. Une archive mal écrite n'est jamais rangée sous
son nom définitif.

Les archives de plus de 14 jours sont supprimées, mais **les 3 dernières
restent toujours**, même anciennes : si les sauvegardes échouaient un mois
durant, on ne se retrouverait pas sans aucune.

Ce qui n'est **pas** sauvegardé : Redis (les sessions de connexion et les
codes à usage unique). Le perdre déconnecte tout le monde, rien de plus.

## Les deux clés à ne jamais perdre

| Clé | Sans elle |
|---|---|
| `BACKUP_ENCRYPTION_KEY` | **Aucune sauvegarde ne se déchiffre.** |
| `DB_ENCRYPTION_KEY` (déjà en place) | Une base restaurée a ses champs chiffrés illisibles : adresses, notes de soin, posologies… |

Rangez-les **toutes les deux** hors du serveur, dans un gestionnaire de mots de
passe. Une sauvegarde sans ses clés ne vaut rien. Pour `DB_ENCRYPTION_KEY`, le
script `scripts/sauvegarder-cle.ps1` existe déjà.

Où sont leurs copies, et comment vérifier qu'elles sont justes sans les
afficher : `FICHE-DES-CLES.md`.

## Mise en service (une seule fois)

1. **Créer la clé** des sauvegardes, sur votre poste :
   ```
   openssl rand -hex 32
   ```
   Rangez-la tout de suite dans le gestionnaire de mots de passe.
2. Dans **Dokploy**, application OmniCare, onglet des variables
   d'environnement, ajoutez :
   ```
   BACKUP_ENCRYPTION_KEY=<la clé>
   SAUVEGARDE_DIR=/var/backups/omnicare
   ```
   `SAUVEGARDE_DIR` range les archives dans un dossier du serveur : il se copie
   ailleurs simplement, et survit à la suppression des volumes Docker.
3. **Redéployez.** Le service `sauvegarde` démarre et fait une première
   sauvegarde aussitôt.
4. **Vérifiez** dans les journaux du service `sauvegarde` :
   ```
   [sauvegarde] … : terminee et relue - omnicare_….tar.enc (…, N fichiers)
   ```
   Sans clé, ou avec une clé de moins de 32 caractères, le service s'arrête
   en le disant ; le reste de l'application tourne normalement.

## Vérifier que ça marche

- Dans Dokploy, le service `sauvegarde` est **sain** quand la dernière
  sauvegarde a réussi il y a moins de 26 heures **et** que la dernière copie
  hors du serveur n'a pas échoué. Il est **en erreur** sinon.
- Sur le serveur, le fichier `/var/backups/omnicare/DERNIERE_SAUVEGARDE` dit
  `OK <date> <taille> <fichiers>` ou `ECHEC <date> <étape>`.
- À côté, `DERNIERE_COPIE_DISTANTE` dit `OK <date> <archive>`,
  `ECHEC <date> <étape>`, ou `INACTIVE <date>` si la copie n'est pas réglée.

## Copie hors du serveur (Backblaze B2)

**Une sauvegarde qui reste sur le serveur disparaît avec lui** : panne, VPS
expiré, ou pirate qui chiffre tout et efface les archives au passage. Chaque
nuit, juste après la sauvegarde, l'archive part donc vers **Backblaze B2**
(stockage en ligne, région Europe).

Trois protections :

- **L'archive est déjà chiffrée** avant de partir : Backblaze ne voit jamais
  une donnée lisible, et `BACKUP_ENCRYPTION_KEY` ne quitte pas le serveur.
- **Le compartiment est verrouillé** (Object Lock, mode *Compliance*) : un
  fichier déposé ne peut être ni effacé ni remplacé pendant 30 jours, par
  personne, pas même par vous.
- **La clé posée sur le serveur ne sait qu'écrire** (*Write Only*) : elle ne
  peut ni lire, ni lister, ni effacer. Un pirate maître du serveur ne peut
  donc pas détruire les copies.

Chaque envoi porte l'empreinte du fichier : Backblaze la recalcule et refuse
un envoi tronqué ou altéré en route. Un échec rend le service `sauvegarde`
« en erreur » dans Dokploy, sans toucher la sauvegarde locale.

### Mettre la copie en service (une seule fois)

1. **Créez le compte** sur backblaze.com (offre B2 Cloud Storage). À
   l'inscription, choisissez la région **EU Central** : elle ne se change
   plus ensuite. Activez la double authentification du compte.
2. **Créez le compartiment** (*Buckets* → *Create a Bucket*) :
   - nom : unique chez Backblaze, par exemple `omnicare-sauvegardes-<suffixe>` ;
   - fichiers : **Private** ;
   - **Object Lock : Enable**. Ce choix ne se fait **qu'à la création**.
3. Sur le compartiment créé :
   - **Object Lock** → rétention par défaut **Compliance**, **30 jours** ;
   - **Lifecycle Settings** → règle personnalisée : cacher les fichiers
     **60 jours** après leur envoi, puis les supprimer 1 jour après. Sans
     cela, les archives s'accumulent (et se paient) sans fin.
   - Notez l'**Endpoint** affiché, de la forme
     `s3.eu-central-003.backblazeb2.com`.
4. **Créez la clé du serveur** (*Application Keys* → *Add a New Application
   Key*) :
   - nom : `omnicare-serveur` ;
   - accès : **ce compartiment seulement** ;
   - type d'accès : **Write Only**.

   Backblaze affiche alors `keyID` et `applicationKey`. **La seconde n'est
   montrée qu'une fois** : rangez-la tout de suite dans le gestionnaire de mots
   de passe.
5. Dans **Dokploy**, variables d'environnement de l'application, ajoutez :
   ```
   SAUVEGARDE_DISTANT_ENDPOINT=https://s3.eu-central-003.backblazeb2.com
   SAUVEGARDE_DISTANT_BUCKET=<nom du compartiment>
   SAUVEGARDE_DISTANT_CLE_ID=<keyID>
   SAUVEGARDE_DISTANT_CLE_SECRETE=<applicationKey>
   ```
   L'adresse commence par `https://` : une adresse en `http://` est refusée.
6. **Redéployez**, puis vérifiez dans les journaux du service `sauvegarde` :
   ```
   [copie distante] omnicare_….tar.enc -> <compartiment> (eu-central-003)
   [copie distante] terminee et verifiee - omnicare_….tar.enc
   ```
   Dans Backblaze (*Browse Files*), le dossier `omnicare/` contient l'archive
   et son fichier `.sha256`.

Il faut **les quatre** variables, ou aucune. Sans aucune, la copie est
simplement inactive. Avec une partie seulement, le journal nomme celles qui
manquent et le service passe en erreur.

### Récupérer une copie

La clé du serveur ne sait pas lire : on récupère une copie **depuis le site
de Backblaze**, connecté à votre compte. *Browse Files* → le compartiment →
`omnicare/` → cliquez l'archive → *Download*. Prenez aussi son fichier
`.sha256`.

Puis remettez les deux fichiers sur le serveur, depuis Windows (PowerShell) :

```
scp D:\Sauvegardes\OmniCare\omnicare_<date>.tar.enc* utilisateur@adresse-du-serveur:/var/backups/omnicare/
```

et suivez « Restaurer » ci-dessous.

Une copie de temps en temps sur un disque à vous reste utile, en plus :

```
scp utilisateur@adresse-du-serveur:/var/backups/omnicare/omnicare_*.tar.enc* D:\Sauvegardes\OmniCare\
```

## Essai de restauration (chaque mois)

Une sauvegarde qu'on n'a jamais remise en place n'est qu'un espoir. Le
**1er de chaque mois à 4 h** (heure de Conakry), le service `sauvegarde`
essaie tout seul de remettre en place la dernière archive.

**La vraie base n'est jamais touchée.** L'essai démarre sa propre base
PostgreSQL, jetable, dans un dossier temporaire du conteneur, sans aucune
écoute réseau. Il l'arrête et l'efface à la fin, réussite ou échec. Avant
d'écrire, il vérifie qu'il parle bien à cette base-là.

**Quelle archive :**
- la dernière copie partie chez Backblaze, si la clé de lecture est réglée
  (voir plus bas) : c'est celle qui servira si le serveur disparaît ;
- sinon, la dernière archive du serveur.

**Ce qui est vérifié :**
- l'archive correspond à son empreinte, se déchiffre, et son contenu
  correspond au manifeste ;
- la base se remet entièrement en place ;
- les migrations sont là et aucune n'est restée à moitié ;
- le nombre de lignes de quelques tables principales (il faut au moins un
  compte) ;
- les fichiers déposés se remettent en place, au bon nombre ;
- le temps qu'il a fallu.

### Lire le compte rendu

Chaque essai écrit un compte rendu daté dans
`/var/backups/omnicare/essais/essai_<date>.txt` (les 24 derniers sont gardés,
soit deux ans). Il ne contient **que des chiffres** : aucun nom, aucune donnée
de personne. Le résultat du dernier essai est aussi dans
`/var/backups/omnicare/DERNIER_ESSAI_RESTAURATION` :

- `OK <date> <archive> <source>` : l'essai a réussi ;
- `ECHEC <date> <étape>` : l'essai a raté, à cette étape.

**Un essai raté fait passer le service `sauvegarde` en erreur (« unhealthy »)
dans Dokploy.** Il y reste jusqu'au prochain essai réussi. Les super
administrateurs reçoivent aussi une alerte par e-mail, et le compte rendu de
chaque essai réussi (voir docs/ALERTES.md).

### Lancer l'essai à la main

Connectez-vous au serveur (SSH), puis :

```
docker exec -it $(docker ps -q --filter name=sauvegarde) essayer-restauration.sh
```

Le compte rendu s'affiche à l'écran et est rangé comme un essai mensuel.

Ajoutez `locale` à la fin pour forcer l'archive du serveur, ou `distante`
pour forcer la copie de Backblaze.

### Essayer aussi la copie de Backblaze (clé de lecture)

La clé qui dépose les copies chaque nuit est **Write Only** et doit le rester.
Pour que l'essai lise la copie distante, créez une **deuxième** clé :

1. Backblaze, menu **Application Keys**, **Add a New Application Key**.
2. Nom : `omnicare-essai-lecture` ; accès au seul compartiment des
   sauvegardes ; type d'accès **Read Only**.
3. Mettez ses deux valeurs dans Dokploy, variables
   `SAUVEGARDE_ESSAI_CLE_ID` (keyID) et `SAUVEGARDE_ESSAI_CLE_SECRETE`
   (applicationKey), puis redéployez le service `sauvegarde`.

**Jamais « Read and Write »** : ce type donne aussi le droit d'effacer.
Une clé *Read Only* ne peut ni effacer ni remplacer une copie.

## Restaurer

À faire le jour d'une panne, ou pour un **exercice** (conseillé tous les trois
mois, sur un serveur de test).

1. **Connectez-vous au serveur** (SSH) et placez-vous dans le dossier du
   déploiement. Pour le trouver, à partir du conteneur de l'API :
   ```
   docker ps --format '{{.Names}}' | grep api
   docker inspect <nom-du-conteneur-api> --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }} {{ index .Config.Labels "com.docker.compose.project" }}'
   ```
   La commande rend le dossier et le nom du projet. Dans la suite,
   `<projet>` est ce nom, et les commandes se lancent depuis la racine du
   dépôt cloné (le dossier qui contient `docker/`).
2. **Vérifiez d'abord l'archive**, sans rien écrire :
   ```
   docker compose -p <projet> -f docker/docker-compose.prod.yml --profile restauration run --rm restauration /sauvegardes/omnicare_<date>.tar.enc
   ```
   Elle est déchiffrée, contrôlée, et son contenu affiché. Une mauvaise clé ou
   une archive abîmée sont signalées ici, avant tout dégât.
3. **Arrêtez l'API** :
   ```
   docker compose -p <projet> -f docker/docker-compose.prod.yml stop api web
   ```
4. **Restaurez**, en ajoutant `--oui` :
   ```
   docker compose -p <projet> -f docker/docker-compose.prod.yml --profile restauration run --rm restauration /sauvegardes/omnicare_<date>.tar.enc --oui
   ```
   La base est **remplacée** par celle de l'archive, et `stockage-prive/` et
   `uploads/` par ses fichiers. `--base-seulement` ou `--fichiers-seulement`
   limitent la restauration à l'un des deux.
5. **Redémarrez** :
   ```
   docker compose -p <projet> -f docker/docker-compose.prod.yml start api web
   ```

Pour restaurer une archive copiée hors du serveur, remettez-la d'abord (avec
son fichier `.sha256`) dans `/var/backups/omnicare/`.

## Régler

| Variable | Défaut | Rôle |
|---|---|---|
| `BACKUP_ENCRYPTION_KEY` | — | Obligatoire, 32 caractères au moins |
| `SAUVEGARDE_DIR` | volume Docker `sauvegardes` | Où ranger les archives |
| `SAUVEGARDE_CRON` | `0 2 * * *` | Quand (format cron, heure UTC = heure de Conakry) |
| `SAUVEGARDE_RETENTION_JOURS` | `14` | Combien de jours garder (les 3 dernières restent toujours) |
| `SAUVEGARDE_DISTANT_ENDPOINT` | — | Adresse `https://` du stockage (Backblaze B2) |
| `SAUVEGARDE_DISTANT_BUCKET` | — | Nom du compartiment |
| `SAUVEGARDE_DISTANT_CLE_ID` | — | `keyID` de la clé *Write Only* |
| `SAUVEGARDE_DISTANT_CLE_SECRETE` | — | `applicationKey` de cette clé (jamais affichée) |
| `SAUVEGARDE_DISTANT_REGION` | déduite de l'adresse | À régler seulement pour un autre stockage compatible S3 |
| `SAUVEGARDE_ESSAI_CRON` | `0 4 1 * *` | Quand essayer la restauration (format cron) ; `non` l'arrête (déconseillé) |
| `SAUVEGARDE_ESSAI_SOURCE` | `auto` | `auto` (la copie distante si la clé de lecture est là), `locale` ou `distante` |
| `SAUVEGARDE_ESSAI_CLE_ID` | — | `keyID` de la clé *Read Only* de l'essai |
| `SAUVEGARDE_ESSAI_CLE_SECRETE` | — | `applicationKey` de cette clé (jamais affichée) |

## Vérifié le 2026-11-21

Sur un poste de développement, avec l'image du service :

- sauvegarde de la base de démonstration (87 tables, 2 373 lignes) et de ses
  11 fichiers, puis restauration dans une base neuve et des dossiers vides :
  **tables, lignes et fichiers identiques**, extension de recherche et index
  spéciaux compris ;
- restauration par-dessus une base déjà remplie : les données modifiées depuis
  sont bien remplacées ;
- mauvaise clé, archive altérée (avec ou sans son empreinte), clé absente :
  chaque cas est refusé avec un message clair, sans rien écrire ;
- déclenchement automatique par la planification, et suppression des
  anciennes archives en gardant les 3 dernières.

## Copie hors du serveur vérifiée le 2026-12-08

Sur un poste de développement, avec l'image du service et un stockage
compatible S3 en HTTPS qui vérifie les signatures :

- sauvegarde puis copie : l'archive distante est **identique octet pour
  octet**, et se restaure ;
- mauvaise clé secrète : refusée, état `ECHEC`, service en erreur ;
- empreinte fausse : l'envoi est refusé par le stockage ;
- réglages incomplets, adresse en `http://` : refusés en nommant la cause ;
- sans réglage : copie inactive, service sain ;
- la clé secrète n'apparaît jamais dans la liste des processus ;
- les réglages passent bien à la tâche de nuit.

Le verrouillage (Object Lock) est une fonction de Backblaze : il se vérifie
sur le vrai compartiment, en tentant d'effacer un fichier.

## Essai de restauration vérifié le 2026-12-13

Sur un poste de développement, avec l'image du service et une base de test
remplie de fausses données :

- sauvegarde puis essai : base remise en place dans la base jetable, tables,
  migrations, lignes et fichiers retrouvés, compte rendu écrit, état `OK` ;
- la vraie base n'a pas bougé : aucune base ajoutée, mêmes données ;
- mauvaise clé, copie distante demandée sans clé de lecture, stockage
  injoignable : chaque cas donne `ECHEC` avec l'étape, et le service passe
  « unhealthy » ;
- clé de lecture absente en mode `auto` : l'essai prend l'archive du serveur
  et le dit ;
- la planification mensuelle est posée au démarrage, et `non` la retire.

Le téléchargement depuis Backblaze utilise la même signature que l'envoi
(S6a), mais il n'a pas encore été essayé sur le vrai compartiment : ce sera
fait au premier essai, une fois la clé de lecture créée.

