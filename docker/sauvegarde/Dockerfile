# Le service de sauvegarde d'OmniCare (voir docs/SAUVEGARDES.md).
#
# La meme version majeure de PostgreSQL que la base : pg_dump refuse un
# serveur plus recent que lui. openssl chiffre les archives ; l'image de
# PostgreSQL ne l'a pas.
FROM postgres:16-alpine

RUN apk add --no-cache openssl

COPY sauvegarder.sh restaurer.sh demarrer.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/sauvegarder.sh /usr/local/bin/restaurer.sh /usr/local/bin/demarrer.sh

# Statut de la derniere sauvegarde : reussie, et de moins de 26 heures.
HEALTHCHECK --interval=30m --timeout=10s --start-period=15m --retries=1 \
  CMD grep -q '^OK ' /sauvegardes/DERNIERE_SAUVEGARDE && [ -n "$(find /sauvegardes/DERNIERE_SAUVEGARDE -mmin -1560)" ]

ENTRYPOINT ["/usr/local/bin/demarrer.sh"]
