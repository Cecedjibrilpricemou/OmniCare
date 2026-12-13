#!/bin/sh
# Sauvegarde complete d'OmniCare : la base ET les fichiers deposes.
#
# Une archive par passage, chiffree (AES-256, cle BACKUP_ENCRYPTION_KEY),
# qui contient :
#   - base.dump        la base PostgreSQL (pg_dump, format compresse) ;
#   - fichiers.tar.gz  stockage-prive/ (pieces d'agrement, pieces des
#                      livreurs, factures scannees) et uploads/ (logos,
#                      avatars, images publiques) ;
#   - MANIFESTE.sha256 l'empreinte de chacun, verifiee a la restauration ;
#   - INFOS.txt        la date, les tailles, le nombre de fichiers.
#
# **Une archive n'est rangee sous son nom definitif qu'apres avoir ete
# relue** : dechiffree, empreintes verifiees, base listee. Une sauvegarde qui
# ne se relit pas n'en est pas une.
#
# La base seule ne suffit pas : elle ne garde que le nom des fichiers. Une
# base restauree sans eux donne des dossiers qui pointent vers le vide.
#
# Lance par `demarrer.sh` (au demarrage, puis chaque nuit). Variables :
#   BACKUP_ENCRYPTION_KEY       obligatoire, 32 caracteres au moins
#   PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE   la base a sauvegarder
#   SAUVEGARDE_DEST             ou ecrire (defaut /sauvegardes)
#   SAUVEGARDE_DONNEES          ou lire les fichiers (defaut /donnees)
#   SAUVEGARDE_RETENTION_JOURS  duree de conservation (defaut 14)
set -eu

DEST="${SAUVEGARDE_DEST:-/sauvegardes}"
DONNEES="${SAUVEGARDE_DONNEES:-/donnees}"
RETENTION="${SAUVEGARDE_RETENTION_JOURS:-14}"
# Meme si la retention les rend anciennes, les dernieres archives restent :
# si les sauvegardes echouent un mois durant, on ne doit pas se retrouver
# sans aucune.
GARDER_AU_MOINS=3
ITERATIONS=200000

TS="$(date -u +%Y%m%dT%H%M%SZ)"
ETAPE="demarrage"
TMP="$(mktemp -d /tmp/sauvegarde.XXXXXX)"
umask 077

# S7a : l'etat est aussi publie dans un dossier partage avec l'API, en
# lecture seule pour elle, qui envoie les alertes par e-mail. Les fichiers
# d'etat seulement, jamais une archive.
publier_etat() {
  [ -n "${SAUVEGARDE_ETAT:-}" ] && [ -d "$SAUVEGARDE_ETAT" ] || return 0
  cp "$1" "$SAUVEGARDE_ETAT/$2.tmp" && chmod 0644 "$SAUVEGARDE_ETAT/$2.tmp" && mv "$SAUVEGARDE_ETAT/$2.tmp" "$SAUVEGARDE_ETAT/$2"
}

ecrire_etat() {
  printf '%s %s %s\n' "$1" "$TS" "$2" > "$DEST/DERNIERE_SAUVEGARDE.tmp" && mv "$DEST/DERNIERE_SAUVEGARDE.tmp" "$DEST/DERNIERE_SAUVEGARDE"
  publier_etat "$DEST/DERNIERE_SAUVEGARDE" DERNIERE_SAUVEGARDE || true
}

fin() {
  code=$?
  rm -rf "$TMP"
  rm -f "$DEST/omnicare_$TS.tar.enc.partiel"
  if [ "$code" -ne 0 ]; then
    echo "[sauvegarde] ECHEC a l'etape : $ETAPE" >&2
    ecrire_etat ECHEC "$ETAPE" || true
  fi
  exit "$code"
}
trap fin EXIT

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ] || [ "${#BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
  ETAPE="cle de chiffrement absente ou trop courte (32 caracteres au moins)"
  exit 1
fi
mkdir -p "$DEST"

echo "[sauvegarde] $TS : debut"

ETAPE="copie de la base"
pg_dump --format=custom --no-owner --no-privileges --file="$TMP/base.dump"
pg_restore --list "$TMP/base.dump" > /dev/null

ETAPE="copie des fichiers"
DOSSIERS=""
for d in stockage-prive uploads; do
  [ -d "$DONNEES/$d" ] && DOSSIERS="$DOSSIERS $d"
done
if [ -n "$DOSSIERS" ]; then
  # shellcheck disable=SC2086
  tar -C "$DONNEES" -czf "$TMP/fichiers.tar.gz" $DOSSIERS
  # shellcheck disable=SC2086
  NB_FICHIERS="$(cd "$DONNEES" && find $DOSSIERS -type f | wc -l | tr -d ' ')"
else
  # Aucun dossier (installation neuve) : une archive vide, faite d'un dossier
  # vide. Le tar de busybox refuse « -T /dev/null » (« empty archive ») et
  # faisait echouer toute la sauvegarde.
  mkdir "$TMP/vide"
  tar -C "$TMP/vide" -czf "$TMP/fichiers.tar.gz" .
  NB_FICHIERS=0
fi

ETAPE="manifeste"
(cd "$TMP" && sha256sum base.dump fichiers.tar.gz > MANIFESTE.sha256)
{
  echo "date_utc=$TS"
  echo "base=$PGDATABASE"
  echo "postgres=$(pg_dump --version)"
  echo "taille_base=$(wc -c < "$TMP/base.dump" | tr -d ' ')"
  echo "taille_fichiers=$(wc -c < "$TMP/fichiers.tar.gz" | tr -d ' ')"
  echo "nombre_fichiers=$NB_FICHIERS"
  echo "dossiers=$(echo $DOSSIERS)"
} > "$TMP/INFOS.txt"

ETAPE="chiffrement"
ARCHIVE="$DEST/omnicare_$TS.tar.enc"
tar -C "$TMP" -cf - base.dump fichiers.tar.gz MANIFESTE.sha256 INFOS.txt \
  | openssl enc -aes-256-cbc -pbkdf2 -iter "$ITERATIONS" -salt -pass env:BACKUP_ENCRYPTION_KEY -out "$ARCHIVE.partiel"

ETAPE="relecture de l'archive"
mkdir "$TMP/relu"
openssl enc -d -aes-256-cbc -pbkdf2 -iter "$ITERATIONS" -pass env:BACKUP_ENCRYPTION_KEY -in "$ARCHIVE.partiel" | tar -C "$TMP/relu" -xf -
(cd "$TMP/relu" && sha256sum -c MANIFESTE.sha256 > /dev/null)
pg_restore --list "$TMP/relu/base.dump" > /dev/null
tar -tzf "$TMP/relu/fichiers.tar.gz" > /dev/null

ETAPE="rangement"
mv "$ARCHIVE.partiel" "$ARCHIVE"
(cd "$DEST" && sha256sum "omnicare_$TS.tar.enc" > "omnicare_$TS.tar.enc.sha256")
TAILLE="$(du -h "$ARCHIVE" | cut -f1)"

ETAPE="retention"
if [ "$RETENTION" -gt 0 ]; then
  # Les plus recentes d'abord ; on saute les GARDER_AU_MOINS premieres.
  ls -1t "$DEST"/omnicare_*.tar.enc 2>/dev/null | tail -n +"$((GARDER_AU_MOINS + 1))" | while read -r vieille; do
    if [ -n "$(find "$vieille" -mtime +"$RETENTION")" ]; then
      echo "[sauvegarde] suppression de $(basename "$vieille") (plus de $RETENTION jours)"
      rm -f "$vieille" "$vieille.sha256"
    fi
  done
fi

ecrire_etat OK "$TAILLE $NB_FICHIERS-fichiers"
echo "[sauvegarde] $TS : terminee et relue - $(basename "$ARCHIVE") ($TAILLE, $NB_FICHIERS fichiers)"

# S6a : la copie hors du serveur. Son echec ne defait pas la sauvegarde
# locale, deja rangee : il est note a part (DERNIERE_COPIE_DISTANTE) et rend
# le service « unhealthy ».
/usr/local/bin/copier-distant.sh "$ARCHIVE" || echo "[sauvegarde] la copie hors du serveur a echoue, voir ci-dessus" >&2
