# syntax=docker/dockerfile:1

# The Osthelia ID server. Build it from the root of the repository: docker build --file apps/osthelia-id/Dockerfile .

ARG NODE_VERSION=26-alpine

# Workspace layout and manifests, shared by both install stages.
FROM node:${NODE_VERSION} AS manifests
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/osthelia-id/package.json apps/osthelia-id/
COPY packages/contract/package.json packages/contract/

FROM manifests AS build
RUN npm ci --workspace=packages/contract --workspace=apps/osthelia-id
COPY tsconfig.base.json ./
COPY packages/contract packages/contract
COPY apps/osthelia-id apps/osthelia-id
RUN npm run build --workspace=packages/contract --workspace=apps/osthelia-id

# Runtime dependencies of the server only. npm also installs drizzle-kit, an optional peer of Better Auth that the server
# never loads: it goes, with its esbuild binaries.
FROM manifests AS dependencies
RUN npm ci --omit=dev --workspace=apps/osthelia-id \
  && rm -rf node_modules/drizzle-kit node_modules/@esbuild-kit node_modules/esbuild node_modules/@esbuild

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
ENV PORT=3000
# The Node image can lag behind Alpine's security updates.
RUN apk upgrade --no-cache
# Reads the text of uploaded pictures, for moderation.
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-eng tesseract-ocr-data-fra tesseract-ocr-data-spa \
  tesseract-ocr-data-por tesseract-ocr-data-deu
# Not needed at runtime.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /repo
COPY --from=dependencies /repo ./
COPY --from=build /repo/packages/contract/dist packages/contract/dist
COPY --from=build /repo/apps/osthelia-id/dist apps/osthelia-id/dist
COPY apps/osthelia-id/migrations apps/osthelia-id/migrations
USER node
EXPOSE 3000
CMD ["node", "--max-old-space-size=96", "apps/osthelia-id/dist/index.js"]
