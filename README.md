# Voice-ordering kiosk (demo)

[![CI](https://github.com/dionola/voice-kiosk/actions/workflows/ci.yml/badge.svg)](https://github.com/dionola/voice-kiosk/actions/workflows/ci.yml)

**Live demo:** https://d17ylz2z7wbp2f.cloudfront.net (Singapore, AWS; payment is a demo QR page).

A restaurant ordering system built end to end: a customer kiosk with a Taglish voice and chat
ordering agent, a cashier POS, a kitchen display, a public order board, order tracking, QR payment
and a manager back office. It runs two interchangeable backends behind one shared UI:

- **Serverless track** (the one deployed to AWS): FastAPI on Lambda, DynamoDB, Amazon Bedrock for
  the agent, Amazon Transcribe for speech.
- **Conventional track**: Next.js route handlers on PostgreSQL with Drizzle.

> Independent demo. Not affiliated with, endorsed by or connected to Jollibee Foods Corporation.
> Menu names and images are used for a private, non-commercial demonstration only.

## How the agent works

The kiosk sends what the customer said (typed or transcribed) to `/v1/agent/chat`. A Bedrock model
plans with six tools (`search_menu`, `add_item`, `update_line`, `remove_line`, `ask_clarification`,
`checkout`). Calls run against an in-memory copy of the cart so the screen can preview them; the
customer confirms and the same plan is applied through the normal cart service. The model never sees
or sets a price, ids are validated against the live menu, and any model failure falls back to a
deterministic offline planner. Details: `backend/src/kiosk/domain/agent/`.

## Architecture

```text
browser (Next.js static export: kiosk, POS, kitchen, board, status, admin)
   |
CloudFront --- S3 (private)                 static site
   |--- /v1/* --- Lambda function URL       FastAPI + Mangum (Python 3.12, arm64)
                    |--- DynamoDB           single table, on-demand
                    |--- Bedrock Converse   ordering agent (tool use)
                    `--- Transcribe stream  speech to text (tl-PH, en)
```

Shared TypeScript packages live in `packages/` (`contracts`, `ui`, `kiosk`, `pos`, `board`, ...).
Money is integer centavos, prices are server-side, and order state changes go through a state machine.
More: `docs/architecture.md`, `docs/reference.md` (full feature and API reference).

## Run locally

Requirements: Node 22+, pnpm 10, Python 3.12+, [uv](https://docs.astral.sh/uv/).

```bash
make setup      # pnpm install + uv sync
make dev        # moto DynamoDB, seeded menu, API on :8000, web on :3000
```

Open http://localhost:3000/kiosk. The local agent is the offline planner; no cloud credentials are
needed. Local staff logins and the Postgres track are described in `docs/reference.md`.

## Test and quality gates

```bash
make check                          # ruff, function length, mypy, pytest, web lint/types/tests
cd backend && uv run pytest         # 90% coverage gate
pnpm --filter web coverage          # vitest
pnpm --filter infra test            # CDK assertions
(cd backend && uv run python ../evals/run_text_evals.py)   # deterministic agent evals
```

CI (`.github/workflows/ci.yml`) runs all of the above plus gitleaks, semgrep, bandit, `pnpm audit`,
`pip-audit` and a Trivy scan of the synthesized stack. Current results and known gaps:
[`docs/QUALITY.md`](docs/QUALITY.md). Security notes: [`SECURITY.md`](SECURITY.md).

## Deploy (AWS)

```bash
./infra/scripts/build.sh                     # Lambda bundle + static export
cd infra
export AUTH_SECRET=$(openssl rand -hex 24) ORDER_TOKEN_SECRET=$(openssl rand -hex 24)
npx cdk deploy                               # review the diff and IAM changes first
```

Full runbook, costs and teardown: [`docs/deploy/aws-demo.md`](docs/deploy/aws-demo.md).

## Honest limitations

- Payments are simulated. There is no real payment provider, and the QR page is a demo.
- The public demo has no WAF or rate limiting; the Bedrock and Transcribe routes are anonymous.
  See `SECURITY.md`.
- Server-sent events do not stream through Lambda function URLs, so the AWS build polls every 3 s.
- Model quality is measured by the deterministic offline evals only; live-model evals are not run
  in CI.
- Browser end-to-end tests cover the Postgres track; the serverless track relies on API and unit tests.
- Seeded demo staff accounts exist for reviewers and must be disabled for anything real.

## Documentation

`docs/reference.md` (features, API, roles), `docs/architecture.md`, `docs/deploy/aws-demo.md`,
`docs/runbooks/`, `docs/adr/`, `PLAN.md` (original plan), `TODO.md` (backlog).
