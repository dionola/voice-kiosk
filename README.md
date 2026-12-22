# Voice-ordering kiosk (demo)

[![CI](https://github.com/dionola/voice-kiosk/actions/workflows/ci.yml/badge.svg)](https://github.com/dionola/voice-kiosk/actions/workflows/ci.yml)

A fast-food kiosk you can tap or talk to, plus the counter, kitchen, pickup board and manager screens behind it.
**[Case study with recordings](https://portfolio.dionola.com/kiosk/index.html)** | Live demo on request

**Built with** Next.js, React and TypeScript; FastAPI on AWS Lambda; DynamoDB; Amazon Bedrock (Nova 2 Lite, tool use);
Amazon Transcribe; S3 and CloudFront; AWS CDK; GitHub Actions.

| Measured on the live model | Result |
| --- | --- |
| Typed orders with the correct cart (66, English and Taglish; items and quantities) | **97%** |
| Asked a question when the order was unclear (5 of 5) | **100%** |
| Typical model call | **0.73 s** |

The first prompt scored 80% on 60 of those orders; fixing the failures took them to 100%, and six harder combo orders
were added later. These are typed orders, not speech. Method and full results: [`docs/QUALITY.md`](docs/QUALITY.md).

## Live demo

The demo is switched off between reviews to save cost. [Email me](mailto:stephen@dionola.com) and I will turn it on.

- **https://kiosk.dionola.com** (custom domain on CloudFront with an ACM certificate; the default
  https://d17ylz2z7wbp2f.cloudfront.net also works), AWS Singapore.
- Kiosk `/kiosk/`, chat agent `/chat/`, cashier POS `/pos/`, kitchen `/kitchen/`, public board `/board/`,
  manager back office `/admin/`, staff login `/login/` (public demo accounts are listed in
  [`docs/reference.md`](docs/reference.md)).
- Payment is a demo QR page by default. Stripe and PayMongo test-mode checkout are built in and switchable
  at runtime (see [Payments](#payments)). No real money moves.

| Kiosk | Customize an item |
| --- | --- |
| ![Kiosk home](docs/assets/shot-kiosk-home.jpg) | ![Item customizer](docs/assets/shot-kiosk-customize.jpg) |
| **Voice and chat agent** | **QR payment** |
| ![Assistant](docs/assets/shot-kiosk-assistant.jpg) | ![Pay page](docs/assets/shot-pay.jpg) |
| **Cashier POS** | **Kitchen display** |
| ![Cashier](docs/assets/shot-cashier.jpg) | ![Kitchen](docs/assets/shot-kitchen.jpg) |

A restaurant ordering system built end to end: a customer kiosk with a Taglish voice and chat ordering
agent, a cashier POS, a kitchen display, a public order board, order tracking, QR payment and a manager
back office. It runs two interchangeable backends behind one shared UI:

- **Serverless track** (the one deployed to AWS): FastAPI on Lambda, DynamoDB, Amazon Bedrock for the
  agent, Amazon Transcribe for speech.
- **Conventional track**: Next.js route handlers on PostgreSQL with Drizzle.

> Independent demo. Not affiliated with, endorsed by or connected to Jollibee Foods Corporation.
> Menu names and images are used for a private, non-commercial demonstration only.

## How the agent works

The kiosk sends what the customer said (typed or transcribed) to `/v1/agent/chat`. A Bedrock model
plans with six tools (`search_menu`, `add_item`, `update_line`, `remove_line`, `ask_clarification`,
`checkout`). Calls run against an in-memory copy of the cart so the screen can preview them; the
customer confirms and the same plan is applied through the normal cart service. A drink ordered together
with a main item that has an "Add a Drink" option (chickenjoy, burgers, spaghetti) is bundled onto that line
at the cheaper combo price; the server guarantees this, `separate=true` opts out ("separately"), and the reply
states the saving. Option buttons in the customizer show photos, with an icon fallback (Spicy Chickenjoy and
Pepsi have none). The model never sees or sets a price, ids are validated against the live menu, and any model failure falls back to a
deterministic offline planner. Details: `backend/src/kiosk/domain/agent/`.

## Voice pipeline

The kiosk records the microphone in the browser (16 kHz mono PCM, stops after 1.3 s of silence) and posts
it to `/v1/voice/transcribe`; the Lambda streams it to Amazon Transcribe (`tl-PH` or `en-US`) and the
transcript goes to the agent like typed text, with a preview and a 5 second confirm countdown.

Speech recognition runs on Transcribe, and the agent (Nova 2 Lite on Bedrock) turns the transcript into cart
actions the same way it does for typed text. The evaluation harness lives in `evals/` and
[`docs/QUALITY.md`](docs/QUALITY.md).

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

## Tests and quality gates

| Gate | Where | What |
| --- | --- | --- |
| Backend | `cd backend && uv run pytest` | 90% coverage gate, ruff, mypy, function-length, bandit |
| Frontend unit | `pnpm --filter web coverage` | 137 vitest tests, 90% line gate: kiosk menu/customizer/voice overlay, mic capture, chat agent, POS with offline replay, kitchen and board, order status, payment modal, admin, reports |
| Infra | `pnpm --filter infra test` | CDK assertions, synth |
| Agent evals, text | `evals/run_text_evals.py` | Offline planner in CI (the 6 combo cases are marked `live` and skipped there) |
| Agent evals, real audio | `evals/run_voice_real.py` | synthetic speech through Transcribe and Nova (manual, costs cents) |
| E2E, Postgres track | `pnpm e2e` | Playwright over all six surfaces |
| Live smoke | `pnpm e2e:live`, `smoke-live.yml` | Playwright against the deployed URL, 7/7 passing: kiosk, images, order, agent, pay, board, POS login, voice route |
| Security | CI `security` job (also see `SECURITY.md`) | gitleaks, semgrep, `pnpm audit`, `pip-audit`, Trivy on the synthesized stack |

```bash
make check     # lint, types, backend and web tests
BASE_URL=https://kiosk.dionola.com SMOKE_CASHIER_EMAIL=... SMOKE_CASHIER_PASSWORD=... pnpm e2e:live
```

Current results and known gaps: [`docs/QUALITY.md`](docs/QUALITY.md). Security notes: [`SECURITY.md`](SECURITY.md).

## Payments

| Provider | Status |
| --- | --- |
| `mock` (default) | Demo QR and pay page. Works. |
| Stripe hosted checkout | Test mode (`sk_test_`): implemented, unit tested with fakes, webhook and refund included. Not yet run against Stripe with a real test key. |
| PayMongo hosted checkout (GCash, Maya, card) | Test mode (`sk_test_`): implemented and unit tested the same way. **Live settlement is not done**: it needs PayMongo business activation (see [`TODO.md`](TODO.md)). |

The provider is chosen at runtime with `PAYMENT_PROVIDER` or SSM parameters under `/kiosk/payments`; paid status
is confirmed server side or by a signed webhook, never from the browser. The `mock` provider is the default;
Stripe and PayMongo are test-mode adapters behind one provider interface. See `docs/deploy/aws-demo.md`.

## Deploy (AWS)

```bash
./infra/scripts/build.sh                     # Lambda bundle + static export
cd infra
export AUTH_SECRET=$(openssl rand -hex 24) ORDER_TOKEN_SECRET=$(openssl rand -hex 24)
npx cdk deploy                               # review the diff and IAM changes first
```

Full runbook, costs and teardown: [`docs/deploy/aws-demo.md`](docs/deploy/aws-demo.md).

## Honest limitations

- No real-money payments. Stripe and PayMongo run in test mode only; PayMongo live needs activation.
- Real-device microphone testing with recorded human speech is still open (see [`TODO.md`](TODO.md)).
- The public demo has no WAF; the Bedrock and Transcribe routes are anonymous and rate limited in the app:
  chat 12/min per IP, 100/hour per IP, 300/day site-wide; voice 8/min, 50/hour, 100/day. The app also keeps
  its own monthly AI budget in dollars ($2.00 by default): past it, chat falls back to the built-in parser and
  voice is off until next month. As a backstop, an AWS
  Budgets action attaches a deny policy for Bedrock and Transcribe at 90% of the $10 monthly budget (never
  triggered for real; see `SECURITY.md`).
- Server-sent events do not stream through Lambda function URLs, so the AWS build polls every 3 s.
- Browser end-to-end tests in CI cover the Postgres track; the serverless track is covered by API and unit
  tests plus the manual live smoke run.
- Seeded demo staff accounts exist for reviewers and must be disabled for anything real.

Open work is tracked in [`TODO.md`](TODO.md).

## Documentation

`docs/reference.md` (features, API, roles), `docs/architecture.md`, `docs/deploy/aws-demo.md`,
`docs/runbooks/`, `docs/adr/`, `PLAN.md` (original plan), [`TODO.md`](TODO.md) (open items and backlog).
