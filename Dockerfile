# syntax=docker/dockerfile:1
# One image: Fastify API/BFF that also serves the built web app.

# Pinned by version and digest (D-26); Renovate keeps both current.
FROM node:26.15.0-alpine@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3 AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY packages packages
COPY apps apps
# Version shown in the UI (D-31). CI passes the release version (X.Y.Z) or sha-<commit>.
# Declared after npm ci so a new version does not invalidate the dependency layer.
ARG APP_VERSION=dev
RUN VITE_APP_VERSION="$APP_VERSION" npm run build

# Server runtime dependencies only. The web app's packages are devDependencies (they
# end up in the static bundle), so pruning leaves just what the server needs.
FROM build AS deps
RUN npm prune --omit=dev

FROM node:26.15.0-alpine@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST_PATH=/app/apps/web/dist \
    PLAN_STORAGE_PATH=/data/plans
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/server/migrations apps/server/migrations
COPY --from=build /app/apps/web/dist apps/web/dist
# The server needs node only: drop npm, npx, corepack and yarn (and their bundled
# dependencies) from the runtime image, which shrinks what Trivy has to report.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && mkdir -p /data/plans && chown node:node /data/plans
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
