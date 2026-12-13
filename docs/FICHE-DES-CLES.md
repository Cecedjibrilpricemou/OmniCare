# La fiche des clés (S6c)

> Mise en place le 2026-12-13. Trois clés ne se recréent pas : perdues, les
> données qu'elles protègent le sont aussi, **définitivement**. Cette fiche dit
> où vivent leurs copies, comment vérifier qu'elles sont justes, et quoi faire
> le jour où le serveur a disparu.
>
> **Ce document ne contient aucune valeur**, ni clé ni empreinte : le dépôt
> est public.

## 1. Les trois clés

| Clé | Service qui l'utilise | Sans elle |
|---|---|---|
| `DB_ENCRYPTION_KEY` | API | les informations médicales chiffrées dans la base sont illisibles (groupe sanguin, allergies, notes de consultation…) |
| `MESSAGERIE_FICHIERS_KEY` | API | les fichiers joints dans la messagerie sont illisibles |
| `BACKUP_ENCRYPTION_KEY` | sauvegarde | **aucune sauvegarde ne se relit**, ni sur le serveur ni chez Backblaze |

Les autres secrets (mots de passe de la base, `JWT_*`, clés Brevo, Backblaze,
paiement, relais d'appels) se régénèrent en quelques minutes : voir
`GESTION-DES-SECRETS.md`.

## 2. Où elles vivent : trois exemplaires, dont deux hors du serveur

| Exemplaire | Où | Protégé par |
|---|---|---|
| 1. En service | Dokploy, variables d'environnement du projet | la sécurité du serveur |
| 2. Bitwarden | dossier `OmniCare`, une fiche par clé, nommée comme la variable (`DB_ENCRYPTION_KEY`…), la clé dans le champ « Mot de passe » | le mot de passe maître et la double authentification |
| 3. Clé USB | un export de Bitwarden **protégé par un mot de passe**, sur une clé USB rangée chez soi | le mot de passe de l'export |

**Le papier**, rangé à un autre endroit que la clé USB, porte :
- le mot de passe maître de Bitwarden ;
- le code de récupération de la double authentification de Bitwarden ;
- le mot de passe de l'export de la clé USB.

Clé USB et papier **jamais au même endroit** : qui trouve les deux a tout.

En plus, si on le souhaite : les trois clés recopiées sur papier, dans une
enveloppe fermée. Recopier 64 caractères à la main est source d'erreurs :
vérifier la copie avec les empreintes (rubrique 3) en la retapant.

## 3. Vérifier que les copies sont justes, sans afficher les clés

L'**empreinte** d'une clé : les 12 premiers caractères de son SHA-256. Deux
empreintes égales, c'est la même clé ; douze caractères ne disent rien de la
clé elle-même. La formule est la même partout.

**Sur le serveur**, dans Dokploy, ouvrir le terminal du conteneur :

| Conteneur | Commande | Affiche |
|---|---|---|
| API | `node dist/commandes/empreintes-cles.js` | `DB_ENCRYPTION_KEY` et `MESSAGERIE_FICHIERS_KEY` |
| sauvegarde | `empreinte-cle.sh` | `BACKUP_ENCRYPTION_KEY` |

**Sur le PC**, depuis la racine du dépôt, dans PowerShell :

```powershell
& .\scripts\empreinte-cle.ps1
```

Le script demande de copier chaque clé depuis Bitwarden (bouton « Copier »),
affiche sa longueur et son empreinte, puis vide le presse-papiers. Il signale
un espace en trop au début ou à la fin.

**Les deux empreintes doivent être identiques, clé par clé.** Une fois
vérifiées, les écrire dans les **notes** de chaque fiche Bitwarden
(« empreinte : … ») : la prochaine vérification n'aura plus qu'à comparer.
Elles ne vont jamais dans le dépôt.

Si elles diffèrent : **ne rien changer dans Dokploy**. C'est la valeur de
Dokploy qui chiffre réellement les données ; c'est la copie de Bitwarden
qu'il faut corriger.

Après la vérification : touches **Windows + V**, puis « Effacer tout », pour
vider l'historique du presse-papiers.

## 4. Faire la copie sur clé USB

1. Sur le site de Bitwarden (sur le PC) : **Outils** → **Exporter le coffre**.
2. Format : **.json (Chiffré)**, type d'export : **Protégé par mot de passe**.
3. Choisir un mot de passe pour l'export, différent du mot de passe maître.
   L'écrire sur le papier.
4. Exporter : le fichier arrive dans « Téléchargements ».
5. Le déplacer (pas le copier) sur la clé USB, puis vider la corbeille.
6. Ranger la clé USB chez soi, ailleurs que le papier.

Refaire l'export après chaque changement dans le dossier `OmniCare`.

## 5. Le jour où le serveur a disparu

1. Reprendre les trois clés dans **Bitwarden**. Si le compte Bitwarden est
   perdu : créer un nouveau compte, puis **Outils** → **Importer** le fichier
   de la clé USB avec le mot de passe de l'export.
2. Les reposer dans Dokploy, **exactement** à l'identique. Ne jamais en
   engendrer de nouvelles.
3. Avant de restaurer quoi que ce soit, lancer les commandes d'empreinte du
   serveur (rubrique 3) et les comparer aux empreintes notées dans Bitwarden.
4. Ensuite seulement, restaurer : `SAUVEGARDES.md`, rubrique « Restaurer ».

## 6. Une fois par an, et après chaque changement

- Comparer les empreintes du serveur et celles notées dans Bitwarden.
- Vérifier que la clé USB est toujours lisible : le fichier s'ouvre et n'est
  pas vide.
- Vérifier que le papier est toujours là et lisible.

## 7. Ce qu'il ne faut jamais faire

- Mettre une clé dans le dépôt, un ticket, un e-mail, une conversation ou une
  capture d'écran (l'onglet « Environment » de Dokploy en contient).
- Garder une clé dans un fichier texte sur le PC, même temporairement.
- Changer `DB_ENCRYPTION_KEY` ou `MESSAGERIE_FICHIERS_KEY` sur une base qui
  contient des données, ou `BACKUP_ENCRYPTION_KEY` sans garder l'ancienne
  tant que des sauvegardes faites avec elle existent.
