FROM docker.io/oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b

LABEL org.opencontainers.image.title="sleeper-gm" \
      org.opencontainers.image.description="Cited, local-first read-only fantasy football Sleeper GM" \
      org.opencontainers.image.source="https://github.com/opensquash/sleeper-gm" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app

COPY package.json ./
COPY config/ config/
COPY src/ src/
COPY scripts/ scripts/
COPY LICENSE ./

RUN mkdir -p /data && chown -R 1000:1000 /app /data

ENV HOST=0.0.0.0 \
    PORT=31345 \
    DATA_DIR=/data \
    FANTASY_CONFIG_DIR=/app/config \
    HOME=/tmp \
    BUN_RUNTIME_TRANSPILER_CACHE_PATH=0

USER 1000:1000

EXPOSE 31345

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 31345) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["bun", "src/cli.ts", "serve"]
