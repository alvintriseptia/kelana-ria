FROM node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS build
WORKDIR /build
COPY package.json package-lock.json tsconfig.json tsconfig.base.json ./
COPY apps apps
COPY packages packages
RUN export npm_config_cache=/tmp/kelana-npm && \
    npm ci && npm run build && npm prune --omit=dev --offline && \
    mkdir -p /release/apps/api/scripts /release/apps/web /release/packages/contracts && \
    mv node_modules /release/ && \
    mv apps/api/package.json apps/api/dist apps/api/data apps/api/packs /release/apps/api/ && \
    mv apps/api/scripts/seed-official.mjs apps/api/scripts/sqlite-recovery.mjs /release/apps/api/scripts/ && \
    mv apps/web/package.json apps/web/dist /release/apps/web/ && \
    mv packages/contracts/package.json packages/contracts/dist /release/packages/contracts/ && \
    chmod -R a+rX /release && \
    rm -rf /tmp/kelana-npm

FROM node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c
ARG REVISION
LABEL org.opencontainers.image.source="https://github.com/alvintriseptia/kelana-ria" \
      org.opencontainers.image.revision="${REVISION}"
WORKDIR /app
RUN install -d -m 0750 -o node -g node /var/lib/kelana /app/apps/api/.data
COPY --from=build /release/ /app/
USER node
ENV HOST=0.0.0.0 PORT=8787 SERVE_WEB=1
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=3 \
  CMD ["node", "-e", "const s=require('node:net').connect(Number(process.env.PORT), '127.0.0.1');s.on('connect',()=>s.end());s.on('error',()=>process.exit(1));s.setTimeout(2500,()=>process.exit(1))"]
CMD ["node", "apps/api/dist/index.js"]
