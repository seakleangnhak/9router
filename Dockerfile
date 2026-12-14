# syntax=docker/dockerfile:1.7
ARG NODE_IMAGE=node:22.23.4-alpine
ARG ALPINE_MIRROR=dl-cdn.alpinelinux.org
ARG NPM_REGISTRY=https://registry.npmjs.org/
ARG APP_VERSION=unknown

FROM ${NODE_IMAGE} AS base
ARG ALPINE_MIRROR
WORKDIR /app

# Use the official Alpine mirror by default. A repository variable/build arg can
# override it for environments that require a regional mirror.
RUN if [ "$ALPINE_MIRROR" != "dl-cdn.alpinelinux.org" ]; then \
      sed -i "s|dl-cdn.alpinelinux.org|${ALPINE_MIRROR}|g" /etc/apk/repositories; \
    fi

FROM base AS builder
ARG NPM_REGISTRY

RUN apk add --no-cache python3 make g++ linux-headers

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci \
      --registry="${NPM_REGISTRY}" \
      --fetch-retries=5 \
      --fetch-retry-factor=2 \
      --fetch-retry-mintimeout=10000 \
      --fetch-retry-maxtimeout=120000 \
      --fetch-timeout=300000

COPY . ./
ENV NEXT_TELEMETRY_DISABLED=1
# ponytail: images stay unoptimized; restore sharp if Next image optimization is enabled.
RUN npm run build && \
    rm -rf .next/standalone/node_modules/sharp \
           .next/standalone/node_modules/@img \
           node_modules/node-forge/dist \
           node_modules/node-forge/flash

# https://github.com/decolua/9router/issues/5245
# wreq-js and playwright-core are lazy runtime dependencies (loaded by
# lazyRuntime.js via createRequire). Next standalone tracing does not include
# them, so OpenCode Free fails with HTTP 502 ("resolve is undefined").
# Install them (with their native bindings/transitive deps) in an isolated dir
# so the runner stage can copy them into /app/node_modules.
RUN --mount=type=cache,target=/root/.npm \
    mkdir -p /opt/lazy-runtime && cd /opt/lazy-runtime && \
    npm init -y >/dev/null && \
    npm install --no-save \
      --registry="${NPM_REGISTRY}" \
      --fetch-retries=5 \
      --fetch-retry-factor=2 \
      --fetch-retry-mintimeout=10000 \
      --fetch-retry-maxtimeout=120000 \
      --fetch-timeout=300000 \
      wreq-js playwright-core

FROM base AS runtime
ARG NPM_REGISTRY

# ponytail: isolate patched dependency trees until npm bundles fixed releases.
RUN npm install --global --registry="${NPM_REGISTRY}" --ignore-scripts --no-audit --no-fund npm@11.21.3 && \
    npm install --prefix /opt/npm-security-fix --no-save \
      --registry="${NPM_REGISTRY}" --ignore-scripts --no-audit --no-fund \
      glob@14.0.9 minimatch@11.0.13 tar@8.1.8 && \
    npm cache clean --force && \
    rm -rf /usr/local/lib/node_modules/npm/node_modules/tar && \
    for package in glob minimatch; do \
      packageDir="/usr/local/lib/node_modules/npm/node_modules/$package"; \
      rm -rf "$packageDir" && \
      ln -s "/opt/npm-security-fix/node_modules/$package" "$packageDir" || exit 1; \
    done

# npm 11 still consumes Node streams. tar 8 exposes Web Streams instead.
COPY scripts/npm-tar-compat.cjs /usr/local/lib/node_modules/npm/node_modules/tar/index.js

# Upgrade the affected Alpine packages without upgrading the entire distribution.
RUN apk add --no-cache --upgrade \
    'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32' \
    'libcrypto3>=3.5.10-r0' 'libssl3>=3.5.10-r0' 'zlib>=1.4-r0' su-exec ffmpeg && \
  printf '#!/bin/sh\nchown -R node:node /app/data /app/data-home 2>/dev/null\nexec su-exec node "$@"\n' > /entrypoint.sh && \
  chmod +x /entrypoint.sh

# Start with the patched filesystem so npm's original glob and minimatch
# directories are absent from every layer of the published image.
FROM scratch AS runner
COPY --from=runtime / /
WORKDIR /app
ARG APP_VERSION

LABEL org.opencontainers.image.title="9router" \
      org.opencontainers.image.version="${APP_VERSION}"

ENV NODE_ENV=production
ENV PORT=20128
ENV HOSTNAME=0.0.0.0
ENV NEXT_TELEMETRY_DISABLED=1
ENV DATA_DIR=/app/data

# postbuild includes public, static assets, and custom-server.js in standalone.
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/open-sse ./open-sse
# Next file tracing can omit sibling files; MITM runs server.js as a separate process.
COPY --from=builder --chown=node:node /app/src/mitm ./src/mitm
# Standalone node_modules may omit deps only required by the MITM child process.
COPY --from=builder --chown=node:node /app/node_modules/node-forge ./node_modules/node-forge
# sql.js loads dist/sql-wasm.wasm by path at runtime; tracing only follows JS imports,
# so the last-resort DB driver would abort with ENOENT on the missing binary.
COPY --from=builder --chown=node:node /app/node_modules/sql.js/dist/sql-wasm.wasm ./node_modules/sql.js/dist/sql-wasm.wasm
# node-machine-id is createRequire-loaded at runtime; tracing omits it.
COPY --from=builder --chown=node:node /app/node_modules/node-machine-id ./node_modules/node-machine-id
# wreq-js + playwright-core (and deps) are lazy-loaded at runtime and omitted by
# tracing. See https://github.com/decolua/9router/issues/5245
COPY --from=builder --chown=node:node /opt/lazy-runtime/node_modules/. ./node_modules/

RUN mkdir -p /app/data /app/data-home && chown node:node /app/data /app/data-home && \
  ln -sf /app/data-home /root/.9router 2>/dev/null || true

EXPOSE 20128

ENTRYPOINT ["/entrypoint.sh"]
CMD ["node", "custom-server.js"]
