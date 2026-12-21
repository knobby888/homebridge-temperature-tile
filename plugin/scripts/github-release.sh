#!/usr/bin/env bash
# Called by release CI only after verifying npm's dist-tags.
set -euo pipefail

MODE="${1:-}"
if [[ "$MODE" != stable && "$MODE" != beta ]]; then
  echo "Expected stable or beta release channel." >&2
  exit 1
fi
VERSION="$(node -p "require('./package.json').version")"
if [[ "$MODE" == stable ]]; then
  [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
  FLAGS=(--latest)
  PRERELEASE=false
else
  [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+-beta\.[0-9]+$ ]]
  FLAGS=(--prerelease --latest=false)
  PRERELEASE=true
fi
TAG="v$VERSION"
NOTES="$RUNNER_TEMP/temperature-tile-release-notes.md"
# The existing versioned changelog is also the UI's release notes.
node -e "const fs = require('node:fs'); const p = require('./package.json'); const notes = require('./config.schema.json').footerDisplay; if (!notes?.startsWith('### What’s new in Temperature Tile ' + p.version + '\n')) throw new Error('Release notes do not match version'); fs.writeFileSync(process.argv[1], notes + '\n');" "$NOTES"

if EXISTING="$(gh release view "$TAG" --repo "$GITHUB_REPOSITORY" --json isPrerelease --jq '.isPrerelease' 2>/dev/null)"; then
  if [[ "$EXISTING" != "$PRERELEASE" ]]; then
    echo "Existing GitHub release has an unexpected channel; refusing to alter it." >&2
    exit 1
  fi
  echo "GitHub release $TAG already exists. Leaving it unchanged."
  exit 0
fi

# Avoid silently reusing a tag from another commit. Annotated tags have a
# dereferenced entry ending in ^{}; the last line is the commit in either case.
TARGET="$(git ls-remote --tags origin "refs/tags/$TAG" "refs/tags/$TAG^{}" | tail -n 1 | cut -f 1)"
if [[ -n "$TARGET" && "$TARGET" != "$GITHUB_SHA" ]]; then
  echo "GitHub tag $TAG points to another commit; refusing to move it." >&2
  exit 1
fi
gh release create "$TAG" --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA"   --title "Temperature Tile $VERSION" --notes-file "$NOTES" "${FLAGS[@]}"
