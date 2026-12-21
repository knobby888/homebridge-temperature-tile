#!/usr/bin/env bash
set -euo pipefail

# Prevent accidental stable publications outside the canonical release workflows.
echo 'Temperature Tile releases are managed by GitHub Actions.'
echo 'Develop and publish betas from test; promote tested stable releases to main.'
echo 'Official npm package: homebridge-temperature-tile'
echo 'See README.md for release instructions.'
exit 1
