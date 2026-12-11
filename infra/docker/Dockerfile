# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:26.15.0-bookworm-slim
FROM ${NODE_IMAGE} AS tools
WORKDIR /app
RUN npm install --global pnpm@11.9.0 && npm cache clean --force
# Dependency layers depend on lockfile and workspace manifests, not application source.
# When T03 adds a workspace package, add its package.json COPY here as well.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY agents/package.json agents/
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
COPY apps/worker/package.json apps/worker/
COPY config/package.json config/
COPY packages/ai/package.json packages/ai/
COPY packages/analytics/package.json packages/analytics/
COPY packages/connectors/cms/package.json packages/connectors/cms/
COPY packages/connectors/fake/package.json packages/connectors/fake/
COPY packages/connectors/package.json packages/connectors/
COPY packages/connectors/telegram/package.json packages/connectors/telegram/
COPY packages/connectors/zernio/package.json packages/connectors/zernio/
COPY packages/contracts/package.json packages/contracts/
COPY packages/data/package.json packages/data/
COPY packages/domain/package.json packages/domain/
COPY packages/media/package.json packages/media/
COPY packages/orchestration/package.json packages/orchestration/
COPY packages/policy/package.json packages/policy/
COPY packages/security/package.json packages/security/
COPY tests/package.json tests/
COPY workflows/package.json workflows/

FROM tools AS dashboard-build
ENV NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=cache,id=studio-pnpm-v11,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store --config.fetch-timeout=300000 --config.fetch-retries=4 --config.network-concurrency=4 --config.enable-global-virtual-store=false --config.package-import-method=copy
COPY . .
RUN mkdir -p apps/dashboard/public && pnpm --filter @studio/dashboard build

FROM tools AS runtime-deps
RUN --mount=type=cache,id=studio-pnpm-v11,target=/pnpm/store,sharing=locked \
    pnpm install --prod --frozen-lockfile --store-dir=/pnpm/store --config.fetch-timeout=300000 --config.fetch-retries=4 --config.network-concurrency=4 --config.enable-global-virtual-store=false --config.package-import-method=copy
COPY . .

FROM ${NODE_IMAGE} AS dashboard
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=4300
COPY --from=dashboard-build --chown=node:node /app/apps/dashboard/.next/standalone/ ./
COPY --from=dashboard-build --chown=node:node /app/apps/dashboard/.next/static/ ./apps/dashboard/.next/static/
COPY --from=dashboard-build --chown=node:node /app/apps/dashboard/public/ ./apps/dashboard/public/
USER node
EXPOSE 4300
CMD ["node", "apps/dashboard/server.js"]

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production STUDIO_PROFILE=server STUDIO_HOME=/var/lib/studio
RUN apt-get update && apt-get -o Acquire::Retries=3 install -y --no-install-recommends chromium chromium-sandbox ffmpeg fontconfig fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /var/lib/studio/assets
COPY --from=runtime-deps --chown=node:node /app/ /app/
USER node
EXPOSE 4310
ENTRYPOINT ["node", "infra/docker/scripts/entrypoint.mjs"]
CMD ["apps/api/src/main.ts"]
