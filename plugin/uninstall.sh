#!/usr/bin/env bash
set -euo pipefail

PLUGIN_NAME="homebridge-temperature-tile"
REMOVED=0

for dir in "/var/lib/homebridge/node_modules" "/opt/homebridge/lib/node_modules" "$(npm root -g 2>/dev/null || true)"; do
  [ -n "$dir" ] || continue
  target="$dir/${PLUGIN_NAME}"
  if [ -e "$target" ]; then
    if [ -w "$dir" ]; then
      rm -rf "$target"
      echo "Removed: $target"
      REMOVED=1
    else
      echo "Permission denied removing $target — re-run with sudo."
    fi
  fi
done

if [ "$REMOVED" -eq 0 ]; then
  echo "${PLUGIN_NAME} was not found in standard Homebridge plugin folders."
else
  echo "Done. Remove the TempTile platform entry from config.json and restart Homebridge."
fi
