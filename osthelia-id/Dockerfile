# syntax=docker/dockerfile:1

ARG NODE_VERSION=26-alpine

# Workspace layout and manifests, shared by both install stages.
FROM node:${NODE_VERSION} AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY packages/contract/package.json packages/contract/
COPY packages/auth/package.json packages/auth/

FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY apps apps
COPY packages packages
RUN npm run build

# Runtime dependencies of the server only. npm also installs drizzle-kit, an optional peer of Better Auth that the server
# never loads: it goes, with its esbuild binaries.
FROM manifests AS dependencies
RUN npm ci --omit=dev --workspace=apps/server \
  && rm -rf node_modules/drizzle-kit node_modules/@esbuild-kit node_modules/esbuild node_modules/@esbuild

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
ENV PORT=3000
# The Node image can lag behind Alpine's security updates.
RUN apk upgrade --no-cache
# Not needed at runtime.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY --from=dependencies /app ./
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/packages/contract/dist packages/contract/dist
COPY apps/server/migrations apps/server/migrations
USER node
EXPOSE 3000
CMD ["node", "--max-old-space-size=96", "apps/server/dist/index.js"]
