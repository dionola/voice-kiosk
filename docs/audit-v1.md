# Audit: `v1-openai`

**Commit:** `01c11c6` (`main`, 4 Dec 2026)
**Tag:** `v1-openai` (annotated, pushed to `origin`)
**Branch audited:** `main` (3,457 lines of TS/TSX under `app/`, `components/`, `lib/`, `prisma/`)
**Purpose:** decide what to keep before the AWS-native rebuild.

The short version: **the visual direction is worth keeping, the backend and ordering flow are not.**
v1 is a polished demo shell, not a working ordering system. The kiosk never actually places an order.

---

## 1. What is actually here

| Area | State |
|---|---|
| Menu / cart UI | Working, polished, Jollibee-branded |
| Touch ordering | Partial: adds to cart, never creates an order |
| AI chat | Works as a single-turn tool call; not an agent loop |
| Voice input | Records audio and calls OpenAI transcription |
| Persistence | Prisma + libSQL/Turso (SQLite locally) |
| Auth | None |
| Payments | None |
| Real-time | None |
| Tests | 3 Vitest cases, one file (`lib/ai-cart.test.ts`); 3/3 pass |
| CI / infra / deploy | No CI. `vercel.json` and a stale `amplify.yml` on an unmerged branch only |
| Six target surfaces | 1 partial kiosk; the other five do not exist |

The app is a Next.js 15 / React 19 / Tailwind 3 app. Dependencies are current enough. The problem is
the architecture, not the frontend stack.

---

## 2. Critical defects (fix by replacing, not patching)

### P0.1 The kiosk checkout is fake

`app/(kiosk)/page.tsx:160-165`:

```ts
const handleSelectOrderType = (type: 'dine-in' | 'take-out') => {
  const num = Math.floor(100 + Math.random() * 900).toString()
  setOrderNumber(num)
  setCheckoutStage('completed')
  clearCart()
}
```

No network call. No order is written. The order number is random and disappears on refresh.
Everything the kiosk does after "Checkout" is theatre.

There is a second, orphaned checkout page (`app/checkout/page.tsx`) that does call `POST /api/orders`,
but nothing links to it. It is a leftover from an earlier flow and is not reachable from the kiosk.

**Consequence:** the primary demo path cannot work. This alone invalidates "works like a real
restaurant ordering system."

### P0.2 A fresh clone cannot seed the menu

`prisma/seed.ts:8` reads `jollibee_kiosk_menu.json` from the repo root. That file was deleted in
`ed979b1` ("Clean deployment assets and unused data"). `git log --all -- jollibee_kiosk_menu.json`
shows it existed, but it is not in `main`.

`package.json` has `db:seed` but no `db:migrate`; `prisma/migrations` is gitignored. A fresh clone has
no database, no schema migration, and no menu data. The app compiles, but the first API call returns
an empty menu.

**Good news:** a cleaned, typed menu dataset survives on the unmerged
`origin/claude/funny-fermi-lmg5xj` branch (105 items, 11 categories, 5 option groups, prices in
centavos). We can recover it and treat it as the v2 seed. See §5.

### P0.3 Prices and totals are trusted from the client

- `app/api/orders/route.ts:17-19` sums `item.price * item.quantity` from the request body.
- `app/api/orders/route.ts:28-34` writes the client's `price`, `menuItemId`, and customisations.
- `app/api/cart/route.ts` stores the entire cart JSON as sent, with no validation.
- `app/(kiosk)/page.tsx:173-182`, `app/api/ai/chat/route.ts:72-78`, and `components/kiosk/Cart.tsx`
  each re-implement their own price arithmetic.

A customer (or a buggy client) can set any price. There is no server-side menu validation, no
availability check, no idempotency key, and no order state machine. This is the single most important
thing to fix in the rebuild: **prices and order validity must be decided by the server, once.**

### P0.4 Any caller can read every order

`GET /api/orders` (`app/api/orders/route.ts:62-83`) returns the 50 most recent orders with no auth,
filter, or pagination. `userId` is an optional client-supplied string. This is a data leak and also
useless as a staff order feed.

### P0.5 There is no order lifecycle

`Order.status` is a free-form `String` defaulting to `"pending"` (`prisma/schema.prisma:88`). There is
no transition validation, no payment status, no `branchId`, no audit trail, no order number
allocation, no cancellation/void rules, and no payment record. "Preparing", "ready" and "served" exist
only as words in the schema comment.

---

## 3. Architecture smells (P1)

### 3.1 The "agent" is not an agent

`lib/openai.ts:197` takes only the **first** tool call:

```ts
const toolCall = message.tool_calls?.find(isFunctionToolCall)
```

The tool result is never sent back to the model, so there is no multi-step loop, no verification, and
no ability to recover from a wrong item. There is one coarse tool (`add_to_cart` with an items array).
There is no `checkout` confirmation, no clarification tool, and no price authority. `JSON.parse` on
tool arguments is unguarded (`lib/openai.ts:200`).

The prompt (`lib/openai.ts:129-166`) is 38 lines of brittle rules compensating for the weak tool
design: "IMPORTANT DECOMPOSITION RULE", "DO NOT merge", "Do NOT invent names". That is a smell. A
good tool contract makes most of those rules unnecessary.

`temperature: 0.7` (`lib/openai.ts:182`) is also wrong for a transactional ordering agent. Use a low
temperature and deterministic validation.

### 3.2 Fuzzy matching can silently pick the wrong item

`lib/ai-cart.ts:43-53` matches names with bidirectional substring checks:

```ts
menuName === itemName || menuName.includes(itemName) || itemName.includes(menuName)
```

`"chicken"` can match the first chicken item in array order. `"spag"` works by luck. There are no
aliases, no scores, and no ambiguity handling.

Worse, unmatched customisations are invented with `price: 0` (`lib/ai-cart.ts:98-104`). The model can
create an option that does not exist, and the cart will happily price it at zero.

### 3.3 The cart is a client-owned JSON blob

`Cart.items` is a JSON string (`prisma/schema.prisma:118`). The client sends the whole cart on every
change. There is no version, no optimistic concurrency, no merge rule, and no server-side validation.
Two tabs can overwrite each other. The cart cannot be shared across kiosk, phone, and POS, which is a
hard requirement for v2.

### 3.4 Money is a `Float`

`prisma/schema.prisma` uses `Float` for `price` and `total` (lines 33, 61, 89, 105). Floating point
plus VAT plus a 20% senior/PWD discount is a guaranteed rounding bug. v2 uses integer centavos and
one pricing module.

### 3.5 No validation layer

`zod` is in `package.json` but unused in the app (only in `node_modules`). Every route does
`await request.json()` and trusts the shape (`app/api/ai/chat/route.ts:17`, `app/api/cart/route.ts:28`,
`app/api/orders/route.ts:7`). There is no shared error envelope, no request IDs, and no structured
logging beyond `console.error`.

### 3.6 No auth, rate limits, or abuse controls

All API routes are public. The AI routes call a paid model and a paid transcriber with no per-session
or global limit. `POST /api/orders` is unauthenticated. There are no security headers and no CORS
policy. For a kiosk on a public counter, this is not acceptable.

### 3.7 Components are large and state is tangled

`app/(kiosk)/page.tsx` is 267 lines, `ItemCustomizer.tsx` 305, `AIChat.tsx` 262, `KioskOverlays.tsx`
231, `MenuDisplay.tsx` 229. Cart editing is done by array index. Session, cart, toast timers,
checkout stages, and chat state all live in one component. The visual result is good; the state model
is not reusable across six surfaces.

### 3.8 No operational story

No CI, no tests for routes/domain/state transitions, no structured logs, no correlation ID, no
infrastructure as code, no staging/prod separation, no deployment runbook, no cost controls. The
README describes a Vercel/Turso app that is not the target architecture.

---

## 4. Product gap vs the six surfaces

| Surface | v1 state | What v2 needs |
|---|---|---|
| Kiosk | Menu, cart, chat, voice input; **no real order** | Touch ordering, real order create/pay, idle attract/reset, large text, EN/FIL, optional voice |
| Phone (`/order`) | absent | QR entry, same menu/cart, optional text chat, order status, digital receipt |
| POS (`/pos`) | absent | Staff login, manual orders, edit/cancel, mark paid, sold-out, statuses, offline queue |
| Board (`/board`) | absent | Public "preparing"/"ready" numbers, real-time, reconnect |
| Kitchen (`/kitchen`) | absent | Staff-only queue, station grouping, timers, bump to ready |
| Admin (`/admin`) | read-only menu APIs | Categories/items/images/modifiers/combos/schedules, sold-out, discounts, reports |

There are also no payments, no PH senior/PWD discount with VAT exemption, no receipts, no audit log,
no shifts/X-Z reading, no SMS, no multi-branch `branchId`, and no evals.

---

## 5. Keep / recover / drop

### Keep (design and domain ideas, not the implementation)

| Asset | Why |
|---|---|
| Visual language in `app/globals.css`, `tailwind.config.ts`, `MenuDisplay`, `ItemCustomizer`, `Cart`, `KioskOverlays` | The kiosk feels fast and touch-friendly. Reuse the layout, typography, spacing, and interaction patterns. |
| Menu hierarchy: category → item → option group → option | Correct shape for the domain. Keep it; move it to DynamoDB and Pydantic. |
| Cart merge rule and default chicken type from `lib/ai-cart.ts` + its 3 tests | Good behavioural specification. Port the tests to Python. |
| `LoadingImage` skeleton pattern | Small, useful, accessible fallback. |
| `app/icon.svg` / favicon | Useful once rebranded. |

### Recover from unmerged branches

| Asset | Location | Use |
|---|---|---|
| Clean menu dataset (105 items, 11 categories, 5 option groups, centavos) | `origin/claude/funny-fermi-lmg5xj:packages/core/data/menu.json` | v2 seed. Audit prices/availability; images are hotlinked and must be replaced. |
| Raw scraped menu with option templates | same branch: `packages/core/data/menu.source.json` | Provenance for the normalised dataset. |
| Domain rules: per-group prices, required/default options, spicy split, combo de-duplication | same branch: `packages/core/src/menu/normalize.ts` | Reference for the Python menu normaliser. Do not port the TS code wholesale. |
| Amplify build spec | `origin/codex/aws-migration-kiosk:amplify.yml` | Starting point for Amplify Hosting. |
| ADR/architecture drafts | `origin/claude/funny-fermi-lmg5xj:docs/` | Prior art only; the stack (TypeScript backend) is not the target. |

**Do not merge** the `claude/funny-fermi-lmg5xj` branch wholesale. It is a TypeScript Bedrock/Converse
implementation, not the Python + Strands + AgentCore system requested here. Mining it for menu data
and domain rules saves days; adopting its backend would fight the plan.

**Do not merge** `codex/aws-migration-kiosk`. It is a small Amplify checkpoint, not the architecture.

### Drop

- Prisma, libSQL/Turso, SQLite, all migrations.
- Vercel config and the Next.js API routes as a backend.
- OpenAI chat/transcription (`lib/openai.ts`, `/api/ai/*`).
- The client-owned cart JSON and every duplicate price calculation.
- The fake kiosk checkout and the orphaned `/checkout` page.
- `GET /api/orders`.
- Jollibee brand marks and hotlinked menu images in the public deploy (see risk R1).

---

## 6. Risks to settle before phase 1

| ID | Risk | Recommendation |
|---|---|---|
| R1 | Jollibee trademarks and menu images are used in a public portfolio repo; images were hotlinked from `jollibee-menu.com`. | The owner chose to keep Jollibee branding for a private demo. The README carries a non-affiliation notice, images are now vendored locally, and this build should not be presented as an official Jollibee product. |
| R2 | Recovered menu prices are from a Jan 2026 scrape and may be stale. | Treat `menu.json` as seed data, label it "demo prices", and make prices editable in Admin. Do not claim they are current. |
| R3 | Amazon Polly has **no Filipino/Tagalog voice** (verified Dec 2026). | Put TTS behind `TtsProvider`; recommend Google Cloud TTS `fil-PH` (or Azure) for Filipino and Polly for English. ADR in phase 5. |
| R4 | AWS End User Messaging SMS requires PH sender-ID registration (business docs, LOA for Globe/Smart), which can take days/weeks. | `SmsProvider` interface; Semaphore for the demo/PH, AWS End User Messaging for production after registration. ADR in phase 6. |
| R5 | Amazon Transcribe supports `tl-PH` streaming, but code-switching may be better with `IdentifyMultipleLanguages` (`tl-PH` + `en-US`). Multi-language identification requires PCM and cannot be combined with custom language models or redaction; custom vocabulary is a separate feature and needs testing. | Measure both in the voice eval; do not decide by opinion. Phase 5. |
| R6 | AgentCore + Bedrock Claude in `ap-southeast-1`: AgentCore Runtime/Memory/Gateway are available; Claude Haiku 4.5 is profile-only. | Use `ap-southeast-1`; call Claude through a global inference profile (`global.anthropic.claude-haiku-...`). Note data leaves the region for inference; document it. |
| R7 | The 90% coverage / complexity ≤5 / ≤100 lines per function gates are strict. | Enforce mechanically in CI from the first backend PR; keep functions small by design. Do not retrofit. |
| R8 | AWS cost can creep (Bedrock, Transcribe, AgentCore, SMS). | Budget alarms, per-session/global rate limits, AgentCore budget kill switch, cached TTS, test-mode PayMongo. Ask for a monthly cap. |

---

## 7. What I would build instead (one paragraph)

A Next.js static frontend on Amplify Hosting with six routes, talking to a Python REST API on API
Gateway + Lambda (FastAPI + Mangum, Pydantic v2, Powertools). One DynamoDB single table holds
branch-scoped menu, carts, orders, payments, audit, shifts, and idempotency records. A pure-Python
order state machine and pricing module are the only places that decide transitions and money. A
DynamoDB Stream feeds EventBridge, which fans out to AppSync Events for the POS/kitchen/board and to
an SMS Lambda. A Strands agent on AgentCore Runtime uses AgentCore Memory for conversation and
AgentCore Gateway MCP tools for menu/cart/order operations; the cart itself stays in DynamoDB and
prices only ever come from tool results. Evals (text and voice) run in CI and gate prompt/tool
changes. Every surface shares one menu, one cart model, one order lifecycle, and one `branchId`.

This is a rebuild, not a refactor: the v1 API routes, data model, and agent are replaced. The UI
language and the menu dataset are the parts worth carrying forward.

---

## 8. Baseline for the eval comparison

Tag `v1-openai` preserves the exact code. For the README's before/after, we will run the same text
utterance set through:

- **v1:** `lib/openai.ts` + `lib/ai-cart.ts` (OpenAI, single tool call, client-side matching)
- **v2:** Strands agent + Gateway tools (Claude on Bedrock, server-validated cart)

Reported metrics: final-cart exact match, tool-call precision/recall/F1, clarification rate, latency,
and cost per order. The v1 runner will live in `evals/baseline/` and the frozen baseline result will
be committed, because the old model/API may not be reproducible forever. The dataset and the
canonical cart format are shared, so the comparison is fair.

---

## 9. Verdict

**Keep the look. Replace the system.** v1 is a good visual prototype with a broken transaction path.
Trying to evolve it into six surfaces, payments, PH tax handling, real-time, an agent, and evals would
carry forward the client-trusted prices, the missing state machine, and the single-tool "agent". The
rebuild is smaller than the repair.

Proceed to `PLAN.md`, phase 0/1, after approval.
