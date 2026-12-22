# syntax=docker/dockerfile:1

ARG NODE_VERSION=26-alpine

# Workspace layout and manifests, shared by both install stages.
FROM node:${NODE_VERSION} AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/admin/package.json apps/admin/
COPY apps/central/package.json apps/central/
COPY packages/contract/package.json packages/contract/
COPY packages/auth/package.json packages/auth/

FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY apps apps
COPY packages packages
RUN npm run build

# Runtime dependencies of the server only.
FROM manifests AS dependencies
RUN npm ci --omit=dev --workspace=apps/server

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV CENTRAL_PAGES_DIR=public/central
ENV ADMIN_APP_DIR=public/admin
# Not needed at runtime.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY --from=dependencies /app ./
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/packages/contract/dist packages/contract/dist
COPY apps/server/migrations apps/server/migrations
COPY --from=build /app/apps/admin/dist public/admin
COPY --from=build /app/apps/central/dist public/central
USER node
EXPOSE 3000
CMD ["node", "--max-old-space-size=96", "apps/server/dist/index.js"]
