# syntax=docker/dockerfile:1
# Three images from one file: target api, and target ui with APP=site or APP=web.
# The final images hold only what runs. Build and test packages stay in the build stages.
# release.sh clones with umask 077 and COPY keeps those modes, so everything copied into a final
# image belongs to the user that runs it, and the build stops if that user cannot read a file.
FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && apt-get clean
# The server's link to the npm registry drops now and then, and one dropped download failed a whole release
# (2026-12-23). `again` runs a command up to four times; npm's cache mount keeps what already arrived.
ENV npm_config_fetch_retries=5 npm_config_maxsockets=8
RUN printf '%s\n' '#!/bin/sh' 'for n in 1 2 3; do "$@" && exit 0; echo "again: try $n failed"; sleep $((n * 5)); done' 'exec "$@"' > /usr/local/bin/again \
  && chmod 755 /usr/local/bin/again
# npm says nothing when it leaves out a compiled piece it could not download; this does (2026-12-28).
COPY --chmod=644 deploy/contabo/check-install.mjs /usr/local/lib/check-install.mjs
WORKDIR /srv

FROM base AS build-api
WORKDIR /srv/apps/api
COPY apps/api/package*.json ./
RUN --mount=type=cache,id=sf-npm,target=/root/.npm again npm ci --prefer-offline --no-fund --no-audit
COPY apps/api/ ./
RUN DATABASE_URL=postgresql://build:build@localhost/build npx prisma generate && npm run build && test -e dist/src/main.js

FROM base AS packages-api
WORKDIR /srv/apps/api
COPY apps/api/package*.json ./
RUN --mount=type=cache,id=sf-npm,target=/root/.npm again sh -c 'npm ci --omit=dev --prefer-offline --no-fund --no-audit && node /usr/local/lib/check-install.mjs --prod'

# Migrations run from the API image, so it carries the Prisma CLI at the version the lockfile pins.
FROM base AS prisma-cli
COPY apps/api/package-lock.json /tmp/package-lock.json
WORKDIR /opt/prisma
RUN --mount=type=cache,id=sf-npm,target=/root/.npm version="$(node -p "require('/tmp/package-lock.json').packages['node_modules/prisma'].version")" \
  && npm init -y >/dev/null \
  && again npm install --prefer-offline --no-fund --no-audit "prisma@${version}" \
  && ./node_modules/.bin/prisma --version

FROM base AS api
WORKDIR /srv/apps/api
COPY --from=prisma-cli /opt/prisma /opt/prisma
COPY --from=packages-api /srv/apps/api/node_modules ./node_modules
COPY --from=build-api --chown=node:node /srv/apps/api/node_modules/.prisma ./node_modules/.prisma
COPY --from=build-api --chown=node:node /srv/apps/api/dist ./dist
COPY --chown=node:node apps/api/prisma ./prisma
COPY --chown=node:node apps/api/prisma.config.ts apps/api/package.json ./
# prisma.config.ts imports prisma/config: resolve it to the CLI above.
RUN rm -rf node_modules/prisma && ln -s /opt/prisma/node_modules/prisma node_modules/prisma && mkdir uploads && chown node:node uploads
ENV NODE_ENV=production PORT=3001 PATH=/opt/prisma/node_modules/.bin:$PATH
USER node
RUN test -z "$(find /srv /opt/prisma ! -readable -print -quit 2>&1)"
EXPOSE 3001
CMD ["node","dist/src/main.js"]

FROM base AS shared
COPY package*.json ./
COPY packages/shared/ packages/shared/
RUN --mount=type=cache,id=sf-npm,target=/root/.npm again npm ci --prefer-offline --no-fund --no-audit && npm run build --workspace=@sf/shared

FROM shared AS build-ui
ARG APP
WORKDIR /srv/apps/${APP}
COPY apps/${APP}/package*.json ./
RUN --mount=type=cache,id=sf-npm,target=/root/.npm again sh -c 'npm ci --prefer-offline --no-fund --no-audit && node /usr/local/lib/check-install.mjs'
COPY apps/${APP}/ ./
# The media and API hosts are fixed into the image allowlist here.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG IMAGE_HOSTS
ARG NEXT_PUBLIC_MEDIA_URL
ENV BUILD_STANDALONE=1
RUN test -n "$NEXT_PUBLIC_API_URL" && npm run build && test -e .next/standalone/apps/${APP}/server.js

FROM base AS ui
ARG NEXT_PUBLIC_MEDIA_URL
ARG IMAGE_HOSTS
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_MEDIA_URL=$NEXT_PUBLIC_MEDIA_URL IMAGE_HOSTS=$IMAGE_HOSTS NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ARG APP
COPY --from=build-ui --chown=node:node /srv/apps/${APP}/.next/standalone ./
WORKDIR /srv/apps/${APP}
COPY --from=build-ui --chown=node:node /srv/apps/${APP}/.next/static ./.next/static
COPY --from=build-ui --chown=node:node /srv/apps/${APP}/public ./public
RUN mkdir -p .next/cache && chown node:node .next/cache
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
USER node
RUN test -z "$(find /srv ! -readable -print -quit 2>&1)"
EXPOSE 3000
CMD ["node","server.js"]
