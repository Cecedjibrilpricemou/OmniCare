# Sécuriser le serveur (lot S5)

Ce guide se suit **dans l'ordre**, sur le serveur de production (Ubuntu
24.04 chez Hostinger), puis sur celui de test. Chaque étape finit par une
vérification : ne passez pas à la suivante tant qu'elle n'est pas bonne.

Les conteneurs eux-mêmes sont déjà réglés dans le dépôt (lot S5a) : aucun
droit système inutile, l'API et les sites ne tournent jamais en root,
PostgreSQL et Redis seulement le temps de leur démarrage, et la base
n'écoute que sur le serveur lui-même.

Le guide a été suivi une première fois sur le serveur de production le
7 décembre 2026 : les pièges rencontrés ce jour-là y sont signalés.

---

## 0. Avant de commencer

- **Faites un instantané (snapshot) du serveur** chez l'hébergeur. S'il y a
  une erreur, on revient en arrière en une minute.
- **Deux fenêtres PowerShell**, qu'on ne confond pas :
  - la **fenêtre serveur** : on y est entré avec `ssh`, la ligne ressemble à
    `gestion@srv…:~$` (ou `root@srv…:~#`). On y tape les commandes `sudo`,
    `ls`, `apt`… ;
  - la **fenêtre ordinateur** : la ligne commence par `PS C:\…>`. On y tape
    les commandes `ssh`, `Get-Content`, `Test-NetConnection`.

  Une commande du serveur tapée dans la fenêtre ordinateur affiche des
  erreurs en rouge (« ls -la : paramètre introuvable », « wc n'est pas
  reconnu ») : rien n'est cassé, il faut seulement changer de fenêtre.
- **Gardez la fenêtre serveur ouverte** pendant les étapes 1 et 2 : elles
  changent la façon d'entrer, et on teste toujours depuis la fenêtre
  ordinateur. Si on se bloque dehors, la console de l'hébergeur permet
  encore d'entrer.
- Le mot de passe root se trouve, ou se change, chez Hostinger : **VPS →
  Gérer → Accès SSH → Mot de passe root**.

---

## 1. Un compte à vous, avec une clé SSH

On ne travaille plus en `root`, et on ne tape plus de mot de passe pour
entrer : une **clé** remplace le mot de passe. Elle est impossible à
deviner, et sans elle on ne peut pas entrer, même avec un mot de passe juste.

### 1.1 Le compte (fenêtre serveur, connecté en root)

```bash
adduser gestion
usermod -aG sudo gestion
groups gestion
```

`adduser` demande un mot de passe (deux fois) : il servira seulement pour
`sudo`, jamais pour entrer. Entrée pour les questions suivantes, puis `Y`.
`groups gestion` doit répondre `gestion : gestion sudo`.

### 1.2 Une clé réservée au serveur (fenêtre ordinateur)

Une clé à part, pour ne pas toucher à une clé qui servirait déjà ailleurs
(GitHub par exemple) et dont on aurait oublié la phrase de passe :

```powershell
ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\omnicare_serveur -C "omnicare-serveur"
```

**Donnez une phrase de passe et rangez-la tout de suite** dans votre
gestionnaire de mots de passe : si l'ordinateur est volé, la clé ne sert à
rien sans elle. Le fichier `omnicare_serveur` (sans `.pub`) ne quitte
**jamais** votre ordinateur.

### 1.3 Donner la clé publique au compte

Fenêtre ordinateur, afficher la clé **publique** (elle n'est pas secrète) :

```powershell
Get-Content $env:USERPROFILE\.ssh\omnicare_serveur.pub
```

Sélectionnez toute la ligne `ssh-ed25519 AAAA… omnicare-serveur` et copiez-la.

Fenêtre serveur, connecté en **gestion** (`ssh gestion@ADRESSE_IP`, avec le
mot de passe du compte, encore permis à ce stade). Tapez `echo "`, collez la
clé (clic droit), puis tapez `" > ~/.ssh/authorized_keys` :

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
echo "ssh-ed25519 AAAA…omnicare-serveur" > ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
wc -l ~/.ssh/authorized_keys
```

`wc -l` doit répondre `1 /home/gestion/.ssh/authorized_keys`.

Le 7 décembre, la commande « tout-en-un » (`type … | ssh …`) avait laissé
ce fichier **vide** sans rien signaler : on colle désormais la clé à la
main, et `wc -l` le confirme.

### 1.4 Le raccourci (fenêtre ordinateur)

```powershell
Add-Content -Path $env:USERPROFILE\.ssh\config -Value "`nHost omnicare`n    HostName ADRESSE_IP`n    User gestion`n    IdentityFile ~/.ssh/omnicare_serveur`n    IdentitiesOnly yes"
```

Désormais, `ssh omnicare` suffit pour entrer.

### Vérification (fenêtre ordinateur)

Ce test interdit le mot de passe : il ne réussit **que** si la clé marche.

```powershell
ssh -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no omnicare "echo cle-ok"
```

Il demande la phrase de passe de la clé, puis affiche `cle-ok`. Tant qu'il
répond `Permission denied`, **ne passez pas à l'étape 2** : vous resteriez
bloqué dehors.

---

## 2. Fermer l'entrée par mot de passe et l'entrée en root

**Avant :** dans Dokploy, menu **Remote Servers**. S'il y a un serveur
dans la liste, Dokploy s'y connecte peut-être en root : ne faites pas cette
étape sans en parler. Si la liste est vide (Dokploy gère seulement son
propre serveur, c'était le cas le 7 décembre), il n'utilise pas SSH.

Fenêtre serveur, connecté en `gestion` :

```bash
sudo tee /etc/ssh/sshd_config.d/10-omnicare.conf > /dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
EOF
sudo sshd -t && sudo systemctl restart ssh && echo redemarrage-ok
```

`sshd -t` vérifie le fichier : s'il affiche une erreur, rien n'est
redémarré. Les connexions déjà ouvertes ne sont pas coupées.

Le fichier commence par `10-` : il passe avant celui de l'hébergeur
(`50-cloud-init.conf`, qui autorise les mots de passe). Pour le confirmer :

```bash
sudo sshd -T | grep -iE "^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication) "
```

Attendu : `permitrootlogin no`, `pubkeyauthentication yes`,
`passwordauthentication no`, `kbdinteractiveauthentication no`.

### Vérification (fenêtre ordinateur, fenêtre serveur toujours ouverte)

| Commande | Résultat attendu |
|---|---|
| `ssh omnicare "echo ok"` | `ok`, après la phrase de passe de la clé |
| `ssh -o PubkeyAuthentication=no root@ADRESSE_IP` | `Permission denied`, sans demander de mot de passe |
| `ssh -o PubkeyAuthentication=no gestion@ADRESSE_IP` | `Permission denied`, sans demander de mot de passe |

---

## 3. Le pare-feu

### 3.1 Ce qui doit être ouvert, et rien d'autre

| Port | Protocole | Pour quoi |
|---|---|---|
| 22 | TCP | SSH |
| 80 | TCP | le site (redirigé vers HTTPS par Traefik) |
| 443 | TCP et UDP | le site en HTTPS (Traefik écoute aussi en UDP, pour HTTP/3) |

**Le jour où le relais des appels est installé** (docs/APPELS-RELAIS-TURN.md),
et pas avant : 3478 (UDP et TCP) et 49160 à 49200 (UDP).

**Jamais ouverts :**

| Port | Ce que c'est |
|---|---|
| 3000 | l'écran de Dokploy (voir l'étape 6) |
| 5432 | PostgreSQL |
| 6379 | Redis |
| 8080 à 8082 | les sites, que Traefik joint par le réseau interne |
| 2377, 7946, 4789 | les échanges internes de Docker (mode Swarm, utilisé par Dokploy) ; ils écoutaient sur toutes les adresses le 7 décembre |

### 3.2 Le pare-feu du serveur (ufw)

Fenêtre serveur :

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
sudo ufw status verbose
```

`ufw allow 22/tcp` **avant** `ufw enable`, sinon la connexion SSH coupe.
`ufw enable` demande une confirmation : `y`. Si quelque chose ne va plus
ensuite, `sudo ufw disable` remet tout comme avant.

Pour le relais des appels, plus tard : `sudo ufw allow 3478` et
`sudo ufw allow 49160:49200/udp`.

**La limite d'ufw : Docker le contourne** pour les ports que ses conteneurs
publient (ici le 3000 de Dokploy). Ce port se ferme à l'étape 6, et le
pare-feu de l'hébergeur (3.4) sert de seconde barrière.

### 3.3 Vérifications

Ce que le serveur écoute (fenêtre serveur) :

```bash
sudo docker ps --format '{{.Names}}\t{{.Ports}}'; echo -----; sudo ss -tulpn | grep -vE '127\.0\.0\.(1|53)|\[::1\]'
```

Dans la première liste, seuls Traefik (80, 443) et, jusqu'à l'étape 6,
Dokploy (3000) ont un port en `0.0.0.0`. Les sites et PostgreSQL montrent
`127.0.0.1:…` ; Redis, l'API et la sauvegarde, aucun port publié.

L'API voit toujours la base, Redis et internet (courriels, paiements) :

```bash
sudo docker exec omnicare-omnicare-ebctuv-api-1 wget -qO- http://127.0.0.1:3000/health; echo; sudo docker exec omnicare-omnicare-ebctuv-api-1 wget -q -O /dev/null https://registry.npmjs.org/ && echo sortie-ok
```

Attendu : `"postgres":"ok","redis":"ok"`, puis `sortie-ok`. (Le nom du
conteneur se lit dans la première liste.)

Depuis l'extérieur (fenêtre ordinateur) :

```powershell
Test-NetConnection ADRESSE_IP -Port 443   # TcpTestSucceeded : True
Test-NetConnection ADRESSE_IP -Port 2377  # TcpTestSucceeded : False
Test-NetConnection ADRESSE_IP -Port 5432  # TcpTestSucceeded : False
```

Puis ouvrez le site et connectez-vous : tout doit marcher comme avant.

### 3.4 Le pare-feu de l'hébergeur, en dernier

Chez Hostinger, sur la page du VPS, rubrique **Pare-feu** : une règle par
port du tableau 3.1, tout le reste refusé. Il filtre **avant** le serveur,
y compris les ports que Docker publie.

À faire **après** l'étape 6 : sinon il fermerait le 3000 avant que Dokploy
ait son adresse en HTTPS, et l'écran de Dokploy deviendrait injoignable.

---

## 4. Les mises à jour de sécurité automatiques

Chez Hostinger, `unattended-upgrades` est déjà installé. Pour s'en assurer :

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
cat /etc/apt/apt.conf.d/20auto-upgrades
```

Répondez **Oui** ; le fichier doit contenir les deux lignes `"1"`. Seules
les mises à jour **de sécurité** du système s'installent, chaque jour. Le
serveur ne redémarre pas tout seul : un redémarrage coupe le site une à
deux minutes.

**Quand l'écran d'accueil dit « System restart required »** (c'était le
cas le 7 décembre), redémarrez à une heure creuse :

```bash
sudo apt update && sudo apt upgrade -y
sudo reboot
```

La connexion se coupe ; attendez deux minutes, puis `ssh omnicare`. Les
services repartent seuls (`restart: unless-stopped`) : vérifiez le site.

Une fois par mois, sans attendre le message :

```bash
ls /var/run/reboot-required 2>/dev/null && echo "redemarrage a prevoir"
```

---

## 5. Bloquer les essais de connexion (fail2ban)

Même sans mot de passe SSH, des robots essaient sans arrêt. fail2ban bloque
pour une heure une adresse qui échoue cinq fois en dix minutes.

```bash
sudo apt update && sudo apt install -y fail2ban python3-systemd
sudo tee /etc/fail2ban/jail.d/omnicare.local > /dev/null <<'EOF'
[sshd]
enabled  = true
mode     = aggressive
backend  = systemd
journalmatch = _SYSTEMD_UNIT=ssh.service + _COMM=sshd
maxretry = 5
findtime = 10m
bantime  = 1h
EOF
sudo systemctl enable fail2ban && sudo systemctl restart fail2ban && sleep 3 && sudo fail2ban-client status sshd
```

Deux lignes indispensables sur Ubuntu 24.04, trouvées le 7 décembre :

- `journalmatch` : le service s'y appelle `ssh.service`. Sans cette ligne,
  fail2ban lit `sshd.service`, qui n'existe pas, et ne voit **rien**.
- `mode = aggressive` : les mots de passe étant refusés d'office, une
  tentative laisse « Connection reset/closed by authenticating user … »,
  que le mode normal ne compte pas.

### Vérification

`Journal matches` doit dire `_SYSTEMD_UNIT=ssh.service + _COMM=sshd`.
Puis **un seul** essai raté depuis la fenêtre ordinateur :

```powershell
ssh -o PubkeyAuthentication=no root@ADRESSE_IP
```

et, fenêtre serveur, `sudo fail2ban-client status sshd` : `Total failed`
doit avoir augmenté.

**Attention :** cinq échecs en dix minutes bloquent votre propre adresse
pendant une heure. Attendez, ou depuis la console de l'hébergeur :
`sudo fail2ban-client set sshd unbanip VOTRE_IP`.

---

## 6. Dokploy

### 6.1 La double authentification, pour chaque compte

Dans Dokploy : **Settings → Profile**, rubrique « 2FA », bouton pour
l'activer, puis scannez le code avec une application d'authentification
(Google Authenticator, Microsoft Authenticator, Aegis…). **Rangez les codes
de secours** hors du serveur, avec les autres secrets.

Dokploy ne permet pas d'imposer la double authentification à tous : chaque
personne qui a un compte doit l'activer elle-même.

### 6.2 Les comptes et les sessions

Ne gardez que les personnes qui déploient vraiment (liste des membres de
l'organisation). Dans **Settings → Sessions**, fermez les sessions que vous
ne reconnaissez pas.

### 6.3 L'écran de Dokploy derrière une adresse en HTTPS, puis fermer le port 3000

Aujourd'hui, l'écran de Dokploy répond sur `http://ADRESSE_IP:3000`, **en
clair et ouvert à tout internet**. Docker publie ce port lui-même : `ufw`
ne le bloque pas.

1. Créez l'enregistrement DNS, par exemple `dokploy.omnicare.pariso.tech`,
   vers l'adresse IP du serveur.
2. Dans Dokploy, **Settings → Web Server**, rubrique du domaine : cette
   adresse, avec HTTPS (Let's Encrypt).
3. Vérifiez que `https://dokploy.omnicare.pariso.tech` ouvre bien l'écran,
   avec un cadenas valide. **Connectez-vous par cette adresse.**
4. Toujours dans **Settings → Web Server**, menu **Server**, choisissez
   **« Disable Port 3000 »**. Dokploy redémarre et affiche la commande pour
   rouvrir le port : **notez-la** hors du serveur.

Si le menu n'apparaît pas, la même chose en ligne de commande sur le
serveur (commande de la documentation de Dokploy) :

```bash
sudo docker service update --publish-rm "published=3000,target=3000,mode=host" dokploy
```

### Vérification

```powershell
Test-NetConnection ADRESSE_IP -Port 3000   # TcpTestSucceeded : False
```

et `https://dokploy.…` ouvre toujours l'écran. Ensuite seulement : le
pare-feu de l'hébergeur (3.4).

---

## 7. Les images Docker

Déjà fait dans le dépôt (S5a) : l'API et les sites tournent sans root, aucun
conteneur n'a de droit système inutile, aucun n'a accès au moteur Docker.

À faire de votre côté **une fois par mois** : dans Dokploy, redéployer le
projet, pour que les images de base (Node, nginx, PostgreSQL, Redis)
prennent leurs correctifs. Ne jamais utiliser « Clean unused volumes » ni
« Clean all » : les volumes contiennent la base et les fichiers.

---

## Tableau de fin

| Vérification | Attendu | Fait |
|---|---|---|
| `ssh omnicare "echo ok"` | `ok`, avec la clé | |
| Root, ou un mot de passe | Refusés, sans question | |
| `sudo ufw status` | 22, 80, 443 (TCP et UDP), `deny (incoming)` par défaut | |
| Ports 2377, 5432, 6379, 8080 depuis l'extérieur | Fermés | |
| Site et connexion | Marchent | |
| `sudo fail2ban-client status sshd` | `ssh.service` dans `Journal matches` | |
| Mises à jour automatiques | Deux lignes `"1"` ; redémarrage fait | |
| Double authentification Dokploy | Activée sur chaque compte | |
| `https://dokploy.…` | Ouvre l'écran, cadenas valide | |
| Port 3000 depuis l'extérieur | Fermé | |
| Pare-feu de l'hébergeur | Seulement les ports du tableau 3.1 | |

Faites la même chose sur le serveur de test.
