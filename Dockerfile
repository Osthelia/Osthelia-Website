# syntax=docker/dockerfile:1

# Osthelia website (apps/web), npm workspaces monorepo build.
#
# Stages:
#   runtime  -> base image of the final stage, with the pending Debian security fixes
#   deps     -> installs the full workspace tree (incl. devDependencies)
#   builder  -> runs `next build` (output: "standalone", see apps/web/next.config.mjs)
#   migrator -> drizzle-orm + pg only, applies packages/db/drizzle (no drizzle-kit)
#   runner   -> slim runtime image, only the traced standalone server

ARG NODE_VERSION=24-slim

FROM node:${NODE_VERSION} AS base
WORKDIR /repo

# The official Node image can lag behind Debian security updates, which Trivy flags.
FROM node:${NODE_VERSION} AS runtime
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/central/package.json apps/central/package.json
COPY packages/db/package.json packages/db/package.json
# Workspace layout must exist before `npm ci` so symlinks land correctly.
# The builder copies the app folder even when npm hoisted everything.
RUN npm ci && mkdir -p apps/web/node_modules

FROM base AS builder
COPY --from=deps /repo/node_modules ./node_modules
# npm can keep a dependency under the app instead of hoisting it.
COPY --from=deps /repo/apps/web/node_modules ./apps/web/node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Public origin baked into metadata, sitemap and canonical URLs.
ARG NEXT_PUBLIC_SITE_URL=https://osthelia.org
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
# Support links, empty = hidden or "coming soon" (see .env.example).
ARG NEXT_PUBLIC_PAYPAL_URL=
ARG NEXT_PUBLIC_HELLOASSO_URL=
ARG NEXT_PUBLIC_BLUESKY_URL=
ENV NEXT_PUBLIC_PAYPAL_URL=${NEXT_PUBLIC_PAYPAL_URL} NEXT_PUBLIC_HELLOASSO_URL=${NEXT_PUBLIC_HELLOASSO_URL} NEXT_PUBLIC_BLUESKY_URL=${NEXT_PUBLIC_BLUESKY_URL}
# Optional CDN host for /_next/static. Empty = assets served by the app itself.
ARG ASSET_PREFIX=
ENV ASSET_PREFIX=${ASSET_PREFIX}
RUN npm run build --workspace=apps/web

# Migration image (Argo CD PreSync Job): its own dependency tree, resolved from packages/db/migrate/package-lock.json, plus the
# raw drizzle/ SQL folder and migrate.mjs. No drizzle-kit, esbuild or tsx: nothing to scan or patch beyond the base image.
FROM node:${NODE_VERSION} AS migrator-deps
WORKDIR /app
COPY packages/db/migrate/package.json packages/db/migrate/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM runtime AS migrator
ENV NODE_ENV=production
# npm and corepack ship their own dependency copies and are not needed at runtime.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
COPY --from=migrator-deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node packages/db/migrate/package.json packages/db/migrate/migrate.mjs ./
COPY --chown=node:node packages/db/drizzle ./drizzle
USER node
CMD ["node", "migrate.mjs"]

FROM runtime AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# `output: "standalone"` traces only the node_modules this app needs and mirrors the monorepo path
# (outputFileTracingRoot in next.config.mjs). public/ and .next/static are not included and are copied separately.
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/public ./apps/web/public

# npm, yarn and corepack are not needed at runtime and their bundled dependencies are flagged by Trivy.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*

USER nextjs
EXPOSE 3000

CMD ["node", "apps/web/server.js"]
