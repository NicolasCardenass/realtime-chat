# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f apps/server/Dockerfile .

FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo

# ---- Build: install workspace deps, compile protocol + server, then prune ----
FROM base AS build
# Manifests first so the install layer is cached until dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/protocol/package.json packages/protocol/
COPY apps/server/package.json apps/server/
RUN pnpm install --frozen-lockfile --filter "@chat/server..."

COPY tsconfig.base.json ./
COPY packages/protocol packages/protocol
COPY apps/server apps/server
RUN pnpm --filter @chat/protocol build \
 && pnpm --filter @chat/server build \
 && pnpm --filter @chat/server deploy --prod --legacy /out

# ---- Runtime: production dependencies, compiled code and migrations only ----
FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/drizzle ./drizzle
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
CMD ["node", "dist/main.js"]
