FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && apt-get clean
WORKDIR /srv

FROM base AS build-api
WORKDIR /srv/apps/api
COPY apps/api/package*.json ./
RUN npm ci --no-fund --no-audit
COPY apps/api/ ./
RUN DATABASE_URL=postgresql://build:build@localhost/build npx prisma generate && npm run build && test -e dist/src/main.js

FROM base AS api
WORKDIR /srv/apps/api
COPY --from=build-api /srv/apps/api/node_modules ./node_modules
COPY --from=build-api /srv/apps/api/dist ./dist
COPY apps/api/prisma ./prisma
COPY apps/api/prisma.config.ts apps/api/package.json ./
RUN mkdir uploads && chown node:node uploads
ENV NODE_ENV=production PORT=3001
USER node
EXPOSE 3001
CMD ["node","dist/src/main.js"]

FROM base AS shared
COPY package*.json ./
COPY packages/shared/ packages/shared/
RUN npm ci --no-fund --no-audit && npm run build --workspace=@sf/shared

FROM shared AS build-ui
ARG APP
WORKDIR /srv/apps/${APP}
COPY apps/${APP}/package*.json ./
RUN npm ci --no-fund --no-audit
COPY apps/${APP}/ ./
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG IMAGE_HOSTS
ARG NEXT_PUBLIC_MEDIA_URL
RUN test -n "$NEXT_PUBLIC_API_URL" && npm run build

FROM base AS ui
# next start evaluates the image allowlist again at runtime.
ARG NEXT_PUBLIC_MEDIA_URL
ARG IMAGE_HOSTS
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_MEDIA_URL=$NEXT_PUBLIC_MEDIA_URL IMAGE_HOSTS=$IMAGE_HOSTS NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ARG APP
WORKDIR /srv/apps/${APP}
COPY --from=build-ui /srv/packages/shared /srv/packages/shared
COPY --from=build-ui /srv/node_modules /srv/node_modules
COPY --from=build-ui /srv/apps/${APP}/node_modules ./node_modules
COPY --from=build-ui --chown=node:node /srv/apps/${APP}/.next ./.next
COPY --from=build-ui /srv/apps/${APP}/public ./public
COPY apps/${APP}/package.json apps/${APP}/next.config.ts ./
ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next","start","-H","0.0.0.0","-p","3000"]
