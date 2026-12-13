# Alertes de surveillance par e-mail (S7a)

> Mis en place le 2026-12-13. Le but : être prévenu **avant les
> utilisateurs** quand quelque chose ne va pas.
>
> Ces alertes partent de l'API : si le serveur entier tombe, aucune ne part.
> La surveillance extérieure est décrite dans `SURVEILLANCE-DISPONIBILITE.md`.

## Qui reçoit les alertes

- Tous les **super administrateurs actifs**, à l'adresse e-mail de leur compte.
- En plus, les adresses de la variable `ALERTES_EMAILS` (facultative), séparées
  par des virgules. Par exemple une adresse d'astreinte.

S'il n'y a aucun destinataire, rien ne part, et l'API l'écrit dans ses
journaux (`[ALERTES] aucun destinataire`).

## Les alertes

Toutes les 5 minutes, l'API regarde :

| Alerte | Se déclenche si… |
|---|---|
| Connexions échouées | plus de 30 en 15 minutes, sur toute la plateforme (mauvais mot de passe, mauvais code) |
| Refus d'accès | plus de 50 refus « 403 » en 15 minutes, ou un compte avec des refus répétés en une heure (détecteur d'anomalies du journal) |
| Erreurs du serveur | plus de 20 erreurs « 5xx » en 15 minutes |
| Export massif | un compte qui fait plus de 5 exports en une heure, ou qui ouvre un très grand nombre de dossiers en une heure |
| Sauvegarde de la nuit | elle a échoué, ou la dernière réussie a plus de 26 heures |
| Copie hors du serveur | la copie chez Backblaze a échoué |
| Essai de restauration | l'essai mensuel a échoué, ou le dernier a plus de 35 jours |

Et une **information** chaque mois : « Essai de restauration réussi », avec son
compte rendu (des chiffres seulement).

**Pourquoi les 401 ne comptent pas.** Une session qui expire et se renouvelle
en produit un, normalement, pour chaque utilisateur : ils déclencheraient des
fausses alertes. Les vraies tentatives de connexion sont comptées à part
(« Connexions échouées »).

## Pas d'avalanche d'e-mails

- Une alerte part quand le problème **commence**.
- Tant qu'il dure : un rappel au plus **toutes les heures** (tous les jours pour
  les sauvegardes).
- Quand il cesse : un e-mail **« Rétabli »**.

Chaque e-mail parti est gardé dans la table `alertes_surveillance`.

Une alerte qui ressemble à une attaque (un compte volé, un export que personne
n'a demandé) : suivre `PLAN-INCIDENT.md`.

## Ce que contient un e-mail

Le type d'alerte, les chiffres, l'heure, et un lien vers le journal.
**Jamais** de nom, de donnée médicale, de mot de passe, d'adresse IP ni
d'identifiant de compte : pour un compte, on dit seulement son rôle (par
exemple « MEDECIN »). Le détail se lit dans le journal, une fois connecté.

## Vérifier que les alertes arrivent

1. Connectez-vous en **super administrateur**.
2. Ouvrez **Journal d'audit**.
3. Cliquez sur **« Envoyer une alerte d'essai »** (en haut à droite).
4. L'écran dit à combien d'adresses elle est partie. Vérifiez la boîte de
   réception, et les courriers indésirables.

Une alerte d'essai par minute au plus.

## Régler

| Variable | Défaut | Rôle |
|---|---|---|
| `ALERTES_EMAILS` | — | Adresses en plus des super administrateurs, séparées par des virgules |
| `ALERTE_SEUIL_CONNEXIONS_ECHOUEES` | `30` | Connexions échouées en 15 minutes (plus de N) |
| `ALERTE_SEUIL_REFUS` | `50` | Refus 403 en 15 minutes (plus de N) |
| `ALERTE_SEUIL_ERREURS` | `20` | Erreurs 5xx en 15 minutes (plus de N) |
| `ALERTE_SEUIL_EXPORTS` | `5` | Exports d'un même compte en une heure (plus de N) |

Ces seuils sont des **points de départ**. Ils sont à reprendre après quelques
semaines d'exploitation, selon le trafic réel.

## Comment ça marche

- **Les connexions échouées** sont déjà gardées en base, une ligne par échec
  (`evenements_connexion`) : l'API les compte.
- **Les refus et les erreurs** sont comptés minute par minute dans Redis
  (ou en mémoire sans Redis). Chaque minute s'efface seule après deux heures.
- **Les exports** sont comptés de la même façon, par compte, le temps d'une
  heure.
- **Les sauvegardes** : le service `sauvegarde` copie ses petits fichiers
  d'état (`DERNIERE_SAUVEGARDE`, `DERNIERE_COPIE_DISTANTE`,
  `DERNIER_ESSAI_RESTAURATION`, et le dernier compte rendu d'essai) dans le
  volume `etat_sauvegarde`. L'API le lit **en lecture seule** et ne voit
  jamais les archives.
- Avec plusieurs copies de l'API, une seule envoie les alertes (verrou Redis).

## Vérifié le 2026-12-13

Sur un poste de développement :

- tests automatiques : chaque alerte au-delà de son seuil et pas en dessous,
  rappel après une heure et pas avant, retour à la normale envoyé une fois,
  destinataires sans doublon, aucun nom, aucune IP, aucun identifiant de
  compte dans les e-mails, compte rendu d'essai envoyé une seule fois ;
- avec Docker : le service sauvegarde publie ses fichiers d'état ; le compte
  de l'API (uid 1000) les lit, mais ne peut pas écrire dans le dossier ; ils
  sont republiés au démarrage du service ;
- la migration s'applique sur une base vide.
