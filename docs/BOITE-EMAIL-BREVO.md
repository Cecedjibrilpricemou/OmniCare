# Une adresse e-mail par structure (messagerie, lot 4)

Chaque structure reçoit une adresse du type
`clinique-du-fleuve@boite.omnicare.pariso.tech`. Un e-mail envoyé à cette
adresse arrive dans sa « Boîte de la structure », comme un message écrit
depuis la carte ou le QR code.

Tant que les réglages ci-dessous ne sont pas faits, rien ne change. Aucune
adresse n'est affichée, et l'API refuse tout envoi de Brevo.

## Comment ça marche

1. Quelqu'un écrit à `clinique-du-fleuve@boite.omnicare.pariso.tech`.
2. Les MX du sous-domaine mènent à Brevo, qui reçoit l'e-mail.
3. Brevo l'analyse et le transmet à l'API, en joignant un en-tête secret.
4. L'API vérifie le secret, puis range l'e-mail dans la boîte de la clinique.
   Elle garde le texte seul : ni le HTML, ni les pièces jointes, dont elle
   note seulement le nombre.
5. L'équipe répond depuis la boîte. La réponse part au nom de la structure.
   « Répondre à » est l'adresse de la structure : si le visiteur répond à son
   tour, son e-mail revient dans la boîte.

L'API écarte sans bruit :

- le pourriel (note de Brevo de 5 ou plus) ;
- les réponses automatiques (absences, accusés), pour éviter les boucles ;
- les envois de masse ;
- ce qui vient du domaine de la boîte lui-même ;
- un e-mail déjà reçu ;
- une adresse qui n'existe pas.

Le plafond de 30 messages par structure et par jour s'applique aussi.

## Ce que vous réglez vous-même, une seule fois

### 1. Le sous-domaine

Choisissez un sous-domaine réservé à ces adresses, par exemple
`boite.omnicare.pariso.tech`. Brevo exige qu'il soit **différent du domaine
qui envoie** les e-mails de la plateforme.

Chez le gestionnaire du domaine `pariso.tech`, ajoutez deux lignes MX sur ce
sous-domaine :

| Nom | Type | Priorité | Valeur |
|---|---|---|---|
| `boite.omnicare` | MX | 10 | `inbound1.sendinblue.com.` |
| `boite.omnicare` | MX | 20 | `inbound2.sendinblue.com.` |

La prise en compte peut prendre plusieurs heures.

Le sous-domaine doit ensuite être **ajouté et authentifié dans Brevo lui-même**.
Que `pariso.tech` soit déjà authentifié ne suffit pas : sans cela, Brevo
répond `Domain is not found or is inactive` à l'étape 4.

1. Brevo, Paramètres, « Expéditeurs, domaines et IP dédiées », onglet
   « Domaines », « Ajouter un nouveau domaine » : `boite.omnicare.pariso.tech`.
2. Sous-domaine personnalisé : laisser vide (facultatif, inutile ici).
3. Méthode : **« Enregistrements DNS individuels »**, en manuel. Ne pas prendre
   « Configuration gérée par Brevo » : elle confie tout le sous-domaine à Brevo
   par une ligne NS, et les lignes MX posées chez Hostinger ne seraient plus
   lues.
4. Poser chez Hostinger les lignes données par Brevo : un TXT `brevo-code` sur
   `boite.omnicare`, deux CNAME `brevo1._domainkey.boite.omnicare` et
   `brevo2._domainkey.boite.omnicare`. La ligne DMARC est déjà couverte par
   celle de `pariso.tech`.
5. Dans le champ « Name » de Hostinger, ne jamais écrire `.pariso.tech` : il
   est ajouté tout seul.
6. « Vérifier les enregistrements », puis « Authentifier le domaine ».
   « Sans marque » reste affiché : sans importance, rien n'est envoyé depuis ce
   sous-domaine.

### 2. Le secret

Fabriquez une suite d'au moins 32 caractères au hasard, par exemple avec un
gestionnaire de mots de passe, ou dans un terminal où Node est installé :

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**Ne l'envoyez à personne, ni dans une conversation.**

### 3. Dokploy

Dans les variables d'environnement de l'API, ajoutez :

```
BOITE_DOMAINE=boite.omnicare.pariso.tech
BREVO_ENTRANT_SECRET=<le secret de l'étape 2>
```

Puis redéployez l'API.

### 4. Brevo : créer la réception

La création se fait seulement par l'API de Brevo, pas depuis ses écrans, avec
une clé d'API Brevo.

Créez une clé à part (Brevo, « SMTP et API », onglet « Clés API ») en accès
restreint, avec **Webhooks sur « Read/write »** et tout le reste sur « None ».
Une clé restreinte sans ce droit donne
`api key is not authorized for resource "webhooks"`.

Sous Windows, dans PowerShell (la commande `curl` de PowerShell n'est pas le
vrai curl). La clé et le secret sont demandés au clavier, pour ne pas rester
dans l'historique :

```powershell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$cle = Read-Host "Cle API Brevo"
$secret = Read-Host "Secret de la boite"
$corps = @{
  type        = "inbound"
  events      = @("inboundEmailProcessed")
  domain      = "boite.omnicare.pariso.tech"
  url         = "https://omnicare.pariso.tech/api/v1/boite-structure/entrant"
  description = "Boites des structures"
  headers     = @(@{ key = "X-Boite-Secret"; value = $secret })
} | ConvertTo-Json -Depth 4
Invoke-RestMethod -Method Post -Uri "https://api.brevo.com/v3/webhooks" -Headers @{ "api-key" = $cle } -ContentType "application/json" -Body $corps
```

Sous Linux ou macOS, en remplaçant les deux valeurs entre chevrons :

```
curl -X POST https://api.brevo.com/v3/webhooks \
  -H "api-key: <votre clé d'API Brevo>" \
  -H "content-type: application/json" \
  -d '{
    "type": "inbound",
    "events": ["inboundEmailProcessed"],
    "domain": "boite.omnicare.pariso.tech",
    "url": "https://omnicare.pariso.tech/api/v1/boite-structure/entrant",
    "description": "Boites des structures",
    "headers": [{ "key": "X-Boite-Secret", "value": "<le secret de l étape 2>" }]
  }'
```

Brevo répond avec un numéro de webhook : c'est bon signe.

### 5. Vérifier

1. Le directeur d'une clinique ouvre « Boîte de la structure ». Son adresse
   s'affiche en haut de la page.
2. Depuis votre propre messagerie, écrivez à cette adresse.
3. Quelques instants plus tard, le message apparaît dans la boîte, avec la
   mention « Reçu par e-mail ».

Si rien n'arrive, regardez les journaux de l'API :

- `courriel ecarte` donne la raison de l'écart ;
- une réponse 401 veut dire que le secret de Brevo et celui de Dokploy
  diffèrent.

## L'adresse de chaque structure

- Elle est attribuée à la première ouverture de la boîte, à partir du nom de
  la structure (sans accents ni espaces). Si ce nom est déjà pris, on ajoute
  `-2`, `-3`, etc.
- Le responsable peut la changer **une seule fois**, depuis la boîte. Le
  changement est écrit au journal d'audit.
- Quelques adresses sont réservées et ne sont jamais attribuées :
  `postmaster`, `abuse`, `contact`, `support`, etc.

## Points non documentés par Brevo

La documentation de Brevo ne dit pas si un envoi est rejoué après une erreur
de l'API, ni avec quel délai. Chaque e-mail porte son identifiant
(Message-ID) : s'il arrive deux fois, il n'entre qu'une fois dans la boîte.

La note de pourriel apparaît sous deux noms dans la documentation (`SpamScore`
et `Spam.Score`) ; l'API lit les deux.

Le code est dans :

- `apps/api/src/services/boite-email.service.ts` ;
- `apps/api/src/routes/boite-structure.routes.ts` (route `POST /entrant`).
