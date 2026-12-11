# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:26.15.0-bookworm-slim
FROM ${NODE_IMAGE} AS tools
WORKDIR /app
RUN npm install --global pnpm@11.9.0 && npm cache clean --force
COPY . .
FROM tools AS dashboard-build
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --frozen-lockfile
RUN mkdir -p apps/dashboard/public && pnpm --filter @studio/dashboard build
FROM tools AS runtime-deps
RUN pnpm install --prod --frozen-lockfile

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
RUN apt-get update && apt-get install -y --no-install-recommends chromium chromium-sandbox ffmpeg fontconfig fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /var/lib/studio/assets
COPY --from=runtime-deps --chown=node:node /app/ /app/
USER node
EXPOSE 4310
ENTRYPOINT ["node", "infra/docker/scripts/entrypoint.mjs"]
CMD ["apps/api/src/main.ts"]
