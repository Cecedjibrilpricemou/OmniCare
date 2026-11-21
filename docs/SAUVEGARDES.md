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
  sauvegarde a réussi il y a moins de 26 heures, et **en erreur** sinon.
- Sur le serveur, le fichier `/var/backups/omnicare/DERNIERE_SAUVEGARDE` dit
  `OK <date> <taille> <fichiers>` ou `ECHEC <date> <étape>`.

## Copier les sauvegardes hors du serveur

**Une sauvegarde qui reste sur le serveur disparaît avec lui.** Au moins une
fois par semaine, copiez la dernière archive ailleurs. Depuis Windows
(PowerShell), en remplaçant l'adresse du serveur :

```
scp utilisateur@adresse-du-serveur:/var/backups/omnicare/omnicare_*.tar.enc* D:\Sauvegardes\OmniCare\
```

L'archive est chiffrée : elle peut voyager sur une clé USB ou un stockage en
ligne sans exposer les données. C'est la clé qui doit, elle, rester à l'abri.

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
