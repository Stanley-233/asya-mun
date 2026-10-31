#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "$script_dir/compose.yaml" ]]; then
  root="$script_dir"
else
  root="$(dirname "$script_dir")"
fi
cd "$root"

usage() {
  echo "Usage: $0 [--https] [--build] [--domain <domain>]"
  echo "  --https           also start Caddy with automatic HTTPS"
  echo "  --build           build the image locally instead of pulling from GHCR"
  echo "  --domain <name>   domain used with --https"
}

build=0
https=0
domain=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --https) https=1; shift ;;
    --build) build=1; shift ;;
    --domain) domain="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker not found. Install Docker Desktop or Docker Engine first." >&2
  exit 1
fi
docker compose version >/dev/null

gen_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 "$1" | tr '+/' '-_' | tr -d '=\n'
  else
    head -c "$1" /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n'
  fi
}

set_env() {
  local key="$1" value="$2"
  if grep -q "^${key}=" .env; then
    sed -i.bak "s|^${key}=.*|${key}=${value}|" .env
    rm -f .env.bak
  else
    printf '%s=%s\n' "$key" "$value" >> .env
  fi
}

if [[ ! -f .env ]]; then
  cp .env.example .env
  set_env JWT_SECRET "$(gen_secret 48)"
  set_env POSTGRES_PASSWORD "$(gen_secret 24)"
  echo "Generated .env with random JWT_SECRET and POSTGRES_PASSWORD."
fi

if grep -q 'change-me' .env; then
  echo ".env still contains placeholder secrets. Edit JWT_SECRET and POSTGRES_PASSWORD, or delete .env and rerun." >&2
  exit 1
fi

if [[ $https -eq 1 ]]; then
  if [[ -z "$domain" ]]; then
    domain="$(grep -E '^ASYA_DOMAIN=' .env | tail -n1 | cut -d= -f2- || true)"
  fi
  if [[ -z "$domain" || "$domain" == "mun.example.com" ]]; then
    read -r -p "Domain for HTTPS (for example mun.example.com): " domain
  fi
  if [[ -z "$domain" || "$domain" == "mun.example.com" ]]; then
    echo "A domain is required with --https." >&2
    exit 1
  fi
  set_env ASYA_DOMAIN "$domain"
  set_env ASYA_BIND 127.0.0.1
fi

compose=(docker compose -f compose.yaml)
if [[ $build -eq 1 ]]; then
  compose+=(-f compose.build.yaml)
fi
if [[ $https -eq 1 ]]; then
  compose+=(-f compose.https.yaml)
fi
compose+=(up -d)
if [[ $build -eq 1 ]]; then
  compose+=(--build)
fi

echo "Starting ASYA..."
"${compose[@]}"

port="$(grep -E '^ASYA_PORT=' .env | tail -n1 | cut -d= -f2- || true)"
port="${port:-8080}"
if [[ $https -eq 1 ]]; then
  url="https://$domain"
else
  url="http://localhost:$port"
fi

echo
echo "ASYA is starting: $url"
echo "First visit: register the SYS_ADMIN account immediately, then disable public registration."
echo "Logs:   docker compose logs -f asya"
echo "Stop:   docker compose down"
echo "Update: docker compose pull && docker compose up -d"
