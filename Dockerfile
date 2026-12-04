# syntax=docker/dockerfile:1.7
# Multi-arch (linux/amd64, linux/arm64) production Dockerfile for PM 文档托管中心

FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Build tools fallback for better-sqlite3 on any architecture
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/cli/package.json packages/cli/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN npm ci

COPY packages/ packages/
COPY apps/ apps/

RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

LABEL org.opencontainers.image.title="PM-doc-hub" \
      org.opencontainers.image.description="面向产品经理与产品团队的开源原型、PRD 与迭代记录一体化托管平台" \
      org.opencontainers.image.source="https://github.com/fengqiaoba/PM-doc-hub" \
      org.opencontainers.image.url="https://github.com/fengqiaoba/PM-doc-hub" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

# Chromium + Noto CJK fonts for accurate 1280x800 WebP Chinese prototype previews
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    fonts-noto-cjk \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3080 \
    DATA_DIR=/data \
    CHROME_PATH=/usr/bin/chromium

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/cli/package.json ./packages/cli/
COPY --from=builder /app/packages/cli/dist ./packages/cli/dist
COPY --from=builder /app/apps/server/package.json ./apps/server/
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist
COPY scripts/backup-sqlite.mjs ./scripts/backup-sqlite.mjs

RUN mkdir -p /data && chown -R node:node /app /data
USER node

EXPOSE 3080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}${BASE_PATH:-}/api/health" || exit 1

CMD ["node", "apps/server/dist/index.js"]
