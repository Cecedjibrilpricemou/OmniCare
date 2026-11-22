# Build context is the monorepo root (see docker/docker-compose.yml).
#
# V2 (docs/V2-TROIS-ESPACES.md) : la meme image sert chaque application.
#   APPLI  : le projet Angular a compiler - baobaoheath-web (la V1, par
#            defaut), omnicare-front, omnicare-pro ou omnicare-admin ;
#   ESPACE : l'en-tete X-Espace que nginx pose sur chaque demande a l'API -
#            vide pour la V1, sinon front, pro ou admin.
# Une valeur inconnue fait echouer la construction : un espace mal ecrit
# donnerait un site sans controle d'espace, sans que rien ne le signale.

FROM node:24-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
RUN npm ci

FROM deps AS build
ARG APPLI=baobaoheath-web
COPY tsconfig.base.json ./
COPY apps/web apps/web
COPY packages/shared-types packages/shared-types
RUN case "$APPLI" in baobaoheath-web|omnicare-front|omnicare-pro|omnicare-admin) ;; *) echo "APPLI inconnue : $APPLI" >&2; exit 1 ;; esac
WORKDIR /repo/apps/web
RUN npx ng build "$APPLI" --configuration=production

FROM nginx:1.27-alpine AS runtime
ARG APPLI=baobaoheath-web
ARG ESPACE=
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
RUN case "$ESPACE" in ''|front|pro|admin) ;; *) echo "ESPACE inconnu : $ESPACE" >&2; exit 1 ;; esac \
    && sed -i "s/__ESPACE__/$ESPACE/" /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist/${APPLI}/browser /usr/share/nginx/html

RUN chown -R nginx:nginx /usr/share/nginx/html \
    && chown -R nginx:nginx /var/cache/nginx \
    && chown -R nginx:nginx /var/log/nginx \
    && touch /var/run/nginx.pid \
    && chown nginx:nginx /var/run/nginx.pid
USER nginx

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
