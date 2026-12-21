# PLAN: AWS-native Voice Kiosk & Restaurant Ordering System

**Status:** approved 4 Dec 2026. Phase 0 complete. Phase 1 code complete; quiz pending before phase 2.
**Baseline:** `v1-openai` at `01c11c6` (see `docs/audit-v1.md`).
**Working branch:** `v2-aws-rebuild`.

---

## 0. How we work

This is a learning project first, a demo second, a portfolio piece third. That changes the workflow:

1. **Plan approval.** This document is the contract. Changes to scope get a note here, not a silent drift.
2. **One phase at a time.** At the end of each phase I write `docs/learn/phase-N.md` and a short quiz.
   **I do not start the next phase until you have answered the quiz and I have corrected it.** The quiz is
   how we find the parts you cannot yet defend in an interview.
3. **Readable over clever.** If a module needs a paragraph of explanation to be followable, it is too
   clever. Functions are small because the quality gates force them to be, not because we enjoy it.
4. **Every decision has an ADR.** If the ADR would be boring ("we used JSON for JSON"), it does not get one.
   The interesting ones are listed in §3.
5. **No secrets in chat, code, or logs.** We use `openchamber_secret` / AWS Secrets Manager / GitHub OIDC.
6. **No client-trusted money.** Prices, discounts, taxes, and totals are computed once, on the server.
   This is the non-negotiable rule of the rebuild.

**Definition of "done" for a step:** the acceptance criteria are demonstrably true (a test, a command, a
screenshot, or a deployed check), not "the code is written".

---

## 1. Goal and non-goals

### Goal

A deployed, demoable restaurant ordering system with six surfaces sharing one menu, one cart model and
one order lifecycle, plus a Taglish voice agent whose quality is measured rather than asserted.

The demo that must work end to end:

> A customer orders by voice in Taglish on the kiosk. Another scans a QR code and orders from their phone.
> Both orders appear instantly on the POS. Staff edit one and mark both ready. The board updates in real
> time. An SMS goes out. The eval table shows v2 beating the v1 OpenAI baseline.

### Non-goals

- Real payment settlement in production (PayMongo test mode is the demo; live keys are a config change).
- A full inventory system, supplier ordering, or recipe costing.
- Native iOS/Android apps (the phone experience is the mobile web).
- Multi-region active/active. Multi-branch data isolation, yes; multi-region, no.
- Training or fine-tuning a model. We tune prompts, tools, vocabulary, and retrieval.
- The Amazon Connect + Lex stretch phase until phases 1–7 are done.

---

## 2. Locked technical decisions (and why)

These are the defaults I will build unless you veto them. Each becomes an ADR in the phase that implements it.

| # | Decision | Choice | Why | Main alternative considered |
|---|---|---|---|---|
| D1 | Python HTTP framework | **FastAPI + Mangum + AWS Lambda Powertools** | Pydantic v2 at the boundary, OpenAPI for generated TS types, `TestClient` for fast tests, uvicorn for local e2e. Powertools adds structured logs, traces, metrics, idempotency. | Powertools `APIGatewayRestResolver` (more Lambda-native, weaker local DX); API Gateway HTTP API instead of REST (cheaper, but the prompt asks for REST and we want usage plans/WAF) |
| D2 | Lambda shape | **One modular `api` Lambda + separate `events`, `payments`, `tools` Lambdas; AgentCore runtime is its own container** | Low traffic, one deployable for all synchronous routes, shared domain. Keeps cold starts and deploys simple. Split by router only if a route needs different memory/concurrency. | One Lambda per endpoint (many deploys, duplicated wiring); one giant Lambda including the agent (bad cold start, bad isolation) |
| D3 | Frontend delivery | **Next.js static export on Amplify Hosting** | All data comes from API Gateway/AppSync. No Next server to secure, scale, or pay for. `output: 'export'` with query-param routes. | Next.js SSR on Amplify compute (more moving parts, no benefit here) |
| D4 | Real-time | **AppSync Events** | Managed fan-out, no connection table, channels + wildcards, Cognito/API key/Lambda auth, publish from Lambda, cheaper operationally. | API Gateway WebSocket (own connection table, `@connections` fan-out, 2-hour connections) — compared in ADR-0004 |
| D5 | Database | **One DynamoDB table, branch-scoped keys, 4 GSIs, Streams** | Single-table access patterns are the interview centrepiece; branch prefix gives tenant isolation; Streams is the outbox. | Separate tables per entity (simpler locally, weaker story); Aurora Serverless (overkill, cold starts, cost) |
| D6 | Money | **Integer centavos + `Decimal` for tax math** | Floats and VAT do not mix. One `Money` value object. | `Decimal` everywhere (slower, more ceremony); float (wrong) |
| D7 | Order model | **`status` and `payment_status` are separate; one transition module guards both** | Payment and fulfilment change independently (pay at counter after the kitchen starts; refund after completion). A single enum creates impossible states. | One 7-value enum (the naive reading of the prompt) |
| D8 | Auth | **Cognito user pool, groups `cashier`/`kitchen`/`manager`; public surfaces use API keys + usage plans + WAF + app-level rate limits; order status uses a signed token** | Roles map to routes; public kiosk/phone/board cannot use Cognito logins. Defence in depth: API Gateway authorizer + domain role check. | Custom JWT auth (more code, no hosted UI); IAM auth for browsers (bad fit) |
| D9 | Region | **`ap-southeast-1` (Singapore)** | Lowest latency to PH; AgentCore Runtime/Memory/Gateway, Transcribe, DynamoDB, API Gateway, Cognito, SMS all available. Claude Haiku 4.5 is available through a global inference profile. | `us-east-1` (more service breadth, higher latency); multi-region (complexity) |
| D10 | TTS | **`TtsProvider` interface; Google Cloud TTS `fil-PH` for Filipino, Amazon Polly for English; cached** | Polly has no Filipino/Tagalog voice (verified Dec 2026). Google has `fil-PH` Standard/WaveNet/Neural2. Keeping Polly for English preserves the AWS-native story where it is strong. | Polly with an English voice reading Taglish (bad UX); ElevenLabs (quality, cost/privacy trade-off); browser `speechSynthesis` (inconsistent voices) |
| D11 | SMS | **`SmsProvider`; Semaphore for the demo, AWS End User Messaging SMS for production after PH sender-ID registration** | AWS requires a registered PH sender ID with carrier LOAs/business docs; that blocks a demo. Semaphore is PH-local and fast to onboard. The interface makes the production swap a config change. | AWS only (registration delay); Twilio (higher cost, PH sender registration too) |
| D12 | Agent | **Strands Agents on AgentCore Runtime; Claude on Bedrock; AgentCore Memory; AgentCore Gateway MCP tools** | Exactly the requested architecture; Runtime handles isolation/scaling; Memory handles conversation; Gateway gives a real MCP boundary and a second-consumer story. | Local tools only (loses the Gateway lesson); LangGraph (not AWS-native) |
| D13 | Agent model | **Claude Haiku 4.5 via global inference profile, configurable** | Fast/cheap enough for tool loops; available from `ap-southeast-1`. Revisit Haiku 5.5 when its profile is confirmed in the account. | Sonnet (better reasoning, 3× cost); Nova (cheaper, weaker Taglish/tool use) |
| D14 | Frontend state | **TanStack Query for server state; Zustand for UI state; server cart is the only cart** | Cache invalidation, optimistic updates, retries. No duplicated money math. | Redux (ceremony); React context only (prop drilling) |
| D15 | API types | **Generate TypeScript from the committed OpenAPI schema** | The contract cannot drift silently. Backend is the source of truth. | Hand-written types (drift); tRPC (does not fit Python) |
| D16 | Testing | **Pytest + Hypothesis for domain, DynamoDB Local contract tests, Vitest/Testing Library for web, Playwright for the six-surface flows, live eval runners** | Unit tests are fast; contract tests catch DynamoDB mistakes; e2e proves the demo; evals prove the agent. | Mocked DynamoDB only (misses key/GSI bugs); no e2e (demo breaks) |

### Approved decisions (4 Dec 2026)

| # | Decision | Answer |
|---|---|---|
| U1 | **Brand** | **Keep Jollibee branding and images.** Mitigation: copy images out of hotlinked URLs into the app/S3 so the demo cannot break; retain the audit's trademark-risk note. |
| U2 | **Monthly AWS budget cap** | **US$1 as the idle cap.** This is below the cost of an always-on AgentCore/Bedrock/Transcribe stack. Development stays local with fakes; the real stack is deployed in short, budgeted demo windows and torn down afterwards. The first deploy will show the measured hourly cost before you raise the cap. |
| U3 | **Accounts** | **None yet.** Build `FakePayMongo`, `FakeSms`, `FakeTts`, and `FakeTranscribe` first; wire live providers when keys exist. |
| U4 | **Menu data** | **Reuse the recovered 105-item dataset**, labelled "demo prices" and editable in Admin. |
| U5 | **PR workflow** | **One PR per phase.** Each PR includes the phase's learn doc and quiz. |

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Clients
    K[Kiosk /kiosk]
    P[Phone /order]
    POS[POS /pos]
    KDS[Kitchen /kitchen]
    B[Board /board]
    A[Admin /admin]
  end

  H[Amplify Hosting<br/>Next.js static export]

  subgraph Edge
    WAF[AWS WAF + usage plans]
    REST[API Gateway REST]
    EV[AppSync Events]
  end

  subgraph Compute
    API[Lambda api<br/>FastAPI + Mangum]
    PAY[Lambda payments<br/>PayMongo webhook]
    STR[Lambda order_stream]
    PUB[Lambda event_publisher]
    SMS[Lambda sms_sender]
    TOOLS[Lambda agent_tools]
  end

  subgraph AI
    RT[AgentCore Runtime<br/>Strands + Claude]
    MEM[AgentCore Memory]
    GW[AgentCore Gateway<br/>MCP]
    TR[Transcribe streaming]
    TTS[TTS providers<br/>Polly / Google]
  end

  DDB[(DynamoDB single table<br/>+ Streams)]
  EB[EventBridge bus]
  COG[Cognito]
  S3[S3 assets / audio / receipts]

  K & P & POS & KDS & B --> H
  H --> WAF --> REST
  H -. WSS .-> EV
  REST --> API
  REST --> PAY
  REST --> TR
  REST --> TTS
  POS & KDS & A --> COG
  API --> DDB
  API --> S3
  DDB --> STR --> EB
  EB --> PUB --> EV
  EB --> SMS
  API -. chat .-> RT
  RT --> MEM
  RT --> GW --> TOOLS --> DDB
  SMS --> SEM[Semaphore / AWS End User Messaging]
  PAY --> PM[PayMongo]
```

### Why this shape

- **The browser never talks to DynamoDB or Bedrock.** It talks to API Gateway/AppSync and Amplify Auth.
  All authority is server-side.
- **DynamoDB Streams is the outbox.** Every order write emits a stream record; a small Lambda maps it to a
  domain event on EventBridge. EventBridge fans out to real-time, SMS, and metrics without the order
  handler knowing about any of them.
- **AppSync Events owns fan-out.** The API does not maintain WebSocket connections.
- **The agent is outside the request path.** A chat turn calls AgentCore Runtime; tool calls go through
  Gateway to a Lambda that uses the same domain services as the REST API. The agent cannot bypass the
  state machine or pricing.
- **One `branchId` everywhere.** Keys, events, receipts, reports, and auth claims all carry it.

### Repository layout

```text
apps/web/                 Next.js 15, React 19, Tailwind, static export
  app/{kiosk,order,pos,kitchen,board,admin}/
  components/{ui,kiosk,pos,kitchen,board,admin}/
  lib/{api,queries,i18n,auth,offline,realtime}/
  e2e/

backend/                  Python 3.12 package `kiosk`
  src/kiosk/
    domain/               menu, cart, pricing, orders/state_machine, payments, discounts, receipts, reports
    adapters/             dynamodb, paymongo, semaphore, tts, transcribe, s3, clock, ids
    handlers/             api.py, tools.py, events.py, payments.py
    api/                  routers, deps, errors, schemas (Pydantic)
    events/               event envelope, publisher, consumers
    config.py
  tests/                  unit, contract (DynamoDB Local), handler, property
  pyproject.toml

services/agent/           Strands app, Dockerfile, AgentCore entrypoint, tools client
infra/                    CDK TypeScript stacks + tests
evals/                    datasets, runners, baselines, results
docs/                     architecture.md, adr/, learn/, runbooks/
scripts/                  build_lambdas.py, check_function_length.py, seed_local.py
```

### Runtime and region notes

- Primary region: `ap-southeast-1`. AgentCore Runtime, Memory, and Gateway are available there.
- Claude Haiku 4.5 is profile-only in Singapore. Use a global inference profile
  (`global.anthropic.claude-haiku-4-5-...`), which may route inference outside Singapore. Document this
  in ADR-0010; if data residency becomes a requirement, switch to a model/endpoint with in-region
  inference and accept a different quality/cost point.
- PayMongo and Semaphore are external HTTPS APIs. Their secrets live in Secrets Manager.
- Amplify Hosting is used for the static site; the app region and backend region may differ. Keep the
  frontend config explicit.

---

## 4. Domain model

### 4.1 Order lifecycle

`status` (fulfilment) and `payment_status` (money) are separate. Both are guarded by one module:
`backend/src/kiosk/domain/orders/state_machine.py`.

```text
status:
  placed ──▶ preparing ──▶ ready ──▶ served ──▶ completed
     │           │           │
     └───────────┴───────────┴──▶ cancelled (role + approval rules)

payment_status:
  unpaid ──▶ paid ──▶ refunded
     │
     └──▶ voided
```

Rules:

| Transition | Allowed from | Who | Extra guard |
|---|---|---|---|
| `placed → preparing` | `placed` | cashier, kitchen, manager | Paid, **or** order type/tab allows pay-later (POS dine-in) |
| `preparing → ready` | `preparing` | kitchen, manager | Station items all bumped (or manager override) |
| `ready → served` | `ready` | cashier, manager | — |
| `served → completed` | `served` | cashier, manager | Auto-complete after 30 min is a scheduled job, not a client action |
| `placed → cancelled` | `placed` | cashier, manager | If paid, manager + refund record |
| `preparing/ready → cancelled` | `preparing`, `ready` | manager | Reason required; refund if paid |
| `unpaid → paid` | `unpaid` | cashier, manager, payment webhook | Tender sum == total; webhook amount/currency match |
| `paid → refunded` | `paid` | manager | Full/partial refund record; audit |
| `unpaid → voided` | `unpaid` | manager | Reason required |

There is no `paid → cancelled` shortcut. Cancel first (with refund), then the order is cancelled.

**Invariants:** no transition skips a required state; no money changes on a cancelled order except
refunds; every transition writes an audit event; every transition is idempotent by `(orderId, eventId,
expectedVersion)`.

### 4.2 Money, VAT, and the senior/PWD discount

- All amounts are integer **centavos**. `Money` rejects floats.
- Menu prices are **VAT-inclusive** (Philippine retail convention).
- Non-discounted order: `net = round(gross / 1.12)`, `VAT = gross - net`, `total = gross`.
- Senior/PWD order: `net = round(gross / 1.12)`, `discount = round(net × 0.20)`, `VAT = 0`,
  `total = net - discount`. The VAT-exempt sale is `net` (BIR RMC 38-2012).
- Worked example: a ₱1,120 meal → net ₱1,000, discount ₱200, total ₱800. **Not ₱896.**
- Only items flagged `discount_eligible` participate. Children's meals are excluded by BIR guidance;
  alcohol is excluded. The flag is per item, editable in Admin.
- If a table has 4 diners and 1 senior, the discount applies to the senior's share:
  `eligible_gross = gross × covers / diners`, then strip VAT and apply 20%. Multiple senior IDs are
  supported; the same person cannot stack senior + PWD.
- Receipts show VATable sale, VAT-exempt sale, zero-rated sale, VAT, discount, total, tender, change,
  and the ID number/name. The Z-reading reconciles them.
- Rounding is `ROUND_HALF_UP` at the total level, documented and tested against the BIR examples.

### 4.3 Idempotency and order numbers

- Every mutating public request accepts `Idempotency-Key`. The key + request hash is stored with TTL.
  Same key + same hash → same response; same key + different hash → `409`.
- Order creation writes with `attribute_not_exists(PK)`. Duplicate submissions cannot create two orders.
- Order numbers are allocated per branch per business day with an atomic DynamoDB `ADD` on a counter.
  Format `#001`…`#999`, then `#1000`. The number is the queue number on the board and receipt.
- Payment webhooks dedupe on PayMongo event `id`; consumers dedupe on `eventId`.
- Every order has a `correlationId` that flows through logs, events, AgentCore traces, and the receipt.

### 4.4 Key entities

| Entity | Fields (essentials) |
|---|---|
| Branch | `branchId`, name, address, TIN, timezone, currency, `requirePrepayment`, payment config |
| Category | `categoryId`, name, image, sequence, availability |
| Menu item | `itemId`, categoryId, name, aliases[], description, priceCentavos, image, `optionGroupIds`, `components`, `station`, `discountEligible`, `availability`, `soldOutUntil`, `version` |
| Option group | `groupId`, name, `minSelect`, `maxSelect`, `required`, `defaultOptionId`, options[{id,name,priceDelta}] |
| Cart | `sessionId`, branchId, `lines[]`, `version`, `expiresAt` |
| Order | `orderId`, `orderNumber`, branchId, `status`, `paymentStatus`, `orderType`, `tableId`, `customerTokenHash`, lines snapshot, price breakdown, discount grant, tenders, timestamps, `version`, `correlationId` |
| Payment | `paymentId`, orderId, provider, providerRef, amount, status, tenders, raw event id |
| Audit event | `eventId`, actor, action, entity, before/after, reason, timestamp |
| Shift | `shiftId`, openedBy, openedAt, openingCash, closedAt, countedCash, variance, `zNumber` |
| Idempotency | key hash, request hash, response, expiresAt |
| Counter | branchId, businessDate, order/Z counters |

---

## 5. DynamoDB single-table design

**Table:** `KioskTable` (on-demand, PITR in prod, TTL on `expiresAt`).

| Entity | PK | SK | GSI1 (feed*) | GSI2 (day/report) | GSI3 (customer) | GSI4 (number) |
|---|---|---|---|---|---|---|
| Branch | `BRANCH#<b>` | `CONFIG` | — | — | — | — |
| Category | `BRANCH#<b>` | `MENU#CAT#<id>` | — | — | — | — |
| Item | `BRANCH#<b>` | `MENU#ITEM#<id>` | — | — | — | — |
| Option group | `BRANCH#<b>` | `MENU#OPT#<id>` | — | — | — | — |
| Menu version | `BRANCH#<b>` | `MENU#VERSION` | — | — | — | — |
| Cart | `BRANCH#<b>#SESSION#<s>` | `CART` | — | — | — | — |
| Order | `BRANCH#<b>#ORDER#<o>` | `ORDER` | `BRANCH#<b>#STATUS#<s>` / `<createdAt>#<o>` | `BRANCH#<b>#DAY#<date>` / `<createdAt>#<o>` | `CUSTOMER#<hash>` / `<createdAt>#<o>` | `BRANCH#<b>#NUMBER#<date>` / `<number>` |
| Payment | `BRANCH#<b>#ORDER#<o>` | `PAYMENT#<p>` | — | — | — | — |
| Audit | `BRANCH#<b>#ORDER#<o>` | `AUDIT#<ts>#<e>` | `BRANCH#<b>#AUDIT#<date>` / `<ts>` | — | — | — |
| Shift | `BRANCH#<b>` | `SHIFT#<id>` | — | — | — | — |
| Idempotency | `IDEMPOTENCY#<key>` | `RESULT` | — | — | — | — |
| Counter | `BRANCH#<b>#COUNTER#<date>` | `ORDER` / `Z` | — | — | — | — |

\* GSI1 is overloaded: order status and branch audit feeds use disjoint key prefixes
(`BRANCH#<b>#STATUS#…` and `BRANCH#<b>#AUDIT#…`). This is deliberate, not an accident.

**Access patterns**

1. Menu for branch → Query `PK=BRANCH#<b>`, `SK begins_with MENU#`.
2. Item detail → GetItem `BRANCH#<b>`, `MENU#ITEM#<id>`.
3. Cart by session → GetItem `BRANCH#<b>#SESSION#<s>`, `CART`.
4. Order by id → GetItem `BRANCH#<b>#ORDER#<o>`, `ORDER` (branch comes from the token/route).
5. Active orders for POS/KDS → Query GSI1 `PK=BRANCH#<b>#STATUS#<status>` sorted by time.
6. Orders for a day (reports) → Query GSI2 `PK=BRANCH#<b>#DAY#<date>`.
7. Customer order history → Query GSI3 `PK=CUSTOMER#<hash>`.
8. Order by number (board lookup) → Query GSI4 `PK=BRANCH#<b>#NUMBER#<date>`, `SK=<number>`.
9. Audit for an order → Query `PK=BRANCH#<b>#ORDER#<o>`, `SK begins_with AUDIT#`.
10. Current shift → Query `PK=BRANCH#<b>`, `SK begins_with SHIFT#` sorted, or a `SHIFT#CURRENT` pointer.
11. Idempotency → GetItem `IDEMPOTENCY#<key>`, `RESULT`.

**Rules:** no `Scan` in application code (a CI grep/test enforces it). All writes go through repository
interfaces. Writes that change state use `ConditionExpression` on `version` (optimistic concurrency).
GSI writes are derived from the item (single writer). Hot-partition note: the status GSI is per branch
per status; at 50 branches and high volume, add an hour shard to the status key. Documented in
ADR-0002, not implemented until load testing says it matters.

---

## 6. Eventing and real-time

### 6.1 Event envelope

```json
{
  "eventId": "01J...",
  "eventType": "order.status_changed",
  "occurredAt": "2026-12-04T05:12:33.123Z",
  "correlationId": "ord_01J...",
  "branchId": "demo",
  "orderId": "01J...",
  "orderNumber": "042",
  "previousStatus": "preparing",
  "status": "ready",
  "paymentStatus": "paid",
  "version": 4
}
```

Event types: `order.placed`, `order.paid`, `order.status_changed`, `order.cancelled`, `order.refunded`,
`menu.published`, `shift.closed`, `payment.succeeded`, `payment.failed`, `sms.requested`.

DynamoDB Streams → `order_stream` Lambda → EventBridge bus `kiosk-events`. Why the extra hop:
filtering per consumer, replay/archive, multiple subscribers (real-time, SMS, metrics), and the order
handler stays ignorant of them. At-least-once is accepted; every consumer dedupes on `eventId`.

### 6.2 AppSync Events (recommended over API Gateway WebSocket)

Channels:

| Channel | Who subscribes | Auth |
|---|---|---|
| `board/<branchId>` | Board, anyone | API key (read-only) |
| `orders/<branchId>/<orderId>` | Phone/kiosk status page | Signed order token via Lambda authorizer |
| `staff/<branchId>` | POS, KDS, Admin | Cognito |
| `staff/<branchId>/<station>` | KDS station | Cognito |

Publish from the `event_publisher` Lambda (invoked by EventBridge) using IAM. Clients subscribe first,
then fetch a snapshot (`GET /board`, `GET /orders/{id}`) and apply events with a higher `version`. This
closes the subscribe/fetch gap and handles reconnects. Backoff + resubscribe + snapshot refetch.

The ADR compares: connection ownership, auth, fan-out, pricing, connection limits, reconnect
semantics, client libraries, and operational burden. Expected recommendation: AppSync Events.

---

## 7. Agent design

### 7.1 Tools (AgentCore Gateway, MCP)

| Tool | Input | Output / guardrail |
|---|---|---|
| `get_menu` | `category_id?` | Categories/items with ids, names, availability, option groups; prices from catalog |
| `search_menu` | `query`, `limit?` | Scored candidates with aliases; `ambiguous: true` when close |
| `add_item` | `item_id`, `quantity`, `option_ids?`, `notes?` | Validated line + cart totals; rejects off-menu/unavailable/invalid options |
| `update_item` | `line_id`, `quantity?`, `option_ids?`, `notes?` | Re-validates and reprices |
| `remove_item` | `line_id` | Cart totals |
| `view_cart` | — | Lines, totals, warnings, next-step suggestion |
| `checkout` | `order_type`, `customer_name?`, `phone?`, `discount?`, `confirm` | Creates an order only when `confirm=true`; returns number + payment options; idempotency key injected |
| `get_order_status` | `order_id?` | Status, payment, queue position/ETA |

**Session and branch are never model inputs.** The runtime injects them into the MCP call (header +
Gateway interceptor); the tool Lambda rejects missing/mismatched sessions. The model cannot choose a
price, a discount, a branch, or another customer's cart.

### 7.2 Guardrails

- Only menu items returned by tools, only option ids from those items, only prices from tool results.
- No mutation without a validated session/cart; no checkout without explicit confirmation.
- Ambiguous item → clarifying question with 2–3 options, never a guess.
- Off-menu/ unavailable → explain and suggest alternatives; do not silently substitute.
- Discounts only through the discount tool/service (senior/PWD ID captured by the UI/POS, not the model).
- Prompt injection: treat customer text as data; tools ignore instructions embedded in it; no secrets in
  the prompt; optional Bedrock Guardrails for phone chat (cost decision in ADR).
- Memory: conversation only; no raw phone/ID numbers; redact PII before storing; TTL.

### 7.3 Prompt and Taglish

- System prompt is versioned (`prompts/order_agent_v1.md`) and cached (Bedrock prompt cache).
- Mirror the customer's language (English/Tagalog/Taglish); keep confirmations short.
- Deterministic pre-processing (`domain/nlp/taglish.py`): Filipino numbers (`dalawang` → 2), menu aliases
  (`chickenjoy`, `spag`, `yumburger`), modifiers (`walang sibuyas`, `extra rice`, `malaki`), and common
  spelling variants. The normalised text is passed to the model with the original; tests cover it.
- Few-shot examples focus on clarification and confirmation, not on memorising the menu.
- Menu aliases live in the catalog, so the UI, search, and agent share one source of truth.

### 7.4 Agent evals (the core)

Dataset (`evals/text/cases.jsonl`), one case per line:

```json
{
  "id": "taglish-014",
  "utterance": "dalawang chickenjoy tapos isang spag, walang sibuyas sa chicken",
  "initial_cart": [],
  "expected": {
    "mutations": [
      {"tool": "add_item", "args": {"item_id": "1-pc-chickenjoy", "quantity": 2, "option_ids": ["regular-chickenjoy"]}},
      {"tool": "add_item", "args": {"item_id": "jolly-spaghetti", "quantity": 1}}
    ],
    "final_cart": [
      {"item_id": "1-pc-chickenjoy", "quantity": 2, "option_ids": ["regular-chickenjoy"], "notes": "no onions"},
      {"item_id": "jolly-spaghetti", "quantity": 1, "option_ids": []}
    ],
    "clarification": false
  }
}
```

Metrics:

| Metric | Definition | Gate |
|---|---|---|
| Cart exact match | Canonical cart (item, qty, options, notes) equals expected | ≥ 90% |
| Mutation tool F1 | Precision/recall over required mutation calls, ignoring read-only exploration | ≥ 90% |
| Clarification recall | Ambiguous cases where the agent asked instead of guessing | ≥ 90% |
| Clarification precision | Non-ambiguous cases where it unnecessarily asked | ≥ 90% (few false clarifications) |
| Task success | Cart match and no invalid tool call | ≥ 90% |
| Latency / cost | p50/p95 end-to-end, tokens and USD per order | tracked, budgeted |
| Regression | Change vs last `main` result | no drop > 2 points without a note |

- Run 60+ text cases across simple/quantity/modifier/ambiguous/off-menu/edit/checkout/code-switching.
- The v1 baseline runner uses `lib/openai.ts` + `lib/ai-cart.ts` with the same menu and canonical cart.
  Commit a frozen baseline result; document model/date/cost.
- CI: run on changes under `services/agent`, `backend/src/kiosk/domain/agent`, `backend/src/kiosk/handlers/tools.py`,
  `prompts/`, or `evals/text/`. Use a protected workflow with OIDC and a budget; fork PRs run the
  deterministic tests, not live Bedrock. Nightly runs on `main`.
- Results: `evals/results/<date>-<sha>.json` + `evals/results/summary.md`; README table and chart.

### 7.5 Voice evals

- `evals/voice/manifest.json` references 20+ recorded Taglish utterances (16 kHz mono WAV/M4A), reference
  transcript, expected cart, speaker/device.
- Metrics: WER per utterance (normalised), cart exact match, clarification rate, STT latency, end-to-end
  latency, cost.
- Compare: `tl-PH` vs `en-US` vs `IdentifyLanguage(tl-PH,en-US)` vs `IdentifyMultipleLanguages` (PCM only,
  no custom language models or redaction); with/without custom vocabulary. The winner is decided by the
  data, not by preference.
- The user records the audio; I provide a recording script, file naming, and a local checker.

---

## 8. Voice pipeline

```text
Push-to-talk (MediaRecorder)
  → 16 kHz mono PCM (WebAudio)
  → POST /v1/voice/transcribe (max 15 s)
  → Transcribe streaming (tl-PH, vocabulary)
  → transcript
  → agent turn (text)
  → reply text
  → TtsProvider.synthesize (Google fil-PH / Polly en)
  → cached audio URL
  → play, captions, replay, mute
```

Why server-side streaming first: IAM credentials never reach the browser, the vocabulary is controlled,
and audio stays in AWS. The trade-off is one extra hop and no word-by-word captions. Phase 5 can add a
presigned Transcribe WebSocket for live captions if the eval shows it matters. Touch ordering never
depends on voice; any failure falls back to text/touch with a clear message.

TTS providers:

| Provider | Language | Engine | Notes |
|---|---|---|---|
| Amazon Polly | English | Neural/Generative | AWS-native; no Filipino voice |
| Google Cloud TTS | Filipino (`fil-PH`) | Standard/WaveNet/Neural2 | Recommended for Taglish confirmations |
| FakeTts | — | — | Deterministic audio fixture for tests/CI |

`TtsProvider` interface: `synthesize(text, locale, voice?) -> AudioRef`, `supports(locale)`, `estimate_cost(chars)`.
Cache key = hash(provider, voice, text, format). Cache in S3 with lifecycle.

---

## 9. Surface behaviour (acceptance-level)

### Kiosk

- Touch: categories, item detail, option groups, notes, cart, dine-in/take-out, upsell, payment, queue number.
- Optional voice: push-to-talk, transcript shown, agent reply spoken, text fallback. Only enabled on the
  physical kiosk config (`voiceEnabled`), not on every browser.
- Idle: attract screen after 60 s, warning at 50 s, reset at 90 s (configurable). Cart/session cleared.
- Accessibility: large-text mode (root scale), high contrast, 44 px targets, focus rings, ARIA live
  regions, reduced motion. EN/FIL toggle. No colour-only status.
- No client-side price arithmetic; display exactly what the API returns.

### Phone

- QR at table/counter → `/order?branch=...&table=...&t=<signed>`.
- Same menu/cart/order API as kiosk. Mobile-first, thumb-reachable, no hover-only controls.
- Optional text chat with the agent; order status page with live updates; digital receipt; SMS opt-in.
- Signed order token, no order enumeration.

### POS

- Staff login (Cognito). Manual order (walk-in/phone), search, edit, cancel with approval, mark paid
  (cash/e-wallet/split), sold-out toggle, statuses, reprint.
- Offline queue (phase 6): create/edit actions queue in IndexedDB, replay with idempotency keys, visible
  offline/sync state, conflicts surfaced, never silently lose an order.
- Keyboard shortcuts for a real counter; large touch targets; receipt print.

### Kitchen display

- Staff-only queue, grouped by station, oldest first, timers from `placedAt`/`preparingAt`, colour at
  5/10/15 min, bump to ready with undo window, station filter, sound on new order (mutable).
- Real-time; reconnect with snapshot. No prices or customer PII on the KDS.

### Board

- Public screen: "Preparing" and "Ready to serve" order numbers, large type, auto-refresh, reconnect
  indicator, no names/phones/amounts.
- Real-time < 2 s; snapshot on load; handles 100+ numbers without layout break.

### Admin

- Menu: categories, items, images (presigned S3 upload), option groups/modifiers, combos, availability
  schedules (breakfast-only), sold-out, publish/draft with validation.
- Discounts: promo rules + senior/PWD policy; staff; branches; reports; audit log.
- Manager-only; every mutation audited.

---

## 10. Payments, discounts, receipts, reports

### Payments

- `PaymentProvider` interface: `create_intent`, `attach`, `refund`, `verify_webhook`.
- Counter: cash, e-wallet (manually confirmed), split tender; sum must equal total; change recorded.
- PayMongo QR Ph: Payment Intent (`qrph`), Payment Method, attach, QR image, expiry (30 min default).
  Webhook verifies `Paymongo-Signature`, dedupes event id, checks amount/currency/intent, marks paid once.
  `qrph.expired` closes the attempt and offers retry. Test mode for the demo; `FakePayMongo` for local/e2e.
- Refunds/voids: manager approval; PayMongo refund for QR Ph; cash refund record; audit; receipt reprint.

### Receipts

- Immutable receipt snapshot on the order: business name/TIN, branch, OR/invoice number, date, cashier,
  items/options/notes, VAT breakdown, discount/ID, tenders, change.
- Digital receipt: signed token page on the phone (expiry, no login).
- Thermal: browser print with 80 mm CSS for the demo; `ReceiptPrinter` interface for ESC/POS later. The
  acceptance criterion is "prints a correct receipt from the POS", via browser print.

### Reports and shifts

- X reading: current shift snapshot, no reset. Z reading: close shift, totals by payment/item/category,
  discounts, voids/refunds, cash count, variance, sequential Z number, immutable record.
- Open/close shift with opening cash and counted cash; variance visible; manager-only close.
- CSV export; daily sales dashboard. For 50 branches, pre-aggregate per branch/day via events (phase 7).

---

## 11. Security and abuse

| Threat | Control |
|---|---|
| Client forges prices/orders | Server-side catalog/pricing; no price fields accepted; state machine |
| Order enumeration on phone | Signed order token (HMAC, short expiry); rate limits |
| Public kiosk abuse | API keys + usage plans + WAF rate rules + per-session limits |
| Staff role escalation | Cognito groups + API Gateway authorizer + domain role checks; manager approval recorded |
| Payment webhook forgery | PayMongo signature verification; amount/currency/intent check; event dedupe |
| Prompt injection via chat | Tools validate everything; no secrets in prompt; optional Guardrails; rate limit |
| PII leakage | Redact phone/ID in logs and Memory; DynamoDB encryption; least-privilege IAM; short retention |
| Offline replay | Idempotency keys + expected version; server rejects stale conflicts |
| SMS abuse | Opt-in consent, one SMS per order, per-phone/day cap, provider rate limits |
| Secret leakage | Secrets Manager; GitHub OIDC; no secrets in Amplify env; `gitleaks` in CI |

Rate limits: public menu/cart/order per IP + session; chat/voice per session + global daily budget; POS
per user. WAF rate-based rule in front. The agent has a kill switch (SSM flag) and a daily token budget.

---

## 12. CI and quality gates

### Python

- `ruff check` (PEP 8, import order, bugbear, security, `C901` max-complexity **5**, line length 100).
- `ruff format --check`.
- `mypy --strict`.
- `pytest --cov=kiosk --cov-fail-under=90`.
- `scripts/check_function_length.py` (AST; ≤100 non-blank, non-comment lines per function).
- `bandit` / `pip-audit`.
- Contract tests against DynamoDB Local; handler tests with API Gateway events; property tests for money
  and the state machine.

### TypeScript

- `tsc --noEmit` (strict).
- ESLint: `complexity: ["error", 5]`, `max-lines-per-function: ["error", 100]`, `max-depth`,
  `max-params`, `jsx-a11y`.
- Prettier check.
- Vitest + Testing Library, coverage thresholds **90% lines/statements** for `lib/` and `components/`.
- Playwright e2e for the six-surface flows.
- `npm audit` / `gitleaks`.

### Infra

- `cdk synth` + `vitest` for stack assertions; `cdk-nag` (AWS Solutions) with documented suppressions.
- No wildcard IAM in prod; no `*` resource except where the service requires it.

### CI jobs

| Job | Trigger | What it proves |
|---|---|---|
| `web` | every PR | lint, types, unit, coverage, build |
| `backend` | every PR | lint, types, unit, contract, coverage, function limits |
| `infra` | every PR | synth + assertions + nag |
| `e2e` | every PR | six-surface demo against local stack |
| `evals-text` | agent/tool/prompt/eval paths + nightly | quality gates, results artifact |
| `evals-voice` | voice paths + manual/nightly | WER/cart metrics, budget guard |
| `deploy` | `main`, manual approval for prod | CDK + Amplify + smoke test |

Every PR gets a summary comment with coverage, complexity violations, eval deltas, and the e2e video
(Playwright trace/screenshot) when it fails.

---

## 13. Phases

Each phase ends with a learn doc and a quiz. No next-phase code until the quiz is answered and corrected.

### Phase 0 — Foundations and guardrails (0.5–1 day)

**Why:** the audit is done; before writing domain code we need a repo that enforces the standards and a
local stack that runs the demo.

| Step | Work | Acceptance criteria |
|---|---|---|
| 0.1 | Monorepo restructure (`apps/web`, `backend`, `services/agent`, `infra`, `evals`, `docs`, `scripts`), `Makefile`, `.env.example`, `uv` + `pnpm` | Fresh clone → `make setup` installs everything; `make test` runs; no secret needed |
| 0.2 | Local stack: `moto_server` DynamoDB emulator (no Docker/JRE on this machine), seed script, API on `:8000`, web on `:3000`, health endpoints | `make dev` starts all; `GET /health` 200; seeded menu returns 105 items; `make seed` is idempotent |
| 0.3 | CI skeleton + pre-commit + coverage/complexity/function-length gates | A deliberate type error, complexity violation, or <90% coverage fails CI; the clean skeleton passes in <10 min |
| 0.4 | Docs skeleton: `architecture.md` (Mermaid), ADR template, `learn/README.md`, runbook template | README links resolve; ADR template is used by phase 1 |
| 0.5 | CDK app skeleton (no deploy), budget config placeholder, `.nvmrc`/`.python-version` | `cdk synth` succeeds; budget/alarm scaffolding is testable; no AWS credentials required for synth |

**Learn doc:** no quiz yet; a short "how the repo is wired" walkthrough.

### Phase 1 — Audit + menu/order backend + DynamoDB + state machine (4–6 days)

**Why:** the transaction core. If this is wrong, every surface inherits the bug.

| Step | Work | Acceptance criteria |
|---|---|---|
| 1.1 | Recover and normalise the menu dataset; add aliases, stations, availability, `discountEligible`, version; seed DynamoDB | 105 items / 11 categories / 5 option groups validate against Pydantic; aliases for top 30 items; `make seed` populates a fresh table; menu API returns the full catalog |
| 1.2 | Single table + repositories (menu, cart, order, payment, audit, shift, idempotency, counter) + GSIs + Streams | Contract tests against DynamoDB Local; every access pattern in §5 has a test; no `Scan` in app code; optimistic version conflict returns 409 |
| 1.3 | `Money`, pricing, VAT, senior/PWD discount, rounding | BIR example (₱1,120 → ₱800) passes; VAT breakdown is exact; property tests reject negative/float; 100% branch coverage on pricing |
| 1.4 | Server-owned cart: add/update/remove/clear, merge, option validation, availability, reprice on read | Identical lines merge; invalid options/unavailable items rejected; concurrent updates do not corrupt; cart totals always server-computed |
| 1.5 | Order state machine, guards, roles, cancellation/void, order number counter, idempotent creation | Transition matrix test; 100% branch coverage; Hypothesis finds no invalid state; same idempotency key → same order; different payload → 409; order numbers unique per branch/day |
| 1.6 | REST API: menu, sessions, cart, orders, health; Pydantic schemas; error envelope; request ID; CORS; rate limits; OpenAPI | OpenAPI committed; generated TS types compile; 400/404/409/422 tested; public endpoints rate-limited; `GET /health` returns version/commit |
| 1.7 | DynamoDB Streams → EventBridge: `order_stream` handler, event envelope, mapping, batching; CDK stream subscription/DLQ alarm wired with the realtime stack in phase 2 | Handler maps INSERT/MODIFY to `order.placed` / `order.status_changed` / `order.paid` / `order.refunded` / `order.voided`; event id dedupes; batching test passes; local integration test passes |
| 1.8 | Tests, coverage, docs; `docs/learn/phase-1.md` + quiz | ≥90% line coverage; ruff/mypy/limits clean; learn doc has walkthrough, decisions, 8–10 interview Q&A, 50-branch talking point, quiz |

**Demo at the end of phase 1:** `curl` creates an order from a seeded cart, twice with the same key,
gets the same order; invalid transitions are rejected; the BIR pricing test is shown.

**ADRs:** 0001 API shape, 0002 single-table design, 0003 order lifecycle, 0004 money/VAT/discount.

### Phase 2 — Kiosk, phone, POS, KDS, board + real-time (5–7 days)

| Step | Work | Acceptance criteria |
|---|---|---|
| 2.1 | Web foundation: routes, design tokens, generated API client, TanStack Query, i18n, error boundaries, a11y primitives | All six routes render; axe has no critical violations; typed client from OpenAPI; mobile + kiosk layouts |
| 2.2 | Kiosk touch ordering: menu, customizer, cart, dine-in/take-out, upsell, payment stub, queue number, idle attract/reset, large text, EN/FIL | A full kiosk order is created via the API; idle reset clears the session; large text and language toggles persist; no client price math |
| 2.3 | Phone ordering: QR entry, mobile menu/cart, order status, signed token, optional chat placeholder | QR opens the same menu with branch/table; order appears in the staff feed; status page updates; token prevents enumeration |
| 2.4 | POS: Cognito login, manual order, search, edit/cancel with approval, mark paid, sold-out toggle, statuses, audit | Cashier can create/edit; cancel after payment requires manager; sold-out item disappears from kiosk/phone; audit row exists |
| 2.5 | KDS: station grouping, timers, bump, role guard, sound | Kitchen sees incoming orders by station; timer counts from placed; bump → ready updates board; no prices/PII |
| 2.6 | Board: public, preparing/ready numbers, reconnect indicator, large type | Board updates <2 s; reconnect refetches snapshot; 100 numbers render without break; no PII |
| 2.7 | Real-time: ADR (AppSync Events vs API GW WebSocket), AppSync Event API, channels/auth, publisher Lambda, client hook; wire the DynamoDB stream to `order_stream` with a DLQ/alarm | Two browsers see the same update; snapshot+subscribe has no gap; backoff/reconnect tested; auth rejects wrong channel; a failed stream batch lands in the DLQ and alarms |
| 2.8 | Playwright e2e: kiosk → POS → KDS ready → board; phone → board; offline/reconnect | E2E passes in CI with video/trace on failure; <3 min |
| 2.9 | Learn doc + quiz | Walkthrough of real-time fan-out; decisions/trade-offs; interview Q&A; quiz |

**Demo at the end of phase 2:** the prompt's core demo, minus payments/SMS/agent.

**ADRs:** 0005 real-time choice, 0006 static export, 0007 auth model.

### Phase 3 — Payments, senior/PWD, receipts, admin, reports (5–7 days)

| Step | Work | Acceptance criteria |
|---|---|---|
| 3.1 | Payment domain + counter tender (cash/e-wallet/split), change, paid transition | Tender sum must equal total; split works; cash change correct; unpaid order cannot be marked paid twice |
| 3.2 | PayMongo QR Ph: intent/method/attach, QR display, webhook signature/dedupe/amount check, expiry/retry, `FakePayMongo` | Test-mode QR marks the order paid exactly once; replayed webhook is ignored; wrong amount/signature rejected; expiry offers retry |
| 3.3 | Senior/PWD ID capture, eligibility flags, VAT exemption, group covers, receipt snapshot, digital receipt, browser print | BIR example passes; receipt shows VATable/VAT-exempt/VAT/discount/total/ID; reprint identical; digital token expires |
| 3.4 | Admin menu: categories/items/images/options/combos/schedules/sold-out, draft/publish, validation, cache invalidation | Published item appears on kiosk/phone without deploy; invalid menu rejected; sold-out and breakfast schedule behave; image upload constrained |
| 3.5 | Shifts, X/Z readings, sales/discounts/voids reports, CSV, audit log viewer | Z totals reconcile with orders; cash variance visible; CSV matches dashboard; every admin mutation has an audit row |
| 3.6 | Learn doc + quiz | Payment/VAT walkthrough, decisions, interview Q&A, quiz |

**Demo:** pay at counter and QR Ph (test), senior discount receipt, manager void/refund, Z reading.

**ADRs:** 0008 payments, 0009 VAT/discount, 0010 receipts/shifts.

### Phase 4 — Agent on AgentCore (text) + evals (5–7 days)

| Step | Work | Acceptance criteria |
|---|---|---|
| 4.1 | AgentCore Runtime container: Strands, Claude, Memory session manager, config, local run | Local agent answers a text order; deployed runtime responds; Memory persists a session; model/timeout configurable |
| 4.2 | AgentCore Gateway + `agent_tools` Lambda: 8 MCP tools, schemas, session/branch injection, structured errors | MCP inspector lists tools; each tool works; missing/mismatched session rejected; no price parameter exists |
| 4.3 | Chat UI on kiosk/phone; cart sync; confirm-before-checkout; clarification; Taglish normalization | Agent adds/edits/removes; cart UI matches; checkout needs explicit confirm; off-menu/ambiguous handled; no client price authority |
| 4.4 | Text eval dataset (60+ cases), runner, metrics, v1 baseline, results format | Runner produces cart match/tool F1/clarification/latency/cost; v1 and v2 results committed; README table |
| 4.5 | CI eval workflow + regression gate + result history | Eval runs on agent/tool/prompt changes; fails below thresholds; nightly main run; result artifact + PR comment |
| 4.6 | Learn doc + quiz | Agent/Gateway/Memory/evals walkthrough; decisions; interview Q&A; quiz |

**Demo:** text order in Taglish, ambiguous item clarification, confirm checkout, eval table vs v1.

**ADRs:** 0011 agent architecture, 0012 tool contract, 0013 eval methodology.

### Phase 5 — Voice (Transcribe + TTS) + voice evals (4–6 days)

| Step | Work | Acceptance criteria |
|---|---|---|
| 5.1 | `TtsProvider` + Polly/Google/Fake; ADR; cache; cost estimate | `supports('fil')` true for Google, false for Polly; cached audio reused; CI uses Fake; cost per 1k chars documented |
| 5.2 | Transcribe streaming: PCM upload, `tl-PH`, vocabulary, language comparison, limits | 10 Taglish clips transcribe; custom vocabulary improves menu terms; timeouts/errors fall back; PII redaction |
| 5.3 | Voice UI: mic states, transcript, playback, replay, mute, captions, fallback | Voice order completes end-to-end; touch still works if mic denied/offline; no stuck recording; accessible |
| 5.4 | Voice eval dataset + runner (WER, cart match, latency), tuning loop | 20+ utterances produce WER and cart match; results show the chosen config; tuning documented |
| 5.5 | CI: cached/unit voice tests, live eval job with budget guard | Unit CI never calls AWS; live job is manual/nightly; cost cap enforced |
| 5.6 | Learn doc + quiz | Voice walkthrough, decisions, interview Q&A, quiz |

**Demo:** a Taglish voice order on the kiosk with spoken confirmation, plus the WER/cart table.

**ADRs:** 0014 TTS provider, 0015 STT/vocabulary, 0016 voice UX.

### Phase 6 — SMS, staff auth/roles, offline POS (4–5 days)

| Step | Work | Acceptance criteria |
|---|---|---|
| 6.1 | `SmsProvider` + Semaphore/AWS EUMS/Fake; consent capture; E.164 normalization; templates; delivery status | Fake SMS called in e2e; opt-in stored; one SMS per ready order; STOP/opt-out handled; invalid numbers rejected |
| 6.2 | Cognito hardening: groups, branch assignment, MFA optional, token refresh, route guards, staff admin | Cashier cannot void; kitchen cannot discount; manager can; expired token refreshes; unauthorized routes 403 |
| 6.3 | Offline POS: IndexedDB queue, optimistic UI, idempotency keys, replay, conflict UI, offline banner | Airplane mode: create/edit order; reconnect syncs exactly once; conflict shown; no duplicate orders |
| 6.4 | `OrderReady` → SMS rule; idempotency; rate limit; board + SMS together | Marking ready sends one SMS with the order number; replay does not resend; per-phone/day cap |
| 6.5 | Learn doc + quiz | Auth/offline/SMS walkthrough, decisions, interview Q&A, quiz |

**ADRs:** 0017 SMS provider, 0018 offline sync, 0019 authorization model.

### Phase 7 — Polish, deploy, observability (3–5 days)

| Step | Work | Acceptance criteria |
|---|---|---|
| 7.1 | Complete CDK stacks: data, API, realtime, agent, web, observability; environments | `cdk deploy` to dev succeeds; resources tagged; data retention/policies documented |
| 7.2 | Amplify Hosting + custom domain + env config; GitHub OIDC deploy; smoke test; rollback | Push to main deploys web + infra; smoke test orders and checks board; rollback documented |
| 7.3 | CloudWatch dashboards/alarms, AgentCore observability, X-Ray, budget alarms, kill switch | Dashboard shows orders/latency/errors/agent cost; alarms fire in a drill; budget alarm tested |
| 7.4 | README: demo video/GIF, architecture, six surfaces, eval before/after, ADRs, local setup, cost | A reviewer can run it and understand every decision; eval numbers reproducible |
| 7.5 | Security/load/cost review: WAF, IAM, secrets, PII, k6/Artillery, cost estimate | Rate limits hold; no wildcard IAM; PII redacted; load test result + cost per 1k orders |
| 7.6 | Learn doc + final quiz | Full-system walkthrough, 50-branch scaling, interview pack |

### Phase 8 — Stretch

Amazon Connect + Lex phone ordering using the same agent/tools. Only after phases 1–7 are green.

---

## 14. Definition of done

- The end-to-end demo in §1 runs on the deployed environment.
- Six surfaces share one menu, one cart model, one order lifecycle; no duplicated price math.
- State machine and money modules have 100% branch coverage and property tests.
- ≥90% line coverage; complexity ≤5; ≤100 lines per function; Ruff/mypy/tsc/ESLint clean.
- Playwright e2e green, including offline/reconnect and SMS stub.
- Text and voice eval results are committed, with v2 measurably better than v1 on cart match and
  tool-call accuracy, and a documented tuning story.
- CI/CD green; OIDC deploys; budget alarms; dashboards; runbook.
- README, architecture diagram, ADRs, and learn docs are readable by a reviewer who was not in the room.
- You can explain every decision in §2 and §3 without notes.

---

## 15. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Scope is large; phases 2–5 are the long pole | Deliver the demo path first (kiosk → POS → KDS → board), then payments, then agent, then voice. Each phase is independently demoable. |
| AWS service limits/availability (AgentCore, Claude profile, Transcribe tl-PH, PH SMS) | Phase 0 smoke test per service; fallbacks behind interfaces; region documented. |
| LLM nondeterminism breaks CI | Temperature 0/low, deterministic validation, eval thresholds with a 2-point tolerance, replay/fake for unit CI, live eval protected. |
| Voice recordings/PH accents are hard | Small, honest dataset; WER per utterance; vocabulary tuning; touch/text always available. |
| PayMongo/Semaphore account delays | Fake providers + test mode; live keys are a config change; SMS fallback to stub. |
| Cost creep | Budget, rate limits, caching, Haiku, eval case cap, kill switch. The approved $1/month is an **idle** cap; always-on AgentCore + Bedrock + Transcribe costs more. Deploy only in measured demo windows until the cap is raised. |
| 90%/complexity gates slow delivery | They are enforced from phase 0; small functions are cheaper to test. If a rule blocks a legitimate case, document an ADR-level exception rather than lowering the gate. |
| Trademark/brand risk | U1: rebrand the public deploy. |

---

## 16. Approved plan and next action

The plan was approved on 4 Dec 2026 with the answers in §2. The immediate actions are:

1. **Phase 0:** repo restructure, local DynamoDB, API/web shells, CI quality gates, docs skeleton, CDK synth.
2. **Phase 1:** menu/order backend, single-table design, state machine, pricing, events, tests, learn doc.
3. Stop at the **phase 1 quiz** and wait for your answers before phase 2.

The US$1 idle cap is respected by keeping the AWS stack off during development. Before any live demo we
will measure the hourly cost, temporarily raise the cap, deploy, demo, and tear down. If that changes,
it is a budget decision, not a technical surprise.

Optional input that helps but does not block: any must-have menu items or flows for the demo (for example
a specific combo, breakfast item, or table layout).
