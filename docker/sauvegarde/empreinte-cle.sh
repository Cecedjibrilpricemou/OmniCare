#!/bin/sh
# Securite S6c (2026-12-13) : l'empreinte de BACKUP_ENCRYPTION_KEY telle que
# le service de sauvegarde l'utilise, pour la comparer a ses copies hors du
# serveur sans jamais l'afficher.
#
# A lancer dans le terminal du conteneur de sauvegarde (Dokploy) :
#
#     empreinte-cle.sh
#
# L'empreinte : les 12 premiers caracteres du SHA-256 de la valeur exacte, en
# minuscules. La meme formule que scripts/empreinte-cle.ps1 (sur le PC) et
# apps/api/src/commandes/empreintes-cles.ts. Mode d'emploi :
# docs/FICHE-DES-CLES.md.
set -eu

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "BACKUP_ENCRYPTION_KEY       absente"
  exit 1
fi

EMPREINTE=$(printf '%s' "$BACKUP_ENCRYPTION_KEY" | sha256sum | cut -c1-12)
printf 'BACKUP_ENCRYPTION_KEY    %3s caracteres   empreinte %s\n' "${#BACKUP_ENCRYPTION_KEY}" "$EMPREINTE"
