#!/usr/bin/env bash
# Local development: DynamoDB emulator, seeded API, and the web shell.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"

UV="${UV:-$(command -v uv || true)}"
if [ -z "$UV" ]; then
  UV="$HOME/.local/bin/uv"
fi

export APP_ENV=local
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test
export AWS_SECURITY_TOKEN=test
export AWS_SESSION_TOKEN=test
export AWS_DEFAULT_REGION=ap-southeast-1
export AWS_REGION=ap-southeast-1
export AWS_ENDPOINT_URL_DYNAMODB=http://localhost:8001
export KIOSK_TABLE_NAME=kiosk-local
export BRANCH_ID=demo
export MENU_DATA_PATH="$ROOT/backend/data/menu.json"

cleanup() {
  kill $(jobs -p) 2>/dev/null || true
  pkill -P $$ 2>/dev/null || true
}
trap cleanup EXIT INT TERM

(cd backend && "$UV" run moto_server -p 8001) &
for _ in $(seq 1 40); do
  if curl -s "http://localhost:8001/" >/dev/null; then
    break
  fi
  sleep 0.5
done

(cd backend && "$UV" run python scripts/seed_local.py)

(cd backend && "$UV" run uvicorn kiosk.handlers.api:app --reload --port 8000) &
pnpm --filter web dev &

wait
