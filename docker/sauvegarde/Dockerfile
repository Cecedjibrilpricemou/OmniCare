# Le service de sauvegarde d'OmniCare (voir docs/SAUVEGARDES.md).
#
# La meme version majeure de PostgreSQL que la base : pg_dump refuse un
# serveur plus recent que lui. openssl chiffre les archives ; l'image de
# PostgreSQL ne l'a pas. curl envoie la copie hors du serveur (S6a), en
# signant ses requetes pour l'interface S3 du stockage (--aws-sigv4).
# L'essai de restauration mensuel (S6b) demarre une base jetable avec le
# serveur PostgreSQL de cette meme image, et su-exec qu'elle contient deja.
FROM postgres:16-alpine

RUN apk add --no-cache openssl curl

COPY sauvegarder.sh restaurer.sh demarrer.sh copier-distant.sh essayer-restauration.sh empreinte-cle.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/sauvegarder.sh /usr/local/bin/restaurer.sh /usr/local/bin/demarrer.sh /usr/local/bin/copier-distant.sh /usr/local/bin/essayer-restauration.sh /usr/local/bin/empreinte-cle.sh

# Statut : la derniere sauvegarde est reussie et a moins de 26 heures, et la
# derniere copie hors du serveur n'a pas echoue (INACTIVE, sans reglage, ne
# compte pas comme un echec), et le dernier essai de restauration non plus
# (aucun essai encore : rien a reprocher).
HEALTHCHECK --interval=30m --timeout=10s --start-period=15m --retries=1 \
  CMD grep -q '^OK ' /sauvegardes/DERNIERE_SAUVEGARDE && [ -n "$(find /sauvegardes/DERNIERE_SAUVEGARDE -mmin -1560)" ] && ! grep -q '^ECHEC ' /sauvegardes/DERNIERE_COPIE_DISTANTE 2>/dev/null && ! grep -q '^ECHEC ' /sauvegardes/DERNIER_ESSAI_RESTAURATION 2>/dev/null

ENTRYPOINT ["/usr/local/bin/demarrer.sh"]
