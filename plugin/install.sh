#!/usr/bin/env bash
set -euo pipefail

PLUGIN_NAME="homebridge-temperature-tile"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "==> Installing build dependencies for ${PLUGIN_NAME}..."
npm install --no-audit --no-fund

echo "==> Building TypeScript output..."
npm run build

if [ ! -f "$SCRIPT_DIR/dist/index.js" ]; then
  echo "ERROR: Build did not produce dist/index.js"
  exit 1
fi

echo "==> Verifying compiled plugin entry point..."
node -e "const p = require('./dist/index.js'); if (typeof p !== 'function') { process.exit(1); }"

# Collect all candidate Homebridge plugin directories (deduplicated).
TARGETS=()
add_target() {
  local dir="$1"
  [ -n "$dir" ] && [ -d "$dir" ] || return 0
  for existing in "${TARGETS[@]:-}"; do
    [ "$existing" = "$dir" ] && return 0
  done
  TARGETS+=("$dir")
}

add_target "/var/lib/homebridge/node_modules"
add_target "/opt/homebridge/lib/node_modules"
if command -v npm >/dev/null 2>&1; then
  add_target "$(npm root -g 2>/dev/null || true)"
fi

INSTALLED_TO=()
FAILED_DIRS=()

for dir in "${TARGETS[@]}"; do
  dest="$dir/${PLUGIN_NAME}"
  if [ -w "$dir" ]; then
    rm -rf "$dest"
    mkdir -p "$dest"
    cp -r "$SCRIPT_DIR/dist" "$dest/dist"
    cp "$SCRIPT_DIR/package.json" "$dest/package.json"
    [ -f "$SCRIPT_DIR/config.schema.json" ] && cp "$SCRIPT_DIR/config.schema.json" "$dest/config.schema.json"
    [ -f "$SCRIPT_DIR/README.md" ] && cp "$SCRIPT_DIR/README.md" "$dest/README.md"
    INSTALLED_TO+=("$dest")
  else
    FAILED_DIRS+=("$dir")
  fi
done

if [ "${#INSTALLED_TO[@]}" -eq 0 ]; then
  echo ""
  echo "Could not write to Homebridge's plugin folder(s): ${FAILED_DIRS[*]:-none found}"
  echo "Run this script with sudo from your normal SSH user account:"
  echo "  sudo bash "$SCRIPT_DIR/install.sh""
  exit 1
fi

echo ""
echo "Installed ${PLUGIN_NAME} successfully into:"
for loc in "${INSTALLED_TO[@]}"; do
  echo "  - $loc"
done
echo ""
echo "Next steps:"
echo "  1. Add the TempTile block from config.snippet.json to Homebridge config.json (if not already added)."
echo "  2. Restart Homebridge from the UI (or: sudo hb-service restart)."
echo "  3. In Apple Home, open each new tile -> Settings -> turn on 'Include in Home View'."
