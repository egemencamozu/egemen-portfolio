#!/usr/bin/env bash
# Builds dist/function.zip for Lambda (Node.js 22, arm64).
# The AWS SDK ships with the Lambda runtime, so only sharp is bundled, with
# its prebuilt linux-arm64 binary (works from Windows, macOS or Linux).
#
# The zip is reproducible: the same source gives the same bytes on any
# machine, so Terraform only updates the Lambda when the code really changed.
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf dist && mkdir -p dist/pkg

npx esbuild src/index.ts \
  --bundle --platform=node --target=node22 --format=esm \
  --outfile=dist/pkg/index.mjs \
  --external:sharp --external:@aws-sdk/*

# The exact version from package-lock.json (via the installed copy), not the
# "^" range in package.json, so a new sharp release cannot change the package.
SHARP_VERSION=$(node -p "require('./node_modules/sharp/package.json').version")
printf '{ "type": "module", "dependencies": { "sharp": "%s" } }\n' "$SHARP_VERSION" > dist/pkg/package.json

(cd dist/pkg && npm install --omit=dev --no-audit --no-fund --no-package-lock --os=linux --cpu=arm64 --libc=glibc sharp@"${SHARP_VERSION}")

PY=$(command -v python3 || command -v python)
"$PY" scripts/zip.py dist/pkg dist/function.zip
echo "Built $(du -h dist/function.zip | cut -f1) dist/function.zip (sharp ${SHARP_VERSION})"
