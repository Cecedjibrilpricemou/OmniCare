# Le relais des appels (TURN)

Lot M7 (2026-12-06). Les appels audio et vidéo de la messagerie passent
directement d'un navigateur à l'autre. Quand les deux réseaux ne se laissent
pas joindre (réseaux mobiles, wifi d'entreprise), il faut un **relais** :
coturn, sur notre serveur. Il ne voit que des paquets chiffrés et
n'enregistre rien.

Sans relais, les appels marchent entre deux postes du même réseau, et
souvent pas au-delà.

## 1. Le service relais dans Dokploy

1. Créer un service **Compose** dans le même projet, sur ce dépôt, chemin
   `docker/turn/docker-compose.yml`.
2. Lui donner trois variables :
   - `TURN_IP_PUBLIQUE` : l'adresse IP publique du serveur ;
   - `TURN_REALM` : un nom, par exemple le domaine du relais ;
   - `TURN_SECRET` : `openssl rand -hex 32`. À ranger aussi hors du serveur.
3. Déployer. Le journal doit dire `listener opened on` pour le port 3478.

Ne pas utiliser « Clean unused volumes » ni « Clean all » : le relais n'a
pas de volume, mais les autres services en ont.

## 2. Le pare-feu

Ouvrir sur le serveur **et** chez l'hébergeur (pare-feu du fournisseur) :

| Port | Protocole | Rôle |
|---|---|---|
| 3478 | UDP et TCP | prise de contact |
| 49160 à 49200 | UDP | le son et l'image relayés |

41 ports de relais : une vingtaine d'appels relayés en même temps. Pour
plus, élargir la plage ici **et** dans `docker/turn/docker-compose.yml`.

## 3. L'API

Dans le service de l'API (Dokploy), ajouter :

```
TURN_URLS=stun:<domaine-ou-ip>:3478,turn:<domaine-ou-ip>:3478?transport=udp,turn:<domaine-ou-ip>:3478?transport=tcp
TURN_SECRET=<le même secret que le relais>
```

Puis redéployer l'API. L'API fabrique pour chaque appel un mot de passe
qui expire au bout de 12 heures ; le secret ne quitte jamais le serveur.

## 4. Vérifier

- Appeler entre un téléphone en 4G (wifi coupé) et un ordinateur : l'appel
  doit s'établir.
- En cas d'échec, le journal du relais montre les tentatives ; aucune
  tentative = ports fermés ou `TURN_URLS` mal écrit.

## Plus tard

- Le chiffrement TLS du relais (`turns:` sur le port 5349) pour les réseaux
  qui bloquent tout sauf le web : il faut un certificat pour le domaine du
  relais.
