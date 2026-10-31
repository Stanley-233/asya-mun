#!/bin/sh
set -eu

# Refresh built-in extensions from the image while preserving external
# plugins and the .settings.json disabled-state file in the mounted volume.
if [ -d /app/builtin-extensions ]; then
  mkdir -p /app/wwwroot/extension
  for source in /app/builtin-extensions/*; do
    [ -d "$source" ] || continue
    name="$(basename "$source")"
    rm -rf "/app/wwwroot/extension/$name"
    cp -a "$source" "/app/wwwroot/extension/$name"
  done
fi

exec ./AsyaMun.Api
