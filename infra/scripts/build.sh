#!/usr/bin/env bash
# Build the two deploy assets: infra/dist/api (Lambda bundle) and apps/web/out (static site).
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$root/infra/dist/api"
rm -rf "$out" && mkdir -p "$out"
cd "$root/backend"
uv export --no-dev --no-hashes --no-emit-project -o "$root/infra/dist/requirements.txt" >/dev/null
uv pip install --quiet --target "$out" --python-platform aarch64-manylinux2014 --python-version 3.12 \
  -r "$root/infra/dist/requirements.txt"
cp -R src/kiosk "$out/kiosk"
mkdir -p "$out/data" && cp data/menu.json "$out/data/menu.json"
find "$out" -name "__pycache__" -type d -prune -exec rm -rf {} +
echo "lambda bundle: $(du -sh "$out" | cut -f1)"
cd "$root"
NEXT_PUBLIC_API_BASE_URL="" NEXT_PUBLIC_VOICE_STT=server pnpm --filter web build >/dev/null
echo "web export: $(du -sh apps/web/out | cut -f1)"
