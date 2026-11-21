#!/bin/sh
# Le service de sauvegarde : une sauvegarde au demarrage, puis chaque nuit.
#
# La premiere au demarrage n'est pas un luxe : elle prouve, des le
# deploiement, que la cle, la base et les volumes sont bien la. Une
# sauvegarde qu'on decouvre cassee le jour ou l'on en a besoin ne sert a rien.
#
# Sans cle valable, le conteneur s'arrete en le disant : Dokploy le montre en
# erreur, au lieu d'un service qui tourne sans rien sauvegarder.
set -eu

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ] || [ "${#BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
  echo "[sauvegarde] BACKUP_ENCRYPTION_KEY absente ou trop courte (32 caracteres au moins) : aucune sauvegarde possible." >&2
  echo "[sauvegarde] Ajoutez-la dans les variables d'environnement du deploiement, puis redeployez." >&2
  exit 1
fi

CRON="${SAUVEGARDE_CRON:-0 2 * * *}"

# Les variables du conteneur ne passent pas a crond : on les ecrit pour le
# passage de nuit, lisibles par root seul.
umask 077
env | grep -E '^(PG[A-Z]+|BACKUP_ENCRYPTION_KEY|SAUVEGARDE_[A-Z_]+)=' | sed "s/'/'\\\\''/g; s/=\(.*\)/='\1'/; s/^/export /" > /etc/sauvegarde.env
echo "$CRON . /etc/sauvegarde.env && /usr/local/bin/sauvegarder.sh > /proc/1/fd/1 2>/proc/1/fd/2" > /etc/crontabs/root

if [ "${SAUVEGARDE_AU_DEMARRAGE:-oui}" = oui ]; then
  /usr/local/bin/sauvegarder.sh || echo "[sauvegarde] la sauvegarde de demarrage a echoue, voir ci-dessus" >&2
fi

echo "[sauvegarde] prochaines sauvegardes : « $CRON » (heure UTC, celle de Conakry)"
exec crond -f -l 8
