# ASYA runs as a single ASP.NET process that serves the static frontend,
# the REST API and the SignalR hub. The image is intentionally self-contained:
# only PostgreSQL is external.

ARG NODE_VERSION=24
ARG DOTNET_VERSION=10.0

# ---------------------------------------------------------------------------
# Frontend: Next.js static export (frontend/out)
# ---------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS frontend

ENV NEXT_TELEMETRY_DISABLED=1 \
    CI=true

RUN npm install -g pnpm@10.23.0

WORKDIR /src

# Install dependencies first so source changes do not invalidate this layer.
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./frontend/
RUN cd frontend && pnpm install --frozen-lockfile

# The build scripts read the repo root (version, extensions, SDK).
COPY VERSION VERSION_CHANGELOG.md ./
COPY scripts ./scripts
COPY extension ./extension
COPY packages ./packages
COPY frontend ./frontend

RUN cd frontend \
    && NEXT_PUBLIC_API_BASE_URL="" \
       SKIP_TYPE_CHECK="true" \
       pnpm build

# ---------------------------------------------------------------------------
# Backend: framework-dependent publish for the target architecture
# ---------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:${DOTNET_VERSION} AS backend

WORKDIR /src
COPY backend-dotnet ./backend-dotnet

ARG TARGETARCH
RUN arch="${TARGETARCH:-amd64}"; \
    case "$arch" in \
      amd64) rid=linux-x64 ;; \
      arm64) rid=linux-arm64 ;; \
      *) echo "Unsupported architecture: $arch" >&2; exit 1 ;; \
    esac; \
    dotnet publish backend-dotnet/src/AsyaMun.Api/AsyaMun.Api.csproj \
      -c Release \
      -r "$rid" \
      --self-contained false \
      -p:UseAppHost=true \
      -p:DebugType=None \
      -p:DebugSymbols=false \
      -o /app/publish

# ---------------------------------------------------------------------------
# Runtime
# ---------------------------------------------------------------------------
FROM mcr.microsoft.com/dotnet/aspnet:${DOTNET_VERSION} AS runtime

ARG ASYA_VERSION=dev
ARG VCS_REF=unknown
ARG BUILD_DATE=unknown

LABEL org.opencontainers.image.title="ASYA" \
      org.opencontainers.image.description="Asymmetric SYnergy Automation System" \
      org.opencontainers.image.version="${ASYA_VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.source="https://github.com/anomalyco/asya-mun" \
      org.opencontainers.image.licenses="PolyForm-Shield-1.0.0"

# curl is only used by the container health check.
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=backend /app/publish ./
COPY --from=frontend /src/frontend/out ./wwwroot
COPY deploy/docker-entrypoint.sh ./entrypoint.sh
RUN mkdir -p /app/builtin-extensions /app/wwwroot/extension /app/.asya-keys \
    && cp -a /app/wwwroot/extension/. /app/builtin-extensions/ \
    && chmod +x /app/entrypoint.sh \
    && chown -R app:app /app/builtin-extensions /app/wwwroot/extension /app/.asya-keys

# The built-in extensions live in wwwroot/extension. Named volumes keep
# externally installed plugins and the AI-key data-protection keys across
# image upgrades.
USER app

ENV ASPNETCORE_URLS=http://+:8080 \
    ASPNETCORE_ENVIRONMENT=Production \
    ASYA_AI_KEYS_PATH=/app/.asya-keys \
    DOTNET_NOLOGO=1

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/healthz || exit 1

ENTRYPOINT ["./entrypoint.sh"]
