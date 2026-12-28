# Build context is the monorepo root (see docker/docker-compose.yml).
#
# V2 (docs/V2-TROIS-ESPACES.md) : la meme image sert chaque application.
#   APPLI  : le projet Angular a servir - baobaoheath-web (la V1, par
#            defaut), omnicare-front, omnicare-pro ou omnicare-admin ;
#   ESPACE : l'en-tete X-Espace que nginx pose sur chaque demande a l'API -
#            vide pour la V1, sinon front, pro ou admin.
# Une valeur inconnue fait echouer la construction : un espace mal ecrit
# donnerait un site sans controle d'espace, sans que rien ne le signale.
#
# Les applications se compilent UNE APRES L'AUTRE, dans une seule etape
# commune (2026-11-29). Avant, chaque service (web, web-pro, web-admin)
# compilait la sienne dans sa propre etape, et docker compose lancait les
# trois en meme temps : sur le serveur, la memoire n'y suffisait plus. Le
# deploiement restait bloque sur « Building... », la base ne repondait plus
# a l'API, et aucune fusion depuis le 28/11 n'etait arrivee en ligne.
#
# L'etape `build` ne depend d'aucun argument : elle est identique pour les
# trois services, et BuildKit ne l'execute qu'une fois pour tous. Chaque
# service n'en copie que son application. Une compilation a la fois : la
# memoire d'une seule, et le temps des quatre.

FROM node:24-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
RUN npm ci

FROM deps AS build
COPY tsconfig.base.json ./
COPY apps/web apps/web
COPY packages/shared-types packages/shared-types
WORKDIR /repo/apps/web
# Referencement (2026-12-28) : le nom et l'adresse du site public, ecrits dans
# index.html AVANT la compilation (le service worker garde l'empreinte de
# chaque fichier : un index.html modifie apres serait refuse). Les trois
# services passent les memes valeurs (docker-compose.prod.yml) : cette etape
# reste commune et ne se compile qu'une fois.
#   SITE_NOM : le nom affiche aux moteurs avant le chargement de l'application
#              (ensuite, c'est celui de Parametres > Identite) ;
#   SITE_URL : l'adresse du front-office (FRONTEND_URL), sans barre finale.
ARG SITE_NOM=OmniCare
ARG SITE_URL=http://localhost:8080
RUN url="${SITE_URL%/}" \
    && case "$SITE_NOM" in ''|*[\|\\\<\>\"\&]*) echo "SITE_NOM invalide : $SITE_NOM" >&2; exit 1 ;; esac \
    && echo "$url" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$' || { echo "SITE_URL invalide : $SITE_URL" >&2; exit 1; } \
    && sed -i "s|__SITE_NOM__|$SITE_NOM|g; s|__SITE_URL__|$url|g" src/index.html \
    && ! grep -q '__SITE_' src/index.html
RUN for appli in baobaoheath-web omnicare-front omnicare-pro omnicare-admin; do \
      echo "=== Compilation de $appli ===" \
      && npx ng build "$appli" --configuration=production \
      || exit 1; \
    done \
    && for appli in baobaoheath-web omnicare-front; do \
      SITE_NOM="$SITE_NOM" SITE_URL="${SITE_URL%/}" npx tsx scripts/pages-referencement.ts "dist/$appli/browser" || exit 1; \
    done

FROM nginx:1.27-alpine AS runtime
ARG APPLI=baobaoheath-web
ARG ESPACE=
RUN case "$APPLI" in baobaoheath-web|omnicare-front|omnicare-pro|omnicare-admin) ;; *) echo "APPLI inconnue : $APPLI" >&2; exit 1 ;; esac
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
# Hors de conf.d/ : nginx y lirait chaque fichier comme un site entier.
COPY apps/web/nginx-securite.conf /etc/nginx/securite.conf
RUN case "$ESPACE" in ''|front|pro|admin) ;; *) echo "ESPACE inconnu : $ESPACE" >&2; exit 1 ;; esac \
    && sed -i "s/__ESPACE__/$ESPACE/" /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist/${APPLI}/browser /usr/share/nginx/html
# Referencement : le front-office (et la V1) propose ses pages et son plan du
# site ; l'espace professionnel et le back-office, rien.
ARG SITE_URL=http://localhost:8080
COPY apps/web/referencement/robots-public.txt apps/web/referencement/robots-prive.txt /tmp/robots/
RUN case "$ESPACE" in \
      pro|admin) cp /tmp/robots/robots-prive.txt /usr/share/nginx/html/robots.txt ;; \
      *) sed "s|__SITE_URL__|${SITE_URL%/}|g" /tmp/robots/robots-public.txt > /usr/share/nginx/html/robots.txt ;; \
    esac \
    && rm -rf /tmp/robots

RUN chown -R nginx:nginx /usr/share/nginx/html \
    && chown -R nginx:nginx /var/cache/nginx \
    && chown -R nginx:nginx /var/log/nginx \
    && touch /var/run/nginx.pid \
    && chown nginx:nginx /var/run/nginx.pid
USER nginx

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
