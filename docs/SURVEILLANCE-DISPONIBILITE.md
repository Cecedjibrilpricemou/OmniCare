# Surveillance de disponibilité (S7b)

> Mis en place le 2026-12-13. Les alertes par e-mail de S7a viennent **de
> l'API elle-même** : si le serveur entier tombe, personne ne les envoie. Il
> faut donc un service **extérieur** qui regarde la plateforme de loin, toutes
> les 5 minutes, et prévient par e-mail quand elle ne répond plus.

## L'adresse de santé publique

`https://omnicare.pariso.tech/api/v1/sante`

| Réponse | Signification |
|---|---|
| `200` `{"statut":"ok"}` | l'API répond, la base de données et Redis aussi |
| `503` `{"statut":"indisponible"}` | l'API répond, mais la base ou Redis est en panne |
| pas de réponse, ou `502` / `504` | l'API est arrêtée, ou le serveur entier |

Elle ne donne **aucun détail** (ni version, ni environnement, ni le nom de ce
qui est tombé) : elle est ouverte à tous. Le détail se lit dans les journaux
de l'API, dans Dokploy.

**Ne pas surveiller `/health`.** Cette adresse sert au contrôle interne de
Docker et n'est pas joignable de l'extérieur : depuis Internet,
`https://omnicare.pariso.tech/health` renvoie la page d'accueil du site, avec
un « 200 ». La sonde dirait « en ligne » même avec l'API arrêtée.

L'adresse a son propre quota (30 requêtes par minute et par adresse IP) : la
sonde ne consomme pas celui des personnes.

## Les sondes

Une vérification toutes les **5 minutes**. Alertes **par e-mail uniquement**.

| Sonde | Type | Adresse | Ce qu'elle surveille |
|---|---|---|---|
| API et base | HTTP(s) | `https://omnicare.pariso.tech/api/v1/sante` | l'API, la base de données, Redis |
| Site patient | HTTP(s) | `https://omnicare.pariso.tech` | le site des patients |
| Site pro | HTTP(s) | `https://pro.omnicare.pariso.tech` | l'espace des soignants |
| Site admin | HTTP(s) | `https://admin.omnicare.pariso.tech` | l'administration |
| Relais d'appels | Port | l'adresse du serveur dans `TURN_URLS`, port `3478` | le relais TURN des appels (voir `APPELS-RELAIS-TURN.md`) |

**La sonde « Port » : l'adresse seule dans le premier champ.** Le port va
dans sa propre case (`TCP port` : `3478`). Écrire `adresse:3478` dans le champ
de l'adresse donne une sonde toujours rouge (« Gateway Timeout »), alors que le
relais marche (constaté le 2026-12-13).

Ne mettre ni mot de passe, ni jeton, ni adresse privée dans une sonde : le
service de surveillance est extérieur.

## Quand une alerte arrive

| Sonde en panne | Ce que ça veut dire | Quoi faire |
|---|---|---|
| Les cinq en même temps | le serveur entier est tombé, ou son réseau | panneau Hostinger : l'état du VPS, le redémarrer si besoin ; vérifier que l'abonnement n'a pas expiré |
| Les trois sites et « API et base » | le proxy de Dokploy (Traefik) ou les certificats | Dokploy : l'état de Traefik, les domaines |
| « API et base » seule, en `503` | la base ou Redis | Dokploy : l'état des services `postgres` et `redis`, leurs journaux |
| « API et base » seule, sans réponse ou en `502` | l'API est arrêtée ou redémarre en boucle | Dokploy : les journaux du service `api` |
| Un seul site | le conteneur de ce site | Dokploy : le service `web`, `web-pro` ou `web-admin` |
| Relais d'appels seul | le conteneur TURN, ou le pare-feu | Dokploy : le service TURN ; le pare-feu du VPS (port 3478 en UDP et TCP) |

Un déploiement peut provoquer une courte panne (une ou deux minutes) : une
alerte suivie d'un « retour à la normale » quelques minutes après, pendant un
déploiement, n'appelle rien.

Pendant ces minutes, les utilisateurs voient « La plateforme se met à jour.
Réessayez dans une minute. » plutôt qu'une erreur sans rapport, et les écrans
relisent leurs données tout seuls (après 5, 10 puis 15 secondes). nginx
répond toujours `502` dans ce cas, avec ce message : le tableau ci-dessus
reste valable.

**Jamais « Clean unused volumes » ni « Clean all » dans Dokploy** pour
dépanner : ces boutons effacent les données.

Si la panne ressemble à une attaque (un service ou un compte inconnu dans
Dokploy, des données effacées ou bloquées) : `PLAN-INCIDENT.md`.

## Vérifier que la surveillance marche

1. Les cinq sondes sont au vert dans le tableau de bord du service.
2. Envoyer une notification d'essai au contact e-mail (le service le propose
   dans la fiche du contact) et vérifier qu'elle arrive, courriers
   indésirables compris.
3. Après chaque changement de domaine, revérifier les adresses des sondes.

## Vérifié le 2026-12-13

- Les cinq sondes créées chez UptimeRobot (plan gratuit, usage commercial
  permis par ses conditions), vérification toutes les 5 minutes depuis
  l'Europe, alertes par e-mail : toutes au vert.

- `GET /api/v1/sante` : `200` quand tout va bien ; `503` avec la base en
  panne, avec Redis en panne, ou avec une base qui ne répond pas en 3
  secondes ; aucun détail dans la réponse ; répond aussi à `HEAD`
  (`apps/api/tests/s7b-sante-publique.test.ts`).
