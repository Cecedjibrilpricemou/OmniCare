#!/usr/bin/env bash
# Le schema Prisma et les migrations disent-ils la meme chose ?
#
# A lancer depuis apps/api, sur une base ou toutes les migrations viennent
# d'etre jouees (DATABASE_URL). Prisma calcule ce qu'il faudrait changer a la
# base pour qu'elle corresponde a schema.prisma : il ne doit rien rester, sauf
# la suppression des index ecrits a la main en SQL, que Prisma ne sait pas
# declarer (PASSATION.md, section 5) :
#   - medicaments_recherche_trgm        (recherche de medicaments) ;
#   - commandes_origine_par_ordonnance  (une seule commande d'origine).
#
# Tout autre ecart veut dire qu'un changement du schema n'a pas sa migration,
# ou l'inverse : il casserait la production au deploiement.
set -euo pipefail

ecart=$(npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script \
  | grep -v '^--' \
  | grep -v '^[[:space:]]*$' \
  | grep -v '^DROP INDEX "medicaments_recherche_trgm";$' \
  | grep -v '^DROP INDEX "commandes_origine_par_ordonnance";$' \
  || true)

if [ -n "$ecart" ]; then
  echo "Le schema et les migrations ne disent pas la meme chose. Ecart :" >&2
  echo "$ecart" >&2
  echo "Ecrivez la migration qui manque (PASSATION.md, section 5)." >&2
  exit 1
fi
echo "Schema et migrations accordes."
