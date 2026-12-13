# Plan en cas d'attaque (S8)

> Le mode d'emploi du jour où la plateforme est attaquée, ou semble l'être.
> Écrit le 2026-12-13, au calme, pour ne rien avoir à inventer ce jour-là.
>
> Ce document ne contient **aucun secret ni aucun contact** : le dépôt est
> public. Les contacts sont dans Bitwarden, dossier `OmniCare`, fiche
> **« OmniCare - Contacts d'urgence »**.
>
> Imprimez la **fiche réflexe** (dernière rubrique) et gardez-la avec le
> papier de la fiche des clés : le jour où le serveur ou GitHub ne répondent
> plus, ce document doit rester lisible.

---

## 0. Les cinq règles du jour J

1. **Tout noter.** Ouvrez une « main courante » (un cahier, ou un fichier sur
   votre PC, jamais dans le dépôt) : l'heure, ce que vous voyez, ce que vous
   faites, qui vous prévenez. On en aura besoin pour comprendre, puis pour
   prévenir l'autorité.
2. **Arrêter l'attaque d'abord, comprendre ensuite.** Fermer un compte ou le
   site se défait en une minute ; une fuite qui continue, non.
3. **Ne rien effacer.** Ni données, ni journaux, ni serveur. Pas de
   réinstallation avant d'avoir gardé une copie (rubrique 7). Dans Dokploy,
   jamais « Clean unused volumes » ni « Clean all ».
4. **Ne jamais changer `DB_ENCRYPTION_KEY` ni `MESSAGERIE_FICHIERS_KEY`**,
   même si elles ont fui : les données chiffrées deviendraient illisibles
   pour toujours. Voir la rubrique 6.
5. **Aucun secret dans les messages.** Ni clé, ni mot de passe, ni code, ni
   capture de l'onglet « Environment » de Dokploy : pas par e-mail, pas par
   WhatsApp, pas dans une conversation avec un assistant.

---

## 1. Qui fait quoi

Aujourd'hui, une même personne tient plusieurs rôles. Ce qui compte, c'est
que chaque rôle ait quelqu'un, et que son contact soit à jour dans la fiche
« OmniCare - Contacts d'urgence ».

| Rôle | Ce qu'il fait le jour J |
|---|---|
| **Responsable de la plateforme** | Décide : fermer ou non, prévenir qui. Tient la main courante. Signe les messages aux utilisateurs |
| **Responsable technique** | Coupe les accès, change les secrets, restaure. A les accès Dokploy, Hostinger, Backblaze, GitHub |
| **Conseil juridique** | Dit si l'autorité doit être prévenue, dans quel délai, et relit les messages |
| **Hostinger** (support) | Si le serveur lui-même est touché |
| **Prestataires** | Brevo (e-mails), Chap Chap Pay (paiements), Backblaze (copies), Anthropic (assistant) : si une de leurs clés a fui |
| **Structures touchées** | Leur directeur ou responsable, prévenu par la plateforme |
| **Autorité de protection des données personnelles** | Prévenue si des données de personnes ont pu être lues, copiées ou perdues (rubrique 8) |

À compléter **une fois**, avec le conseil juridique, dans la fiche Bitwarden :
le nom exact de l'autorité guinéenne compétente, son adresse de contact, et
le délai légal pour la prévenir.

---

## 2. Reconnaître un incident

| Signal | D'où il vient |
|---|---|
| E-mail « Connexions échouées », « Refus d'accès », « Export massif », « Erreurs du serveur » | Les alertes de l'API (`ALERTES.md`) |
| E-mail UptimeRobot « Monitor is DOWN » qui dure | La surveillance extérieure (`SURVEILLANCE-DISPONIBILITE.md`) |
| E-mail « Sauvegarde de la nuit », « Copie hors du serveur », « Essai de restauration » en échec | Les sauvegardes (`SAUVEGARDES.md`) |
| Un utilisateur signale une action qu'il n'a pas faite, ou un code de connexion qu'il n'a pas demandé | Un appel, un e-mail |
| Dans Dokploy : un service, un compte ou une variable que personne n'a créé | Vous |
| Une clé ou un mot de passe visible quelque part (capture, message, dépôt, PC volé) | Vous, ou quelqu'un qui vous prévient |

Une panne n'est pas forcément une attaque : un redéploiement donne aussi un
« DOWN » de quelques minutes. C'est la durée, et les autres signaux, qui
font la différence.

### Les trois niveaux

| Niveau | Exemple | Rubrique |
|---|---|---|
| **1 : un compte** | Le mot de passe d'un médecin a été volé | 4 |
| **2 : un secret** | Une clé de prestataire ou un secret de l'API a fui | 5, et 6 pour une clé de chiffrement |
| **3 : le serveur** | Quelqu'un est entré sur le serveur, ou les données sont effacées ou bloquées | 7 |

Dans le doute, on traite le niveau au-dessus.

---

## 3. Les 30 premières minutes, dans tous les cas

1. **Ouvrez la main courante** : l'heure, le signal reçu.
2. **Regardez le journal**, connecté en super administrateur :
   **Journal d'audit**, puis les onglets :
   - **Journal des actions** : qui a fait quoi, quand, d'où ;
   - **Connexions** : les connexions réussies et échouées, par personne ;
   - **Alertes** : les alertes déjà parties.
3. **Exportez le journal** de la période (bouton **Exporter en CSV**) et
   rangez le fichier sur votre PC, **hors du dépôt** : il contient des noms.
   C'est la trace de ce qui s'est passé, avant qu'on y touche.
4. **Choisissez le niveau** (rubrique 2), puis suivez sa rubrique.
5. **Prévenez le responsable de la plateforme**, s'il ne le sait pas déjà.

Si l'administration ne répond plus du tout : passez directement à la
rubrique 7.

---

## 4. Niveau 1 : un compte volé

1. **Fermez le compte** : **Comptes** → cherchez la personne →
   **Suspendre**, avec un motif (au moins dix caractères). La fermeture est
   immédiate : le message dit combien de sessions et de connexions en temps
   réel ont été coupées.
   - Un **compte patient** n'apparaît pas dans « Comptes ». Le patient
     change son mot de passe (« Mot de passe oublié ») : toutes ses sessions
     sont alors fermées.
   - Chacun peut aussi fermer lui-même ses autres sessions : fenêtre du
     profil → **Appareils** → **Déconnecter partout ailleurs**.
2. **Mesurez ce qui a été fait** avec ce compte : **Journal d'audit** →
   filtre sur la personne → cliquez une ligne → **Voir les connexions de
   cette personne**. Notez : depuis
   quand, d'où, quels dossiers ouverts, quels exports.
3. **Joignez la personne** par un moyen déjà connu (son numéro habituel),
   jamais en répondant à un message suspect. Vérifiez avec elle ce qu'elle a
   fait ou non.
4. **Rouvrez le compte** seulement après un nouveau mot de passe (« Mot de
   passe oublié »), quand vous êtes sûr que la personne a repris la main.
5. Si des **dossiers de patients** ont été ouverts par l'intrus : rubrique 8.

---

## 5. Niveau 2 : un secret a fui

Tous ces secrets se remplacent. Après chaque changement :
**redéployez**, puis vérifiez que `https://omnicare.pariso.tech/api/v1/sante`
répond `{"statut":"ok"}` et qu'UptimeRobot est vert. Une valeur neuve au
hasard s'engendre comme dit dans `GESTION-DES-SECRETS.md`, rubrique 5.

| Secret | Où le changer | Effet |
|---|---|---|
| `JWT_SECRET` et `JWT_REFRESH_SECRET` | Dokploy, service de l'API : deux valeurs neuves, **différentes** | Tout le monde est déconnecté. C'est aussi le moyen de **déconnecter tout le monde** d'un coup |
| `BREVO_API_KEY` | Chez Brevo : créer une clé, supprimer l'ancienne, puis Dokploy | Aucun |
| `BREVO_ENTRANT_SECRET` | Valeur neuve dans Dokploy **et** dans le réglage du courrier entrant chez Brevo (`BOITE-EMAIL-BREVO.md`) | Courrier entrant coupé entre les deux gestes |
| `CHAPCHAP_API_KEY`, `CHAPCHAP_HMAC_KEY` | Chez Chap Chap Pay, puis Dokploy | Paiements coupés entre les deux gestes |
| `USSD_HMAC_KEY` (si la passerelle USSD est en service) | Valeur neuve dans Dokploy et chez l'opérateur de la passerelle | USSD coupé entre les deux gestes |
| `ANTHROPIC_API_KEY` | Console d'Anthropic : supprimer l'ancienne, en créer une | Assistant coupé entre les deux gestes |
| `TURN_SECRET` | La **même** valeur neuve dans le service de l'API **et** dans le service relais (`APPELS-RELAIS-TURN.md`) | Appels coupés entre les deux gestes |
| `SAUVEGARDE_DISTANT_CLE_ID` et `_SECRETE`, `SAUVEGARDE_ESSAI_CLE_ID` et `_SECRETE` | Chez Backblaze : supprimer la clé, en créer une du même type (`SAUVEGARDES.md`), puis Dokploy | Aucun |
| `BACKUP_ENCRYPTION_KEY` | Valeur neuve dans Dokploy, service de sauvegarde, et dans Bitwarden | Les sauvegardes suivantes utilisent la nouvelle clé. **Gardez l'ancienne** dans Bitwarden, nommée « ancienne », tant qu'il existe des archives faites avec elle (60 jours chez Backblaze) |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | **Avec le responsable technique** : la base garde son ancien mot de passe tant qu'on ne le change pas dedans. Le changer seulement dans Dokploy coupe l'API | Coupure courte |
| Comptes Dokploy, Hostinger, GitHub, Backblaze, Brevo, Bitwarden, messagerie | Sur chaque site : nouveau mot de passe, double authentification vérifiée, autres sessions fermées | Aucun |

Puis :

- mettez à jour les copies dans Bitwarden, et refaites la copie sur clé USB
  (`FICHE-DES-CLES.md`, rubrique 4) ;
- cherchez dans le journal ce qui a pu être fait avec le secret, depuis le
  moment où il a pu fuir.

---

## 6. Niveau 2 : une clé de chiffrement a fui

Concerne `DB_ENCRYPTION_KEY` et `MESSAGERIE_FICHIERS_KEY`.

**Ne la changez pas dans Dokploy.** Une clé neuve ne relit pas ce que
l'ancienne a chiffré : les données médicales, ou les fichiers de la
messagerie, deviendraient illisibles pour toujours.

L'outil qui change cette clé sans rien perdre (déchiffrer avec l'ancienne,
rechiffrer avec la nouvelle) **n'est pas encore codé** : il est décrit dans
`PLAN-ROTATION-CLE-CHIFFREMENT.md`, rubrique 3. Le jour d'une fuite, ce lot
devient la priorité du responsable technique.

En attendant, la clé seule ne suffit pas à lire : il faut **aussi** la base
ou une sauvegarde. On protège donc celles-ci :

1. Changez le mot de passe de la base (`POSTGRES_PASSWORD`, rubrique 5).
2. Changez `BACKUP_ENCRYPTION_KEY` et les clés Backblaze (rubrique 5).
3. Vérifiez que personne n'est entré sur le serveur (rubrique 7, étape 1 en
   cas de doute).
4. Cherchez dans le journal les accès inhabituels depuis la date de la fuite.
5. Puis suivez `PLAN-ROTATION-CLE-CHIFFREMENT.md`, rubriques 4 et 6.

---

## 7. Niveau 3 : le serveur est attaqué

Quelqu'un est entré sur le serveur, ou les données sont effacées ou
bloquées (rançongiciel).

### 7.1 Couper

1. **Fermez le site à tout le monde** : Hostinger → le VPS → **Pare-feu** →
   désactivez les règles des ports **80** et **443**. Le site et l'API ne
   répondent plus ; l'entrée SSH reste ouverte pour travailler.
   Plus fin, si le serveur répond encore : dans Dokploy, arrêtez seulement
   les services de l'API et du site.
2. **Gardez une trace** avant tout changement : Hostinger → le VPS →
   **instantané** (snapshot). On pourra l'examiner plus tard, même après
   une réinstallation.
3. **Considérez tous les secrets du serveur comme volés** : rubriques 5 et 6,
   en entier.

### 7.2 Repartir d'une base saine

Ne réutilisez pas un serveur dans lequel quelqu'un est entré : on ne sait
jamais tout ce qu'il y a laissé.

1. **Un serveur propre** : réinstallation complète du VPS chez Hostinger, ou
   un VPS neuf. Puis `SERVEUR-SECURITE.md` en entier : compte et clé SSH,
   pare-feu, mises à jour, fail2ban, Dokploy avec double authentification.
2. **Les clés** : `FICHE-DES-CLES.md`, rubrique 5 (« Le jour où le serveur a
   disparu »). On remet les **mêmes** `DB_ENCRYPTION_KEY` et
   `MESSAGERIE_FICHIERS_KEY` ; tous les autres secrets sont neufs.
3. **La sauvegarde** : prenez-la chez **Backblaze**, pas sur le serveur
   attaqué. Le compartiment est verrouillé 30 jours : le pirate n'a pu ni
   l'effacer ni la remplacer. Choisissez une archive **d'avant le début de
   l'attaque** (la date se lit dans le journal exporté). Puis
   `SAUVEGARDES.md`, « Récupérer une copie » et « Restaurer ».
4. **Vérifiez** : ouvrez un dossier patient qui a des allergies ou un groupe
   sanguin (`GESTION-DES-SECRETS.md`, rubrique 6). S'ils sont illisibles,
   **arrêtez tout** : la clé n'est pas la bonne.
5. **Rouvrez** : réactivez les règles 80 et 443, vérifiez
   `/api/v1/sante` et UptimeRobot.

Ce qui a été saisi entre la sauvegarde et l'attaque est perdu : prévenez les
structures pour qu'elles le ressaisissent (rubrique 8).

---

## 8. Prévenir

### Quand

- **L'autorité** : dès que l'incident est confirmé et que des données de
  personnes ont pu être lues, copiées, modifiées ou perdues. Objectif
  interne : **72 heures au plus tard** après la découverte, en attendant
  que le conseil juridique confirme le délai légal en Guinée. Mieux vaut un
  premier message incomplet à temps, complété ensuite.
- **Les personnes touchées** : sans attendre, dès qu'il y a un risque pour
  elles. Des données de santé lues par un inconnu, c'est toujours le cas.
- **Les structures touchées** : en même temps que les personnes.

### Qui est touché

Le journal le dit : les dossiers ouverts par le compte volé, les exports, la
période. Notez la liste dans la main courante, hors du dépôt.

### Comment

Par **e-mail**, comme toute la plateforme. Jamais de détail médical dans un
message. Modèle à adapter :

> **Objet : Incident de sécurité sur OmniCare**
>
> Bonjour,
>
> Le [date], nous avons découvert [ce qui s'est passé, en une phrase].
>
> Les informations concernées sont : [par exemple : nom, téléphone, rendez-vous].
> [Les informations médicales n'ont pas été touchées.] / [Des informations
> médicales ont pu être lues.]
>
> Ce que nous avons fait : [compte fermé, accès coupés, mots de passe changés].
>
> Ce que nous vous conseillons :
>
> - changez votre mot de passe OmniCare ;
> - méfiez-vous des appels ou messages qui vous demandent un code ou un
>   mot de passe : OmniCare ne vous les demandera jamais.
>
> Pour toute question : [adresse de contact de la plateforme].
>
> L'équipe OmniCare

Le message à l'autorité reprend les mêmes points, plus : le nombre de
personnes touchées, la cause si elle est connue, et les mesures prises pour
que cela ne se reproduise pas.

---

## 9. Après

1. **Le compte rendu**, une page, rangé hors du dépôt s'il contient des noms :
   date de début et de fin, cause, données touchées, gestes faits, personnes
   prévenues, ce qu'on change.
2. **La correction** : sur une branche `fix/`, comme toute correction.
3. **Les vérifications** : sauvegarde de la nuit réussie, alertes et sondes
   au vert, fiche des clés à jour.
4. **Ce plan** : corrigez ce qui a manqué ou gêné ce jour-là.

---

## 10. L'exercice à blanc

Un plan jamais essayé ne marche pas le jour J. Une fois par an, et après
chaque gros changement (nouveau serveur, nouvelle personne) :

1. **Une heure, sur table, sans toucher à la production.** Une personne lit
   une situation (rubriques 4, 5 ou 7) ; l'autre dit les gestes, dans
   l'ordre, en montrant où elle clique. On chronomètre.
2. **On vérifie que les accès marchent vraiment** : connexion à Dokploy, à
   Hostinger, à Backblaze, à Bitwarden, avec la double authentification à
   portée de main.
3. **On vérifie les contacts** de la fiche « OmniCare - Contacts d'urgence ».
4. **On vérifie les clés** : `FICHE-DES-CLES.md`, rubrique 6.
5. On note la date et ce qui a coincé, ci-dessous, puis on corrige le plan.

La restauration, elle, s'essaie déjà toute seule chaque mois
(`SAUVEGARDES.md`, « Essai de restauration »).

| Date | Situation jouée | Durée | Ce qui a coincé |
|---|---|---|---|
| | | | |

---

## 11. Fiche réflexe (à imprimer)

1. **Noter** : l'heure, ce que je vois.
2. **Journal d'audit** : regarder, puis exporter.
3. **Un compte volé** : Comptes → Suspendre.
4. **Déconnecter tout le monde** : changer `JWT_SECRET` et
   `JWT_REFRESH_SECRET` dans Dokploy, redéployer.
5. **Fermer le site** : Hostinger → Pare-feu → désactiver 80 et 443.
6. **Avant de réinstaller** : instantané du VPS.
7. **Jamais** : changer `DB_ENCRYPTION_KEY` ou `MESSAGERIE_FICHIERS_KEY`,
   effacer des données, « Clean unused volumes », un secret dans un message.
8. **Restaurer** : depuis Backblaze, une archive d'avant l'attaque.
9. **Prévenir** : responsable, conseil juridique, personnes touchées,
   autorité (72 heures au plus tard).
10. **Contacts** : Bitwarden → « OmniCare - Contacts d'urgence ».
