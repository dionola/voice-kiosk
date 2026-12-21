SHELL := /bin/bash
UV ?= $(shell command -v uv 2>/dev/null || echo $(HOME)/.local/bin/uv)
PY := cd backend && $(UV) run
LOCAL_ENV := APP_ENV=local AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_SECURITY_TOKEN=test AWS_SESSION_TOKEN=test AWS_DEFAULT_REGION=ap-southeast-1 AWS_REGION=ap-southeast-1 AWS_ENDPOINT_URL_DYNAMODB=http://localhost:8001 KIOSK_TABLE_NAME=kiosk-local BRANCH_ID=demo MENU_DATA_PATH=$(CURDIR)/backend/data/menu.json
PY_LOCAL := cd backend && $(LOCAL_ENV) $(UV) run

.PHONY: setup dev api web dynamodb seed test test-backend test-web lint fmt typecheck synth check audit

setup:
	pnpm install
	cd backend && $(UV) sync --all-extras

dev:
	./scripts/dev.sh

api:
	$(PY_LOCAL) uvicorn kiosk.handlers.api:app --reload --port 8000

web:
	pnpm --filter web dev

dynamodb:
	$(PY) moto_server -p 8001

seed:
	$(PY_LOCAL) python scripts/seed_local.py

test: test-backend test-web

test-backend:
	$(PY) pytest

test-web:
	pnpm --filter web test

coverage:
	$(PY) pytest --cov-report=term-missing
	pnpm --filter web coverage

lint:
	$(PY) ruff check .
	$(PY) ruff format --check .
	$(PY) python scripts/check_function_length.py src
	$(PY) mypy src
	pnpm --filter web lint

fmt:
	$(PY) ruff format .
	$(PY) ruff check --fix .
	pnpm --filter web format

typecheck:
	$(PY) mypy src
	pnpm --filter web typecheck

synth:
	pnpm --filter infra synth

audit:
	pnpm audit
	cd backend && $(UV) export --all-extras --no-hashes --no-emit-project -o /tmp/kiosk-req.txt && uvx pip-audit@2.9.0 -r /tmp/kiosk-req.txt --disable-pip --no-deps
	cd backend && uvx bandit@1.8.6 -r src -q

check: lint typecheck test synth

# Conventional track (Vercel-style full stack, local Postgres)
.PHONY: conventional conventional-db conventional-setup

conventional:
	pnpm --filter conventional dev

conventional-db:
	createdb kiosk 2>/dev/null || true
	cd apps/conventional && pnpm db:migrate && pnpm db:seed

conventional-setup: setup conventional-db
