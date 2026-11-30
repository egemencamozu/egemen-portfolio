#!/usr/bin/env bash
# Builds dist/function.zip for Lambda (Node.js 22, arm64).
# The AWS SDK ships with the Lambda runtime, so only sharp is bundled, with
# its prebuilt linux-arm64 binary (works from Windows, macOS or Linux).
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf dist && mkdir -p dist/pkg

npx esbuild src/index.ts \
  --bundle --platform=node --target=node22 --format=esm \
  --outfile=dist/pkg/index.mjs \
  --external:sharp --external:@aws-sdk/*

SHARP_VERSION=$(node -p "require('./package.json').dependencies.sharp")
cat > dist/pkg/package.json <<EOF
{ "type": "module", "dependencies": { "sharp": "${SHARP_VERSION}" } }
EOF

(cd dist/pkg && npm install --omit=dev --no-audit --no-fund --os=linux --cpu=arm64 --libc=glibc sharp@"${SHARP_VERSION}")

(cd dist/pkg && if command -v zip >/dev/null; then zip -qr ../function.zip .; else python3 -c "import shutil; shutil.make_archive('../function', 'zip', '.')"; fi)
echo "Built $(du -h dist/function.zip | cut -f1) dist/function.zip"
