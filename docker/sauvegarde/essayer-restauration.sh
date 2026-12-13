#!/bin/sh
# S6b : l'essai de restauration, chaque mois (voir docs/SAUVEGARDES.md,
# « Essai de restauration »).
#
#   essayer-restauration.sh [locale | distante]
#
# **Pourquoi.** Une sauvegarde qu'on n'a jamais remise en place n'est qu'un
# espoir. Chaque mois, ce script prend la derniere archive, la dechiffre, la
# remet en place dans une base **jetable** et verifie ce qu'il y trouve.
#
# **La vraie base n'est jamais touchee.** La base d'essai est un PostgreSQL
# demarre ici meme, dans un dossier temporaire, sans aucune ecoute reseau
# (une prise locale seulement), puis arrete et efface a la fin, reussite ou
# echec. Les variables PG* du conteneur, qui designent la vraie base, sont
# effacees des le debut, et le script verifie qu'il parle bien a la base
# d'essai avant d'y ecrire quoi que ce soit.
#
# **Quelle archive.** Sans argument (ou SAUVEGARDE_ESSAI_SOURCE=auto) : la
# derniere copie partie chez le stockage distant (S6a), celle qui servira si
# le serveur disparait ; sans copie distante reglee, la derniere archive du
# serveur. « locale » ou « distante » force le choix.
#
# **Une cle a part, en lecture seule.** La cle qui depose les copies chaque
# nuit est « Write Only » et le reste. Lire la copie distante demande une
# deuxieme cle Backblaze « Read Only » (SAUVEGARDE_ESSAI_CLE_ID et
# SAUVEGARDE_ESSAI_CLE_SECRETE) : elle ne peut ni effacer ni remplacer. On
# n'utilise pas « Read and Write », qui donne aussi le droit d'effacer.
# Sans cette cle, en mode auto, l'essai prend l'archive du serveur et le dit
# dans le compte rendu.
#
# **Le compte rendu** (essais/essai_<date>.txt) ne contient que des chiffres :
# nombre de lignes de quelques tables, nombre de fichiers, durees. Aucun nom,
# aucune donnee de personne. L'etat va dans DERNIER_ESSAI_RESTAURATION :
#   OK <date> <archive> <source> | ECHEC <date> <etape>
# Le healthcheck de l'image le lit : un essai echoue rend le service
# « unhealthy » dans Dokploy.
set -eu

# Les reglages de la vraie base ne servent a rien ici : on les efface pour
# qu'aucune commande ne puisse l'atteindre par erreur.
unset PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGSERVICEFILE PGPASSFILE PGOPTIONS 2>/dev/null || true

DEST="${SAUVEGARDE_DEST:-/sauvegardes}"
SOURCE="${1:-${SAUVEGARDE_ESSAI_SOURCE:-auto}}"
# Deux ans de comptes rendus.
GARDER_COMPTES_RENDUS=24
ITERATIONS=200000

TS="$(date -u +%Y%m%dT%H%M%SZ)"
ETAPE="demarrage"
TMP="$(mktemp -d /tmp/essai.XXXXXX)"
PGESSAI="$(mktemp -d /tmp/essai-pg.XXXXXX)"
umask 077
mkdir -p "$DEST/essais"
RAPPORT="$DEST/essais/essai_$TS.txt"
: > "$RAPPORT"

note() {
  echo "$1" >> "$RAPPORT"
  echo "[essai de restauration] $1"
}

# S7a : l'etat est aussi publie dans un dossier partage avec l'API, en
# lecture seule pour elle, qui envoie les alertes par e-mail. Les fichiers
# d'etat seulement, jamais une archive.
publier_etat() {
  [ -n "${SAUVEGARDE_ETAT:-}" ] && [ -d "$SAUVEGARDE_ETAT" ] || return 0
  cp "$1" "$SAUVEGARDE_ETAT/$2.tmp" && chmod 0644 "$SAUVEGARDE_ETAT/$2.tmp" && mv "$SAUVEGARDE_ETAT/$2.tmp" "$SAUVEGARDE_ETAT/$2"
}

ecrire_etat() {
  printf '%s %s %s\n' "$1" "$TS" "$2" > "$DEST/DERNIER_ESSAI_RESTAURATION.tmp" \
    && mv "$DEST/DERNIER_ESSAI_RESTAURATION.tmp" "$DEST/DERNIER_ESSAI_RESTAURATION"
}

arreter_base() {
  if [ -f "$PGESSAI/donnees/postmaster.pid" ]; then
    su-exec postgres pg_ctl -D "$PGESSAI/donnees" -m immediate stop > /dev/null 2>&1 || true
  fi
}

fin() {
  code=$?
  arreter_base
  rm -rf "$TMP" "$PGESSAI"
  if [ "$code" -ne 0 ]; then
    note "RESULTAT : ECHEC a l'etape : $ETAPE"
    ecrire_etat ECHEC "$ETAPE" || true
  fi
  # Le compte rendu d'abord, l'etat ensuite : l'API ne lit jamais un etat
  # neuf avec le compte rendu d'avant.
  publier_etat "$RAPPORT" DERNIER_ESSAI_COMPTE_RENDU.txt || true
  [ -f "$DEST/DERNIER_ESSAI_RESTAURATION" ] && { publier_etat "$DEST/DERNIER_ESSAI_RESTAURATION" DERNIER_ESSAI_RESTAURATION || true; }
  # Les plus recents d'abord ; on garde les GARDER_COMPTES_RENDUS premiers.
  ls -1t "$DEST"/essais/essai_*.txt 2>/dev/null | tail -n +"$((GARDER_COMPTES_RENDUS + 1))" | while read -r vieux; do rm -f "$vieux"; done
  exit "$code"
}
trap fin EXIT

note "Essai de restauration du $TS (heure UTC, celle de Conakry)"
DEBUT_ESSAI="$(date +%s)"

# ── 1. L'archive a essayer ─────────────────────────────────────────────
ETAPE="choix de l'archive"
DISTANT_REGLE=non
if [ -n "${SAUVEGARDE_DISTANT_ENDPOINT:-}" ] && [ -n "${SAUVEGARDE_DISTANT_BUCKET:-}" ] \
  && [ -n "${SAUVEGARDE_ESSAI_CLE_ID:-}" ] && [ -n "${SAUVEGARDE_ESSAI_CLE_SECRETE:-}" ]; then
  DISTANT_REGLE=oui
fi
case "$SOURCE" in
  auto)
    if [ "$DISTANT_REGLE" = oui ]; then SOURCE=distante; else
      SOURCE=locale
      if [ -n "${SAUVEGARDE_DISTANT_ENDPOINT:-}" ]; then
        note "Copie distante non essayee : pas de cle de lecture (SAUVEGARDE_ESSAI_CLE_ID, SAUVEGARDE_ESSAI_CLE_SECRETE)"
      fi
    fi ;;
  locale|distante) ;;
  *) ETAPE="source inconnue : $SOURCE (auto, locale ou distante)"; exit 2 ;;
esac

if [ "$SOURCE" = distante ]; then
  ETAPE="copie distante non reglee (SAUVEGARDE_DISTANT_ENDPOINT, SAUVEGARDE_DISTANT_BUCKET, SAUVEGARDE_ESSAI_CLE_ID, SAUVEGARDE_ESSAI_CLE_SECRETE)"
  if [ "$DISTANT_REGLE" != oui ]; then exit 1; fi
  ETAPE="aucune copie distante reussie a essayer (DERNIERE_COPIE_DISTANTE)"
  if ! grep -q '^OK ' "$DEST/DERNIERE_COPIE_DISTANTE" 2>/dev/null; then exit 1; fi
  NOM="$(cut -d' ' -f3 "$DEST/DERNIERE_COPIE_DISTANTE")"
  case "$NOM" in
    omnicare_*.tar.enc) ;;
    *) exit 1 ;;
  esac

  ENDPOINT="${SAUVEGARDE_DISTANT_ENDPOINT%/}"
  ETAPE="adresse du stockage non chiffree"
  case "$ENDPOINT" in https://*) ;; *) exit 1 ;; esac
  ETAPE="region introuvable (SAUVEGARDE_DISTANT_REGION)"
  REGION="${SAUVEGARDE_DISTANT_REGION:-}"
  if [ -z "$REGION" ]; then
    REGION="$(printf '%s' "$ENDPOINT" | sed -n 's#^https://s3\.\([a-z0-9-]*\)\..*#\1#p')"
  fi
  if [ -z "$REGION" ]; then exit 1; fi

  # La cle secrete passe par un fichier lisible par root seul, jamais par la
  # ligne de commande (visible dans la liste des processus).
  CONFIG="$TMP/curl.conf"
  printf 'user = "%s:%s"\n' "$SAUVEGARDE_ESSAI_CLE_ID" "$SAUVEGARDE_ESSAI_CLE_SECRETE" > "$CONFIG"
  telecharger() {
    curl -K "$CONFIG" --aws-sigv4 "aws:amz:$REGION:s3" \
      --silent --show-error --fail \
      --connect-timeout 30 --max-time 7200 \
      --retry 3 --retry-delay 20 \
      --output "$2" \
      "$ENDPOINT/$SAUVEGARDE_DISTANT_BUCKET/$1"
  }

  ETAPE="telechargement de la copie distante (cle de lecture refusee, ou copie introuvable)"
  DEBUT="$(date +%s)"
  telecharger "omnicare/$NOM" "$TMP/$NOM"
  telecharger "omnicare/$NOM.sha256" "$TMP/$NOM.sha256"
  ARCHIVE="$TMP/$NOM"
  note "Source : copie distante ($SAUVEGARDE_DISTANT_BUCKET), telechargee en $(( $(date +%s) - DEBUT )) s"
else
  ETAPE="aucune archive sur le serveur"
  ARCHIVE="$(ls -1t "$DEST"/omnicare_*.tar.enc 2>/dev/null | head -1 || true)"
  if [ -z "$ARCHIVE" ]; then exit 1; fi
  NOM="$(basename "$ARCHIVE")"
  note "Source : archive du serveur"
fi
note "Archive : $NOM ($(du -h "$ARCHIVE" | cut -f1))"

# ── 2. Dechiffrer et verifier ──────────────────────────────────────────
ETAPE="empreinte de l'archive"
if [ -f "$ARCHIVE.sha256" ]; then
  (cd "$(dirname "$ARCHIVE")" && sha256sum -c "$NOM.sha256" > /dev/null)
  note "Empreinte de l'archive : conforme"
else
  note "Empreinte de l'archive : absente (non verifiee)"
fi

ETAPE="dechiffrement (mauvaise cle, ou archive abimee)"
: "${BACKUP_ENCRYPTION_KEY:?}"
mkdir "$TMP/x"
openssl enc -d -aes-256-cbc -pbkdf2 -iter "$ITERATIONS" -pass env:BACKUP_ENCRYPTION_KEY -in "$ARCHIVE" | tar -C "$TMP/x" -xf -
rm -f "$TMP/$NOM"

ETAPE="manifeste (contenu abime ou modifie)"
(cd "$TMP/x" && sha256sum -c MANIFESTE.sha256 > /dev/null)
info() { sed -n "s/^$1=//p" "$TMP/x/INFOS.txt"; }
note "Dechiffrement et manifeste : conformes"
note "Sauvegarde faite le : $(info date_utc)"

# ── 3. La base d'essai, jetable ────────────────────────────────────────
ETAPE="demarrage de la base d'essai"
chown postgres:postgres "$PGESSAI" && chmod 0755 "$PGESSAI"
# Son journal reste dans le dossier jetable : il ne dit rien d'utile ici.
su-exec postgres initdb -D "$PGESSAI/donnees" --username=essai --auth=trust --encoding=UTF8 --no-locale > "$PGESSAI/initdb.log" 2>&1
mkdir "$PGESSAI/prise" && chown postgres:postgres "$PGESSAI/prise" && chmod 0755 "$PGESSAI/prise"
# Aucune ecoute reseau : listen_addresses vide, une prise locale seulement.
# Pas d'ecriture de securite (fsync) : cette base est jetee a la fin.
su-exec postgres pg_ctl -D "$PGESSAI/donnees" -w -t 120 -l "$PGESSAI/journal.log" \
  -o "-c listen_addresses='' -k $PGESSAI/prise -p 54329 -c fsync=off -c full_page_writes=off -c max_parallel_workers_per_gather=0 -c max_parallel_maintenance_workers=0" \
  start > /dev/null
export PGHOST="$PGESSAI/prise" PGPORT=54329 PGUSER=essai PGDATABASE=postgres

ETAPE="controle : la base d'essai n'est pas la bonne"
REPERTOIRE="$(psql -XtAc "select current_setting('data_directory')")"
if [ "$REPERTOIRE" != "$PGESSAI/donnees" ]; then exit 1; fi
createdb essai
export PGDATABASE=essai

ETAPE="remise en place de la base"
DEBUT="$(date +%s)"
pg_restore --no-owner --no-privileges --single-transaction --exit-on-error --dbname=essai "$TMP/x/base.dump"
note "Base remise en place en $(( $(date +%s) - DEBUT )) s"

# ── 4. Ce qu'on trouve dans la base ────────────────────────────────────
ETAPE="controle : tables"
NB_TABLES="$(psql -XtAc "select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")"
if [ "$NB_TABLES" -lt 10 ]; then ETAPE="controle : $NB_TABLES tables seulement"; exit 1; fi
note "Tables : $NB_TABLES"

ETAPE="controle : migrations"
NB_MIGRATIONS="$(psql -XtAc "select count(*) from _prisma_migrations where finished_at is not null and rolled_back_at is null")"
NB_RATEES="$(psql -XtAc "select count(*) from _prisma_migrations where finished_at is null and rolled_back_at is null")"
DERNIERE="$(psql -XtAc "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by finished_at desc, migration_name desc limit 1")"
if [ "$NB_MIGRATIONS" -lt 1 ]; then exit 1; fi
if [ "$NB_RATEES" -gt 0 ]; then ETAPE="controle : $NB_RATEES migration(s) inachevee(s) dans la sauvegarde"; exit 1; fi
note "Migrations appliquees : $NB_MIGRATIONS ; la derniere : $DERNIERE"

# Des comptes, jamais un contenu. Il y a toujours au moins un compte : le
# super administrateur.
note "Lignes par table :"
for t in utilisateurs structures patients consultations rendez_vous ventes_comptoir journal_audit; do
  ETAPE="controle : table $t absente"
  n="$(psql -XtAc "select count(*) from public.\"$t\"")"
  note "  $t : $n"
  if [ "$t" = utilisateurs ] && [ "$n" -lt 1 ]; then ETAPE="controle : aucun compte dans la base restauree"; exit 1; fi
done

# ── 5. Les fichiers deposes ────────────────────────────────────────────
ETAPE="remise en place des fichiers"
mkdir "$TMP/fichiers"
tar -C "$TMP/fichiers" -xzf "$TMP/x/fichiers.tar.gz"
NB_FICHIERS="$(find "$TMP/fichiers" -type f | wc -l | tr -d ' ')"
ATTENDUS="$(info nombre_fichiers)"
ETAPE="controle : $NB_FICHIERS fichiers retrouves, $ATTENDUS attendus"
if [ "$NB_FICHIERS" != "$ATTENDUS" ]; then exit 1; fi
note "Fichiers : $NB_FICHIERS retrouves sur $ATTENDUS"

ecrire_etat OK "$NOM $SOURCE"
note "Duree totale : $(( $(date +%s) - DEBUT_ESSAI )) s"
note "RESULTAT : OK"
