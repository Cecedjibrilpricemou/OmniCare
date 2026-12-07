# Sécuriser le serveur (lot S5)

Ce guide se suit **dans l'ordre**, sur le serveur de production (Ubuntu ou
Debian), puis sur celui de test. Chaque étape finit par une vérification :
ne passez pas à la suivante tant qu'elle n'est pas bonne.

Les conteneurs eux-mêmes sont déjà réglés dans le dépôt (lot S5a) : aucun
droit système inutile, l'API et les sites ne tournent jamais en root,
PostgreSQL et Redis seulement le temps de leur démarrage, et la base
n'écoute que sur le serveur lui-même.

---

## 0. Avant de commencer

- **Faites un instantané (snapshot) du serveur** chez l'hébergeur. S'il y a
une erreur, on revient en arrière en une minute.
- **Gardez une connexion SSH ouverte pendant tout le guide.** Les étapes 1
et 2 changent la façon de se connecter : on teste toujours depuis une
**deuxième** fenêtre, et on ne ferme la première que quand la deuxième
entre bien. Si on se bloque dehors, la console de l'hébergeur (« console
VNC » ou « console web ») permet encore d'entrer.
- Notez l'adresse IP publique du serveur : elle sert à toutes les
vérifications « depuis l'extérieur ».

---



## 1. Un compte à vous, avec une clé SSH

On ne travaille plus en `root`, et on ne tape plus de mot de passe pour
entrer : une **clé** remplace le mot de passe. Elle est impossible à
deviner, et sans elle on ne peut pas entrer, même avec un mot de passe juste.

### 1.1 Sur votre ordinateur (PowerShell)

```powershell
ssh-keygen -t ed25519 -C "omnicare-serveur"
```

Acceptez l'emplaceme

nt proposé, et **donnez une phrase de passe** : si
l'ordinateur est volé, la clé ne sert à rien sans elle. Le fichier
`id_ed25519` (sans `.pub`) ne quitte **jamais** votre ordinateur.

### 1.2 Sur le serveur (connecté en root, comme aujourd'hui)

Remplacez `gestion` par le nom que vous voulez :

```bash
adduser gestion
usermod -aG sudo gestion
```

Le mot de passe demandé servira seulement pour `sudo`, pas pour entrer.

### 1.3 Donner votre clé publique à ce compte (PowerShell, sur votre ordinateur)

```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@ADRESSE_IP "mkdir -p /home/gestion/.ssh && cat >> /home/gestion/.ssh/authorized_keys && chown -R gestion:gestion /home/gestion/.ssh && chmod 700 /home/gestion/.ssh && chmod 600 /home/gestion/.ssh/authorized_keys"
```



### Vérification

Dans une **nouvelle** fenêtre PowerShell :

```powershell
ssh gestion@ADRESSE_IP
sudo whoami
```

On doit entrer **sans** mot de passe du serveur (seulement la phrase de
passe de la clé), et `sudo whoami` doit répondre `root`.

---



## 2. Fermer l'entrée par mot de passe et l'entrée en root

**Avant :** dans Dokploy, menu **Remote Servers**. S'il y a un serveur
dans la liste, Dokploy s'y connecte peut-être en root : prévenez-moi avant
cette étape. Si la liste est vide (Dokploy gère seulement son propre
serveur), continuez : il n'utilise pas SSH pour lui-même.

Connecté en `gestion` :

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
sudo sshd -t && sudo systemctl reload ssh
```

`sshd -t` vérifie le fichier : s'il affiche une erreur, rien n'est
rechargé ; envoyez-moi l'erreur.

### Vérification

Sans fermer la fenêtre ouverte, dans une **nouvelle** fenêtre :


| Commande (PowerShell)                               | Résultat attendu                                   |
| --------------------------------------------------- | -------------------------------------------------- |
| `ssh gestion@ADRESSE_IP`                            | Entre, comme avant                                 |
| `ssh root@ADRESSE_IP`                               | `Permission denied`                                |
| `ssh -o PubkeyAuthentication=no gestion@ADRESSE_IP` | `Permission denied`, sans demander de mot de passe |


---



## 3. Le pare-feu



### 3.1 Ce qui doit être ouvert, et rien d'autre


| Port          | Protocole  | Pour quoi                                         |
| ------------- | ---------- | ------------------------------------------------- |
| 22            | TCP        | SSH                                               |
| 80            | TCP        | le site (redirigé vers HTTPS par Traefik)         |
| 443           | TCP        | le site en HTTPS                                  |
| 3478          | UDP et TCP | le relais des appels (docs/APPELS-RELAIS-TURN.md) |
| 49160 à 49200 | UDP        | le son et l'image relayés                         |


**Jamais ouverts :** 3000 (l'écran de Dokploy, voir l'étape 6), 5432
(PostgreSQL), 6379 (Redis), 8080 à 8082 (les sites, que Traefik joint par
le réseau interne).

### 3.2 D'abord chez l'hébergeur

Dans l'espace client de l'hébergeur, cherchez « pare-feu », « firewall »
ou « groupe de sécurité ». Créez les règles du tableau ci-dessus, tout le
reste refusé, et attachez-les au serveur.

C'est **la barrière principale**, parce qu'elle filtre avant que les
paquets n'arrivent au serveur. Le pare-feu du serveur (`ufw`) a une limite
connue : **Docker le contourne** pour les ports que ses conteneurs
publient. Un port publié par erreur passerait `ufw`, mais pas le pare-feu de
l'hébergeur.

### 3.3 Puis sur le serveur (ufw)

```bash
sudo apt update && sudo apt install -y ufw
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 3478
sudo ufw allow 49160:49200/udp
sudo ufw enable
sudo ufw status verbose
```

`ufw allow 22/tcp` **avant** `ufw enable`, sinon la connexion SSH coupe.

### 3.4 Ce que Docker publie vraiment

```bash
sudo docker ps --format '{{.Names}}\t{{.Ports}}'
sudo ss -tulpn | grep -v '127.0.0.1\|::1'
```

Dans la première liste, seuls Traefik (80, 443), le relais (3478,
49160-49200) et, jusqu'à l'étape 6, Dokploy (3000) doivent avoir un port en
`0.0.0.0`. Les sites et PostgreSQL doivent montrer `127.0.0.1:…`. Redis,
l'API et la sauvegarde ne doivent montrer aucun port publié. Envoyez-moi
ces deux listes si un doute existe.

### Vérification depuis l'extérieur (PowerShell, sur votre ordinateur)

```powershell
Test-NetConnection ADRESSE_IP -Port 443   # TcpTestSucceeded : True
Test-NetConnection ADRESSE_IP -Port 5432  # TcpTestSucceeded : False
Test-NetConnection ADRESSE_IP -Port 6379  # TcpTestSucceeded : False
Test-NetConnection ADRESSE_IP -Port 8080  # TcpTestSucceeded : False
```

Puis passez un appel de la messagerie entre un téléphone en 4G et un
ordinateur : il doit s'établir (le relais passe toujours).

---



## 4. Les mises à jour de sécurité automatiques

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
```

Répondez **Oui**. Seules les mises à jour **de sécurité** du système sont
installées, chaque jour. Le serveur ne redémarre pas tout seul : un
redémarrage coupe le site.

### Vérification

```bash
cat /etc/apt/apt.conf.d/20auto-upgrades
sudo unattended-upgrade --dry-run --debug 2>&1 | tail -5
```

Le premier fichier doit contenir les deux lignes `"1"`. La seconde commande
ne doit afficher aucune erreur.

**Une fois par mois**, regardez si un redémarrage est demandé (un nouveau
noyau, par exemple) :

```bash
ls /var/run/reboot-required 2>/dev/null && echo "redemarrage a prevoir"
```

Si oui, redémarrez à une heure creuse (`sudo reboot`) ; les services
repartent seuls (`restart: unless-stopped`).

---



## 5. Bloquer les essais de mots de passe (fail2ban)

Même sans mot de passe SSH, des robots essaient sans arrêt. fail2ban bloque
pour une heure une adresse qui échoue cinq fois en dix minutes.

```bash
sudo apt install -y fail2ban python3-systemd
sudo tee /etc/fail2ban/jail.d/omnicare.local > /dev/null <<'EOF'
[sshd]
enabled  = true
backend  = systemd
maxretry = 5
findtime = 10m
bantime  = 1h
EOF
sudo systemctl enable --now fail2ban
sudo systemctl restart fail2ban
```



### Vérification

```bash
sudo fail2ban-client status sshd
```

On doit voir `Currently failed` et `Currently banned` (souvent déjà
quelques adresses bloquées au bout d'une journée).

**Attention :** si vous vous trompez de clé cinq fois, votre propre
adresse est bloquée une heure. Pour la débloquer depuis la console de
l'hébergeur : `sudo fail2ban-client set sshd unbanip VOTRE_IP`.

---



## 6. Dokploy



### 6.1 La double authentification, pour chaque compte

Dans Dokploy : **Settings → Profile**, rubrique « 2FA », bouton pour
l'activer, puis scannez le code avec une application d'authentification
(Google Authenticator, Microsoft Authenticator, Aegis…). **Rangez les codes
de secours** hors du serveur, avec les autres secrets.

Dokploy ne permet pas d'imposer la double authentification à tous : chaque
personne qui a un compte doit l'activer elle-même.

### 6.2 Les comptes

Dans **Settings → Users**, ne gardez que les personnes qui déploient
vraiment. Retirez tout compte d'essai ou d'une personne partie.

### 6.3 L'écran de Dokploy derrière une adresse en HTTPS, puis fermer le port 3000

Aujourd'hui, l'écran de Dokploy répond peut-être sur `http://ADRESSE_IP:3000`,
**en clair et ouvert à tout internet**. Docker publie ce port lui-même : `ufw`
ne le bloque pas.

1. Donnez une adresse à l'écran de Dokploy, par exemple
  `dokploy.omnicare.pariso.tech` : **Settings → Web Server**, rubrique du
   domaine, avec HTTPS (Let's Encrypt). Créez d'abord l'enregistrement DNS
   vers l'adresse IP du serveur.
2. Vérifiez que `https://dokploy.omnicare.pariso.tech` ouvre bien l'écran,
  avec un cadenas valide. **Connectez-vous par cette adresse.**
3. Toujours dans **Settings → Web Server**, menu **Server**, choisissez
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

et `https://dokploy.…` ouvre toujours l'écran.

---



## 7. Les images Docker

Déjà fait dans le dépôt (S5a) : l'API et les sites tournent sans root, aucun
conteneur n'a de droit système inutile, aucun n'a accès au moteur Docker.

À faire de votre côté **une fois par mois** : dans Dokploy, redéployer le
projet avec l'option de reconstruction (sans cache) si elle existe, pour que
les images de base (Node, nginx, PostgreSQL, Redis) prennent leurs
correctifs. Ne jamais utiliser « Clean unused volumes » ni « Clean all » :
les volumes contiennent la base et les fichiers.

---



## Tableau de fin


| Vérification                              | Attendu                                       | Fait |
| ----------------------------------------- | --------------------------------------------- | ---- |
| `ssh gestion@ADRESSE_IP`                  | Entre avec la clé                             |      |
| `ssh root@ADRESSE_IP`                     | Refusé                                        |      |
| Entrée par mot de passe                   | Refusée                                       |      |
| Pare-feu de l'hébergeur                   | Seulement 22, 80, 443, 3478, 49160-49200      |      |
| `sudo ufw status`                         | Les mêmes ports, `deny (incoming)` par défaut |      |
| Ports 5432, 6379, 8080 depuis l'extérieur | Fermés                                        |      |
| Port 3000 depuis l'extérieur              | Fermé                                         |      |
| `https://dokploy.…`                       | Ouvre l'écran, cadenas valide                 |      |
| Double authentification Dokploy           | Activée sur chaque compte                     |      |
| `/etc/apt/apt.conf.d/20auto-upgrades`     | Deux lignes `"1"`                             |      |
| `sudo fail2ban-client status sshd`        | Répond                                        |      |
| Un appel 4G ↔ ordinateur                  | S'établit                                     |      |


Faites la même chose sur le serveur de test.