# Jollibee — two-track restaurant platform

[![CI](https://github.com/dionola/kiosk/actions/workflows/ci.yml/badge.svg)](https://github.com/dionola/kiosk/actions/workflows/ci.yml)

A full restaurant ordering product built twice in one monorepo: a conventional Next.js + PostgreSQL
app and a serverless Next.js + FastAPI + DynamoDB app. Both tracks share the same UI, wire contracts
and feature set: kiosk, phone ordering, POS, kitchen display, public board, order status, manager
admin, reports, shifts, audit, staff accounts, a Taglish ordering agent and browser voice.

The catalog is the recovered **v1 Jollibee menu**: 105 items, 11 categories and 5 modifier groups.
The repo also carries the v1 audit, the rebuild plan and deterministic text/voice eval suites.

> **Status:** both local tracks are implemented and tested. All PRs are merged to `main`. Live AWS,
> Vercel, payment, SMS and voice-provider credentials are pending external accounts.

> **Disclaimer:** This is an independent demo project. It is **not affiliated with, endorsed by,
> sponsored by, or connected to Jollibee Foods Corporation** or any of its affiliates. Jollibee names,
> menu names and food images are used for a private, non-commercial demonstration only and remain the
> property of their respective owners.

## Contents

- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Feature overview](#feature-overview)
- [Tech stack](#tech-stack)
- [Quick start: conventional track](#quick-start-conventional-track)
- [Quick start: serverless track](#quick-start-serverless-track)
- [Environment variables](#environment-variables)
- [Order lifecycle and money rules](#order-lifecycle-and-money-rules)
- [API reference](#api-reference)
- [Authentication and roles](#authentication-and-roles)
- [Real-time](#real-time)
- [Agent and voice](#agent-and-voice)
- [Evals](#evals)
- [Offline POS](#offline-pos)
- [Testing and quality gates](#testing-and-quality-gates)
- [Maintenance commands](#maintenance-commands)
- [Deployment](#deployment)
- [Security notes](#security-notes)
- [Troubleshooting](#troubleshooting)
- [Known limitations](#known-limitations)
- [Further documentation](#further-documentation)

## Screenshots

Captured from the conventional track; the serverless app renders the same shared UI. The kiosk uses a
portrait 1080×1920 layout. Menu images are vendored under `apps/*/public/menu`, so demos do not depend
on the original hotlink source.

<p align="center">
  <img src="docs/assets/kiosk.jpg" alt="Vertical kiosk ordering screen" width="360">
  <br>
  <sub><strong>Kiosk</strong> · portrait layout, menu, cart and checkout</sub>
</p>

| POS | Kitchen display | Public board |
| --- | --- | --- |
| ![POS counter queue](docs/assets/pos.jpg) | ![Kitchen display](docs/assets/kitchen.jpg) | ![Public order board](docs/assets/board.jpg) |

| Voice order preview | Order status | Admin menu |
| --- | --- | --- |
| ![Jollibee AI full-screen ordering](docs/assets/ai.jpg) | ![Order status and receipt](docs/assets/status.jpg) | ![Admin menu](docs/assets/admin.jpg) |

| Daily report | Shifts and X/Z | Staff sign-in |
| --- | --- | --- |
| ![Daily sales report](docs/assets/reports.jpg) | ![Shifts and cash](docs/assets/shifts.jpg) | ![Staff sign-in](docs/assets/login.jpg) |

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    K[Kiosk /kiosk]
    P[Phone /order]
    POS[POS /pos]
    KDS[Kitchen /kitchen]
    B[Board /board]
    S[Status /status]
    CH[Chat /chat]
    A[Admin /admin]
  end

  K & P & POS & KDS & B & S & CH & A --> UI[Shared @kiosk UI + contracts]

  subgraph Conventional
    UI --> N[Next.js route handlers]
    N --> D[Drizzle ORM]
    D --> PG[(PostgreSQL)]
  end

  subgraph Serverless
    UI --> F[FastAPI / Mangum]
    F --> DDB[(DynamoDB single table)]
    F --> EV[Local SSE / AppSync target]
    F -. target .-> AC[AgentCore + MCP tools]
  end

  F --> PAY[PayMongo adapter]
  F --> SMS[SMS adapter]
```

The CMS/API owns every write. The browser never sends prices, discounts, item ids that were not
returned by the server, or another customer's cart. Both backends return the same types from
`@kiosk/contracts`, so every surface works unchanged in both tracks.

Key boundaries:

| Boundary | Rule | Why |
| --- | --- | --- |
| Browser → API | REST only; pricing is server-side | Validation, VAT, discounts and totals stay in one place |
| Agent → API | Same cart/order services as the UI | The agent cannot bypass the state machine or choose prices |
| Payments | Tender + provider adapter | Cash, GCash, Maya and QR share one payment flow |
| Money | Integer centavos, VAT-inclusive | No floating-point drift; PHP has two decimals |
| Time | Business date in `Asia/Manila` | Order numbers, reports and audits align to one day |
| Auth | Signed HttpOnly staff session | Roles are server-resolved, not client-asserted |

## Repository layout

```text
apps/
  conventional/        Next.js + Drizzle + PostgreSQL track
  web/                 Next.js shell for the Python API track
backend/               FastAPI domain, DynamoDB adapters, tests, local seed
packages/
  contracts/           shared wire types
  ui/                  design primitives
  kiosk/               kiosk and phone ordering UI
  pos/                 POS + kitchen display + offline queue
  board/               public order board
  status/              order status and receipt
  receipt/             receipt view and print button
  admin/               menu and modifier admin
  reports/             daily report UI + CSV
  shifts/              X/Z readings
  audit/               audit log table
  staff/               staff directory
  auth/                staff login UI
  agent/               chat UI
  voice/               browser STT/TTS adapter
  realtime/            SSE client interface
e2e/                   Playwright flows
evals/                 text and voice datasets, runners, results
infra/                 CDK scaffold
docs/                  architecture, audit, runbooks, learn notes, ADR template, screenshots
backend/data/menu.json 105-item recovered menu snapshot
```

## Feature overview

### Customer surfaces

- Kiosk with categories, images, item customization, quantity limits, notes, dine-in/take-out and
  a persistent cart summary.
- Phone ordering at `/order?table=12`, with table context and optional SMS ready notification.
- Order status with a secure token link, progress steps, payment prompt, digital receipt and print
  view.
- Voice-first ordering from the kiosk: tap the mic for a dimmed overlay, speak, then review the
  parsed items with images. **Looks good** auto-confirms with a 5-second countdown ring; **Edit
  order** applies the parsed items and opens the cart for changes; **Retry** records again. No separate chat UI and no typing in the overlay.
  `/chat` remains available for a text-first chat page.
- Browser voice input and spoken replies behind the same `VoiceApi` used by the text fallback.

### POS, kitchen and board

- Counter queue filtered by status, with role selection for cashier, kitchen and manager.
- Cash, GCash, Maya and other tenders; split payments; tendered amount and change.
- Senior/PWD discount capture with ID, name, covers and diner count.
- QR Ph demo flow: create an intent, show the code, simulate payment.
- Manager refunds and voids with a reason.
- Receipt after payment and an 80 mm print layout.
- Kitchen station filters and bump-to-ready.
- Public board with preparing and ready numbers.
- Local SSE refresh on every order event; polling remains the fallback.
- Offline POS queue with optimistic updates, ordered replay and conflict review.

### Admin and manager tools

- Menu list with search, create, edit, archive (soft delete) and sold-out toggle.
- Item editor for name, price, description, image URL, availability, modifier groups and
  day/time availability windows.
- Modifier group editor for name, required, min/max, default option, options and price deltas.
- Daily report with orders, cancelled, gross, discounts, VAT, net, refunds, payment mix, item
  totals and CSV export.
- Shifts: opening float, X reading, counted cash, expected cash, variance and closed Z reading.
- Audit log by business day with order number, event, actor and from/to status.
- Staff directory: create login, change role, reset password.
- Signed-cookie staff sign-in at `/login`.

### Platform

- One server-owned order model with idempotent creation, optimistic versions and audit entries.
- Conventional track: Next.js route handlers, Drizzle, PostgreSQL, `LISTEN/NOTIFY` SSE.
- Serverless track: FastAPI, DynamoDB single table with GSIs, in-process local event bus.
- Fake SMS, QR and payment adapters locally; live provider seams are defined.
- Deterministic text and voice evals with CI gates.

## Tech stack

| Area | Conventional | Serverless |
| --- | --- | --- |
| Web | Next.js 15, React 19, Tailwind | Next.js 15, React 19, Tailwind |
| API | Next.js route handlers | FastAPI + Mangum |
| Data | PostgreSQL, Drizzle ORM | DynamoDB single table, boto3 |
| Local DB | PostgreSQL server | Moto `moto_server` |
| Realtime | PostgreSQL `LISTEN/NOTIFY` + SSE | In-process bus + SSE locally, AppSync target |
| Auth | HMAC cookie, scrypt passwords | HMAC cookie, scrypt passwords |
| Agent | Shared deterministic Taglish planner | Same planner, AgentCore target |
| Voice | Browser SpeechRecognition/TTS | Same client seam, Transcribe/Polly target |
| Tests | Vitest, Playwright | pytest, Playwright |
| Infra | Vercel | CDK scaffold, Amplify target |

## Quick start: conventional track

### Prerequisites

- Node 22+
- pnpm 10
- PostgreSQL running locally

### 1. Database

```bash
createdb kiosk 2>/dev/null || true
```

`DATABASE_URL` defaults to `postgres://localhost:5432/kiosk`.

### 2. Install and migrate

```bash
pnpm install
pnpm --filter conventional db:migrate
pnpm --filter conventional db:seed
```

The seed loads the menu, modifier groups and two staff accounts. It clears carts first, so it is
safe to re-run.

### 3. Run

```bash
pnpm --filter conventional dev     # http://localhost:3005
```

Or use Make:

```bash
make conventional-setup
make conventional
```

Seed accounts:

| Email | Password | Role |
| --- | --- | --- |
| `manager@jollibee.test` | `manager123` | manager |
| `cashier@jollibee.test` | `cashier123` | cashier |

Open `/kiosk` to order, `/pos` to take payment, `/admin` for manager tools and `/login` to sign in.

## Quick start: serverless track

### Prerequisites

- Node 22+, pnpm 10
- Python 3.12+, `uv`
- No Docker or Java; local DynamoDB runs on Moto

### 1. Install

```bash
make setup     # pnpm install + uv sync
```

### 2. Run everything

```bash
make dev       # Moto :8001, seeded API :8000, web :3000
```

Or run the pieces separately:

```bash
make dynamodb  # moto_server :8001
make seed      # create the table and load the demo menu
make api       # FastAPI with reload on :8000
make web       # Next.js web shell
```

Local env is injected by `scripts/dev.sh`: fake AWS credentials, Moto endpoint, table
`kiosk-local`, branch `demo`.

API docs: `http://localhost:8000/docs`.

If port 3000 is busy:

```bash
cd apps/web
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000 pnpm exec next dev -p 3006
```

## Environment variables

Copy `.env.example` to `.env` for local use. Never commit `.env` or provider secrets.

| Variable | Default | Used by | Purpose |
| --- | --- | --- | --- |
| `APP_ENV` | `local` | API | `local`, `test`, `dev`, `prod`; enables fakes and local seeding |
| `AWS_REGION` | `ap-southeast-1` | API/infra | Region |
| `AWS_ENDPOINT_URL_DYNAMODB` | unset | API | Moto endpoint locally |
| `KIOSK_TABLE_NAME` | `kiosk-local` | API | DynamoDB table name |
| `BRANCH_ID` | `demo` | API/UI | Branch scope |
| `MENU_DATA_PATH` | `backend/data/menu.json` | API | Seed/catalog source |
| `BUSINESS_TIMEZONE` | `Asia/Manila` | API | Business date and schedules |
| `DATABASE_URL` | `postgres://localhost:5432/kiosk` | Conventional | PostgreSQL connection |
| `ORDER_TOKEN_SECRET` | dev value | Conventional | Order status link signing |
| `AUTH_SECRET` | dev value | Both | Staff session signing |
| `AUTH_REQUIRED` | `false` | Both | `true` rejects header-only actor roles for manager paths |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8000` | Web | Python API base |
| `PAYMONGO_*` | empty | API | Live QR target |
| `SEMAPHORE_*` | empty | API | Live SMS target |
| `GOOGLE_TTS_API_KEY` | empty | target | Production voice target |

`backend/src/kiosk/config.py` is the source of truth for API settings.

## Order lifecycle and money rules

```text
placed → preparing → ready → served → completed
   └────────────── cancelled ──────────────┘
```

Payment status: `unpaid → paid → refunded` or `voided`.

| Event | From | Roles | Notes |
| --- | --- | --- | --- |
| `start_preparing` | placed | cashier, kitchen, manager | must be paid unless pay-later |
| `mark_ready` | preparing | kitchen, manager | |
| `mark_served` | ready | cashier, manager | |
| `complete` | served | cashier, manager, system | |
| `cancel` | placed/preparing/ready | cashier, manager | reason required |
| `pay` | active order | cashier, manager, system | records tenders |
| `refund` | paid | manager, system | |
| `void` | unpaid/paid | manager | |

Every transition uses `expectedVersion` optimistic concurrency and writes an audit entry. Order
creation requires an `Idempotency-Key`; repeating it returns the same order.

`PriceBreakdown` carries currency, subtotal, vatable sale, exempt sale, zero-rated sale, VAT,
discount, total and priced lines, all in centavos.

- Standard prices are VAT-inclusive; VAT is extracted from the subtotal.
- Senior/PWD removes VAT on eligible lines, then applies 20% off the net.
- Discount eligibility is per item; the catalog enrichment excludes kids' meals and alcohol-like
  items.
- Orders store the priced line snapshot so later menu edits cannot rewrite history.
- Business date, order numbers and schedules use `Asia/Manila`.

## API reference

Conventional paths start with `/api`; serverless paths start with `/v1`. Bodies use camelCase.

### Menu and admin

| Area | Endpoints |
| --- | --- |
| Menu | `GET /menu`, `GET /menu/items/:id`, `GET /menu/search?q=` |
| Items | `POST /menu/items`, `PATCH /menu/items/:id`, `DELETE /menu/items/:id` |
| Modifier groups | `PATCH /menu/option-groups/:id` |

### Cart and orders

| Area | Endpoints |
| --- | --- |
| Sessions | `POST /sessions` |
| Cart | `GET /sessions/:id/cart`, `POST/PATCH/DELETE .../cart/lines`, `DELETE .../cart` |
| Orders | `POST /orders`, `GET /orders` (staff queue), `GET /orders/:id?token=` |
| Lifecycle | `POST /orders/:id/transitions` |
| Discount | `POST /orders/:id/discount` |
| Payments | `POST /orders/:id/payments`, `POST /orders/:id/payments/qr`, `POST .../qr/simulate` |

### Operations and manager

| Area | Endpoints |
| --- | --- |
| Board | `GET /board` |
| Realtime | `GET /events` (SSE) |
| Reports | `GET /reports/daily` |
| Shifts | `GET /shifts/current`, `POST /shifts/open`, `POST /shifts/close`, `GET /shifts/current/summary`, `GET /shifts/:id/summary` |
| Audit | `GET /audit` |
| Auth | `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` |
| Staff | `GET/POST /staff`, `PATCH /staff/:email` |
| Agent | `POST /agent/chat` |

Common headers:

| Header | Purpose |
| --- | --- |
| `X-Actor-Role` | Demo actor role: `cashier`, `kitchen`, `manager` |
| `X-Actor-Id` | Actor id written to audit entries |
| `Idempotency-Key` | Required on order creation |
| `Cookie: kiosk_staff` | Signed staff session; overrides the actor header |

Example:

```bash
SID=$(curl -s -X POST http://localhost:8000/v1/sessions | jq -r .sessionId)
curl -s -X POST "http://localhost:8000/v1/sessions/$SID/cart/lines" \
  -H 'Content-Type: application/json' -d '{"itemId":"yumburger","quantity":2}'
curl -s -X POST http://localhost:8000/v1/orders \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: demo-1' \
  -d "{\"sessionId\":\"$SID\",\"orderType\":\"dine-in\"}"
```

## Authentication and roles

Local auth is a signed HMAC cookie (`kiosk_staff`, HttpOnly, SameSite=Lax, 12 hours). Passwords use
`scrypt`; hashes never leave the server.

- Seed manager: `manager@jollibee.test / manager123`
- Seed cashier: `cashier@jollibee.test / cashier123`
- New accounts: `/admin/staff`.

`AUTH_REQUIRED=false` locally keeps the `X-Actor-Role` header working for demo scripts. Set
`AUTH_REQUIRED=true` in deployed environments; manager paths then require the cookie and ignore the
header. The serverless middleware maps the cookie to actor headers so route checks are unchanged.

Cognito and hosted UI are the production target; not built.

## Real-time

- Conventional: `pg_notify('kiosk_events', …)` on order changes; SSE at `/api/events` subscribes
  with `LISTEN` and filters by branch.
- Serverless: in-process event bus feeding `/v1/events`; single-process only.
- POS, kitchen and board subscribe through `@kiosk/realtime`; polling is the fallback.

Production AWS uses AppSync Events. The local serverless stream is a demo, not multi-instance.

## Agent and voice

The kiosk uses a voice-only overlay: tap the mic, speak, and review the parsed items with images.
**Looks good** auto-confirms with a 5-second circular countdown, **Edit order** applies the parsed
items and opens the cart for manual changes, and **Retry** records again. There is no text input in this overlay. `/chat` remains a
full chat page in both tracks.

- `POST /agent/chat` accepts `{sessionId, message, confirm?, orderId?}`.
- Taglish preprocessing handles Filipino numbers, aliases, notes and filler words.
- Ambiguous items return clarification options instead of guessing.
- Off-menu items return suggestions.
- Checkout requires an explicit confirm turn; the order source is `agent`.
- The current agent uses default modifiers only and has no long-term memory.

Production target: Strands/Claude on AgentCore Runtime with Gateway/MCP tools and Memory. The local
deterministic planner is the credential-free stand-in.

`@kiosk/voice` wraps browser SpeechRecognition and speechSynthesis. `/chat` has a Speak button and a
"Speak replies aloud" toggle; typing remains the fallback. Production targets are Transcribe
streaming `tl-PH` and Polly/Google TTS.

## Evals

### Text

```bash
cd backend && uv run python ../evals/run_text_evals.py
```

60 cases in `evals/text/cases.jsonl`; metrics: cart exact match, clarification recall/precision,
task success; gates 90% each; results in `evals/results/latest.json`.

| Metric | Result |
| --- | ---: |
| Cart exact match | 100% |
| Clarification recall | 100% |
| Clarification precision | 100% |
| Task success | 96.7% |

### Voice

```bash
cd backend && uv run python ../evals/run_voice_evals.py
```

14 simulated ASR cases in `evals/voice/manifest.jsonl`; metrics: mean WER, cart match,
clarification recall; results in `evals/results/voice-latest.json`.

| Metric | Result |
| --- | ---: |
| Mean WER (simulated) | 13.7% |
| Cart exact match | 100% |
| Clarification recall | 100% |

These are deterministic local baselines, not live-model or recorded-audio results.

## Offline POS

The shared POS keeps a `localStorage` queue when the API is unreachable.

- Transitions and payments apply optimistically.
- A banner shows offline state and queued count.
- `online` or **Retry now** replays actions in order.
- Conflicting actions are listed for staff review instead of retried silently.
- Multiple actions on the same order can conflict; the UI surfaces it.

## Testing and quality gates

| Gate | Command | Current |
| --- | --- | --- |
| Backend lint | `cd backend && uv run ruff check .` | clean, complexity ≤ 5 |
| Backend types | `cd backend && uv run mypy src` | clean |
| Backend function length | `uv run python scripts/check_function_length.py src` | clean, ≤ 100 lines |
| Backend tests | `cd backend && uv run pytest` | 135 tests, 93.71% |
| Conventional | `pnpm --filter conventional lint typecheck test coverage` | 40 tests, green |
| Web | `pnpm --filter web lint typecheck test coverage` | 10 tests, green |
| Builds | `pnpm --filter conventional build`, `pnpm --filter web build` | green |
| E2E | `pnpm exec playwright test` | 10 flows |
| Evals | text + voice runners | gates pass |
| Infra synth | `pnpm --filter infra synth` | green |

### Playwright coverage

`e2e/smoke.spec.ts` covers:

1. Kiosk order and queue number.
2. POS → kitchen → board transition.
3. Staff sign-in.
4. Manager reports, shifts and audit.
5. Phone order → status page.
6. Chat order → confirm → status.
7. POS cash payment → receipt.
8. Admin create/archive menu item.
9. Staff create → role change → password reset → sign in.
10. Kiosk voice preview, Looks good, and same-cart update.

```bash
pnpm --filter conventional db:migrate
pnpm --filter conventional db:seed
pnpm exec playwright install chromium
pnpm exec playwright test
```

Playwright starts the conventional app itself and reuses an existing server locally.

### CI

GitHub Actions runs six jobs: backend, conventional, web, infra, evals and E2E against PostgreSQL.

## Maintenance commands

| Command | What it does |
| --- | --- |
| `make setup` | Install JS and Python dependencies |
| `make dev` | Moto + seed + API + web shell |
| `make seed` | Re-seed the menu |
| `make test` | Backend + web unit tests |
| `make lint` | Ruff, function length, mypy, ESLint |
| `make coverage` | Backend + web coverage |
| `make synth` | CDK synth |
| `make conventional-setup` | Create DB, migrate, seed |
| `pnpm --filter conventional db:generate` | Generate a Drizzle migration |
| `pnpm --filter conventional db:migrate` | Apply migrations |
| `pnpm exec playwright test` | Run E2E |

## Deployment

No live deployment is configured yet. Intended profiles:

### Conventional: Vercel + Postgres

- Vercel project rooted at `apps/conventional`.
- `DATABASE_URL`, `ORDER_TOKEN_SECRET`, `AUTH_SECRET`, `AUTH_REQUIRED=true`.
- Run migrations before traffic.

### Serverless: Amplify + API Gateway/Lambda + DynamoDB

- Amplify Hosting for `apps/web`.
- API Gateway + Lambda for `backend` via Mangum.
- DynamoDB, EventBridge, AppSync and Cognito from CDK.
- AgentCore for the agent; Transcribe/Polly for voice.
- S3 for assets/audio; CloudWatch for observability.

The old Vercel project is still rooted at the repository root, so its preview check fails. See
[`docs/runbooks/vercel.md`](docs/runbooks/vercel.md).

## Security notes

- Money, discounts and VAT are server-computed; the client cannot submit prices.
- Order creation is idempotent; transitions use optimistic versions.
- Staff sessions are signed HttpOnly cookies; passwords use scrypt.
- `AUTH_REQUIRED` must be `true` in production; the header path is demo-only.
- Order status links use signed order tokens, not staff credentials.
- Provider credentials stay in the deployment secret store; never commit `.env`.
- Local SMS, QR and payment adapters are fakes.
- Jollibee branding and menu imagery are used at the owner's request for a private demo; this
  project is not affiliated with or endorsed by Jollibee Foods Corporation.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Port 8000/8001/3000/3005 in use | Stop the old process or use another port |
| API 404 for menu | `make seed` |
| API code changes not applied | Restart the API if started without reload |
| `uv: command not found` | Install uv, then `make setup` |
| Next build fails on `.next/types` | Stop `next dev`; `rm -rf apps/<app>/.next` |
| Conventional seed FK error | Re-run `db:seed`; it clears carts first |
| Schema changed, app errors | `db:generate` then `db:migrate` |
| Manager actions 403 | Sign in at `/login`, or keep `AUTH_REQUIRED=false` locally |
| Playwright browser missing | `pnpm exec playwright install chromium` |
| E2E cannot find staff | Run `db:seed` before `playwright test` |
| Serverless stream misses updates | One process only; restart the API after code changes |
| Kiosk images blank | External menu image URLs may be slow; wait for load or replace via admin |

## Known limitations

- Configurable promo/discount rules and admin-defined combos are not built.
- No category create/reorder, menu draft/publish/rollback or image upload.
- Single `demo` branch; no multi-branch UI.
- No table map/QR generation; the table id is passed in the URL.
- No add-items-after-placement or partial refunds.
- Browser print only; no ESC/POS bridge.
- No branch opening hours/holidays (per-item schedules exist).
- Agent has no modifier selection, corrections, memory or payment.
- Serverless SSE is single-process; AppSync Events is the production target.
- No Cognito, live PayMongo/SMS, Transcribe/Polly, AgentCore/MCP or CloudWatch stack yet.
- Shift expected cash subtracts all refunds from cash even when the refund was digital.
- Scheduled items still appear on the menu; only add-to-cart is blocked.
- Admin-created items start at `station=counter` with empty aliases until enrichment.
- No load test, cost report, accessibility audit, visual regression or serverless-track E2E.
- ADRs are still template-only; learn notes cover phase 0/1.

## Further documentation

- [Product plan and acceptance criteria](PLAN.md)
- [Live backlog](TODO.md)
- [Architecture](docs/architecture.md)
- [Local runbook](docs/runbooks/local.md)
- [Vercel root fix](docs/runbooks/vercel.md)
- [v1 audit](docs/audit-v1.md)
- [Learn notes](docs/learn/README.md)
- [ADR index](docs/adr/README.md)
- [Eval results](evals/results/)

## History

The v1 OpenAI implementation is preserved at tag **`v1-openai`**. The v2 rebuild keeps the Jollibee
menu and visual direction, adds autonomous cash/POS/kitchen/admin flows, and implements the same
product twice to compare the conventional and serverless architectures.
