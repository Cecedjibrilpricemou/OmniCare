#!/bin/sh
# Restaurer une sauvegarde faite par sauvegarder.sh.
#
#   restaurer.sh <archive> [--oui] [--base-seulement | --fichiers-seulement]
#
# Sans --oui, rien n'est ecrit : l'archive est dechiffree, verifiee, et le
# script dit ce qu'il ferait. C'est aussi la facon de **verifier qu'une
# archive se restaure**, sans risque.
#
# Avec --oui :
#   - la base cible est **remplacee** par celle de l'archive ;
#   - le contenu de stockage-prive/ et uploads/ est **remplace** par celui de
#     l'archive.
# Arretez l'API avant : elle ne doit ni ecrire pendant la restauration, ni
# garder en memoire ce qui n'existe plus.
#
# Variables : les memes que sauvegarder.sh (PG*, BACKUP_ENCRYPTION_KEY,
# SAUVEGARDE_DONNEES), et SAUVEGARDE_UID, le compte proprietaire des
# fichiers restaures (1000, celui de l'API dans son conteneur).
set -eu

DONNEES="${SAUVEGARDE_DONNEES:-/donnees}"
PROPRIETAIRE="${SAUVEGARDE_UID:-1000}"
ITERATIONS=200000

ARCHIVE="${1:-}"
shift || true
OUI=non
QUOI=tout
for a in "$@"; do
  case "$a" in
    --oui) OUI=oui ;;
    --base-seulement) QUOI=base ;;
    --fichiers-seulement) QUOI=fichiers ;;
    *) echo "Option inconnue : $a" >&2; exit 2 ;;
  esac
done

if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Usage : restaurer.sh <archive .tar.enc> [--oui] [--base-seulement | --fichiers-seulement]" >&2
  echo "Archives disponibles :" >&2
  ls -1t /sauvegardes/omnicare_*.tar.enc 2>/dev/null | head -10 >&2 || true
  exit 2
fi
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY absente : sans elle, l archive ne se dechiffre pas}"

TMP="$(mktemp -d /tmp/restauration.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT

# L'empreinte de l'archive elle-meme, si elle a ete gardee a cote.
if [ -f "$ARCHIVE.sha256" ]; then
  (cd "$(dirname "$ARCHIVE")" && sha256sum -c "$(basename "$ARCHIVE").sha256" > /dev/null) \
    || { echo "[restauration] L'archive ne correspond pas a son empreinte : abimee ou modifiee. Arret." >&2; exit 1; }
fi

echo "[restauration] Dechiffrement et verification de $(basename "$ARCHIVE")..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter "$ITERATIONS" -pass env:BACKUP_ENCRYPTION_KEY -in "$ARCHIVE" | tar -C "$TMP" -xf - \
  || { echo "[restauration] Dechiffrement impossible : mauvaise cle, ou archive abimee." >&2; exit 1; }
(cd "$TMP" && sha256sum -c MANIFESTE.sha256 > /dev/null) \
  || { echo "[restauration] Le contenu ne correspond pas au manifeste. Arret." >&2; exit 1; }
pg_restore --list "$TMP/base.dump" > /dev/null
echo "[restauration] Archive verifiee :"
sed 's/^/    /' "$TMP/INFOS.txt"

if [ "$OUI" != oui ]; then
  echo "[restauration] Verification seulement. Pour restaurer ($QUOI) dans la base « $PGDATABASE » et $DONNEES, relancez avec --oui."
  exit 0
fi

if [ "$QUOI" != fichiers ]; then
  echo "[restauration] Base « $PGDATABASE » : remplacement..."
  pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error \
    --dbname="$PGDATABASE" "$TMP/base.dump"
fi

if [ "$QUOI" != base ]; then
  for d in stockage-prive uploads; do
    if tar -tzf "$TMP/fichiers.tar.gz" | grep -q "^$d/"; then
      echo "[restauration] Fichiers : $d/ remplace..."
      mkdir -p "$DONNEES/$d"
      # Le contenu seulement : le dossier est le point de montage du volume.
      find "$DONNEES/$d" -mindepth 1 -delete
      tar -C "$DONNEES" -xzf "$TMP/fichiers.tar.gz" "$d"
      chown -R "$PROPRIETAIRE:$PROPRIETAIRE" "$DONNEES/$d"
    fi
  done
fi

echo "[restauration] Terminee. Redemarrez l'API."
