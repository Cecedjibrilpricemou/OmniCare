#!/bin/sh
# S6a : copie d'une archive hors du serveur (Backblaze B2, par son interface
# compatible S3). Voir docs/SAUVEGARDES.md, « Copie hors du serveur ».
#
#   copier-distant.sh <archive .tar.enc>
#
# **Pourquoi.** Une sauvegarde qui reste sur le serveur disparait avec lui :
# panne, VPS expire, ou pirate qui chiffre tout pour une rancon et efface les
# archives au passage. La copie part chaque nuit vers un stockage dont le
# compartiment est verrouille (Object Lock) : la cle posee ici peut AJOUTER
# des fichiers, ni les effacer ni les remplacer, pendant toute la duree du
# verrou. Meme un pirate maitre du serveur ne detruit pas ces copies.
#
# L'archive est deja chiffree (AES-256, BACKUP_ENCRYPTION_KEY) : le stockage
# ne voit jamais une donnee lisible, et cette cle-la ne part jamais.
#
# Variables (toutes les quatre, ou aucune) :
#   SAUVEGARDE_DISTANT_ENDPOINT     https://s3.<region>.backblazeb2.com
#   SAUVEGARDE_DISTANT_BUCKET       le compartiment
#   SAUVEGARDE_DISTANT_CLE_ID       keyID de la cle d'application
#   SAUVEGARDE_DISTANT_CLE_SECRETE  applicationKey (jamais affichee)
#   SAUVEGARDE_DISTANT_REGION       facultative : deduite de l'adresse
#
# Sans aucune des quatre : la copie est INACTIVE (etat ecrit, code 0), rien
# ne change pour une installation qui n'en a pas. Avec une partie seulement :
# ECHEC, en nommant celles qui manquent (jamais leur valeur).
#
# L'etat va dans DERNIERE_COPIE_DISTANTE, a cote de DERNIERE_SAUVEGARDE :
#   OK <date> <nom> | ECHEC <date> <etape> | INACTIVE <date>
# Le healthcheck de l'image le lit : une copie echouee rend le service
# « unhealthy » dans Dokploy. Un echec ici ne touche pas la sauvegarde
# locale, deja rangee et relue.
set -eu

ARCHIVE="${1:-}"
DEST="${SAUVEGARDE_DEST:-/sauvegardes}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
ETAPE="demarrage"
TMP="$(mktemp -d /tmp/copie.XXXXXX)"
umask 077

# S7a : l'etat est aussi publie dans un dossier partage avec l'API, en
# lecture seule pour elle, qui envoie les alertes par e-mail. Les fichiers
# d'etat seulement, jamais une archive.
publier_etat() {
  [ -n "${SAUVEGARDE_ETAT:-}" ] && [ -d "$SAUVEGARDE_ETAT" ] || return 0
  cp "$1" "$SAUVEGARDE_ETAT/$2.tmp" && chmod 0644 "$SAUVEGARDE_ETAT/$2.tmp" && mv "$SAUVEGARDE_ETAT/$2.tmp" "$SAUVEGARDE_ETAT/$2"
}

ecrire_etat() {
  printf '%s %s %s\n' "$1" "$TS" "$2" > "$DEST/DERNIERE_COPIE_DISTANTE.tmp" \
    && mv "$DEST/DERNIERE_COPIE_DISTANTE.tmp" "$DEST/DERNIERE_COPIE_DISTANTE"
  publier_etat "$DEST/DERNIERE_COPIE_DISTANTE" DERNIERE_COPIE_DISTANTE || true
}

fin() {
  code=$?
  rm -rf "$TMP"
  if [ "$code" -ne 0 ]; then
    echo "[copie distante] ECHEC a l'etape : $ETAPE" >&2
    ecrire_etat ECHEC "$ETAPE" || true
  fi
  exit "$code"
}
trap fin EXIT

ENDPOINT="${SAUVEGARDE_DISTANT_ENDPOINT:-}"
BUCKET="${SAUVEGARDE_DISTANT_BUCKET:-}"
CLE_ID="${SAUVEGARDE_DISTANT_CLE_ID:-}"
CLE_SECRETE="${SAUVEGARDE_DISTANT_CLE_SECRETE:-}"

if [ -z "$ENDPOINT$BUCKET$CLE_ID$CLE_SECRETE" ]; then
  echo "[copie distante] non configuree (SAUVEGARDE_DISTANT_*) : l'archive reste sur le serveur seulement"
  ecrire_etat INACTIVE "-"
  exit 0
fi

ETAPE="reglages incomplets"
MANQUE=""
[ -n "$ENDPOINT" ] || MANQUE="$MANQUE SAUVEGARDE_DISTANT_ENDPOINT"
[ -n "$BUCKET" ] || MANQUE="$MANQUE SAUVEGARDE_DISTANT_BUCKET"
[ -n "$CLE_ID" ] || MANQUE="$MANQUE SAUVEGARDE_DISTANT_CLE_ID"
[ -n "$CLE_SECRETE" ] || MANQUE="$MANQUE SAUVEGARDE_DISTANT_CLE_SECRETE"
if [ -n "$MANQUE" ]; then
  ETAPE="reglages incomplets, il manque :$MANQUE"
  exit 1
fi

ETAPE="adresse non chiffree"
case "$ENDPOINT" in
  https://*) ;;
  *) exit 1 ;;
esac
ENDPOINT="${ENDPOINT%/}"

# Chaque controle sort explicitement : sous `set -e`, un `A && B` dont A
# echoue ne fait PAS sortir le script (essaye : la copie continuait sans
# archive).
ETAPE="region introuvable (SAUVEGARDE_DISTANT_REGION)"
REGION="${SAUVEGARDE_DISTANT_REGION:-}"
if [ -z "$REGION" ]; then
  # https://s3.eu-central-003.backblazeb2.com -> eu-central-003
  REGION="$(printf '%s' "$ENDPOINT" | sed -n 's#^https://s3\.\([a-z0-9-]*\)\..*#\1#p')"
fi
if [ -z "$REGION" ]; then exit 1; fi

ETAPE="archive absente"
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then exit 1; fi
NOM="$(basename "$ARCHIVE")"

# La cle secrete passe par un fichier lisible par root seul, jamais par la
# ligne de commande (visible dans la liste des processus).
CONFIG="$TMP/curl.conf"
printf 'user = "%s:%s"\n' "$CLE_ID" "$CLE_SECRETE" > "$CONFIG"

# PUT d'un fichier avec son empreinte (Content-MD5) : c'est le stockage qui
# la recalcule et refuse un envoi tronque ou altere en route (curl --fail en
# fait alors un echec). Un compartiment verrouille l'exige d'ailleurs.
envoyer() {
  fichier="$1"
  cle="$2"
  openssl dgst -md5 -binary "$fichier" > "$TMP/md5"
  md5="$(openssl base64 -A < "$TMP/md5")"
  if [ -z "$md5" ]; then exit 1; fi
  curl -K "$CONFIG" --aws-sigv4 "aws:amz:$REGION:s3" \
    --silent --show-error --fail \
    --connect-timeout 30 --max-time 7200 \
    --retry 3 --retry-all-errors --retry-delay 20 \
    --header "Content-MD5: $md5" \
    --upload-file "$fichier" \
    --output /dev/null \
    "$ENDPOINT/$BUCKET/$cle"
}

echo "[copie distante] $NOM -> $BUCKET ($REGION)"

ETAPE="envoi de l'archive"
envoyer "$ARCHIVE" "omnicare/$NOM"

if [ -f "$ARCHIVE.sha256" ]; then
  ETAPE="envoi de l'empreinte"
  envoyer "$ARCHIVE.sha256" "omnicare/$NOM.sha256"
fi

ecrire_etat OK "$NOM"
echo "[copie distante] terminee et verifiee - $NOM"
