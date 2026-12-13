#!/bin/sh
# Le service de sauvegarde : une sauvegarde au demarrage, puis chaque nuit ;
# et un essai de restauration chaque mois (S6b).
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
# Le 1er du mois a 4 h, apres la sauvegarde et la copie de la nuit. « non »
# l'arrete (deconseille : on ne saurait plus si les sauvegardes se remettent
# en place).
ESSAI_CRON="${SAUVEGARDE_ESSAI_CRON:-0 4 1 * *}"

# Les variables du conteneur ne passent pas a crond : on les ecrit pour le
# passage de nuit, lisibles par root seul.
umask 077
env | grep -E '^(PG[A-Z]+|BACKUP_ENCRYPTION_KEY|SAUVEGARDE_[A-Z_]+)=' | sed "s/'/'\\\\''/g; s/=\(.*\)/='\1'/; s/^/export /" > /etc/sauvegarde.env
echo "$CRON . /etc/sauvegarde.env && /usr/local/bin/sauvegarder.sh > /proc/1/fd/1 2>/proc/1/fd/2" > /etc/crontabs/root
if [ "$ESSAI_CRON" != non ]; then
  echo "$ESSAI_CRON . /etc/sauvegarde.env && /usr/local/bin/essayer-restauration.sh > /proc/1/fd/1 2>/proc/1/fd/2" >> /etc/crontabs/root
fi

# S7a : l'etat deja connu, publie pour l'API des le demarrage (les fichiers
# d'etat seulement, lisibles par elle ; jamais une archive).
if [ -n "${SAUVEGARDE_ETAT:-}" ] && [ -d "$SAUVEGARDE_ETAT" ]; then
  for f in DERNIERE_SAUVEGARDE DERNIERE_COPIE_DISTANTE DERNIER_ESSAI_RESTAURATION; do
    if [ -f "/sauvegardes/$f" ]; then
      cp "/sauvegardes/$f" "$SAUVEGARDE_ETAT/$f.tmp" && chmod 0644 "$SAUVEGARDE_ETAT/$f.tmp" && mv "$SAUVEGARDE_ETAT/$f.tmp" "$SAUVEGARDE_ETAT/$f"
    fi
  done
  dernier="$(ls -1t /sauvegardes/essais/essai_*.txt 2>/dev/null | head -1 || true)"
  if [ -n "$dernier" ]; then
    cp "$dernier" "$SAUVEGARDE_ETAT/DERNIER_ESSAI_COMPTE_RENDU.txt.tmp" && chmod 0644 "$SAUVEGARDE_ETAT/DERNIER_ESSAI_COMPTE_RENDU.txt.tmp" \
      && mv "$SAUVEGARDE_ETAT/DERNIER_ESSAI_COMPTE_RENDU.txt.tmp" "$SAUVEGARDE_ETAT/DERNIER_ESSAI_COMPTE_RENDU.txt"
  fi
fi

if [ "${SAUVEGARDE_AU_DEMARRAGE:-oui}" = oui ]; then
  /usr/local/bin/sauvegarder.sh || echo "[sauvegarde] la sauvegarde de demarrage a echoue, voir ci-dessus" >&2
fi

echo "[sauvegarde] prochaines sauvegardes : « $CRON » (heure UTC, celle de Conakry)"
if [ "$ESSAI_CRON" = non ]; then
  echo "[sauvegarde] essai de restauration mensuel : DESACTIVE (SAUVEGARDE_ESSAI_CRON=non)" >&2
else
  echo "[sauvegarde] essai de restauration : « $ESSAI_CRON »"
fi
exec crond -f -l 8
