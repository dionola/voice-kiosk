# TODO

## Open items (what is actually left)

- [ ] **PayMongo live settlement.** Needs PayMongo business activation and approval (business info and
  documents; QR Ph / live GCash and Maya settle only after approval). PayMongo and Stripe **test mode already
  work** in the app: set `PAYMENT_PROVIDER` to `paymongo` or `stripe` with `sk_test_` keys (env, or SSM
  parameters under `/kiosk/payments`, see `docs/deploy/aws-demo.md`), and add the webhook endpoint
  `/v1/payments/webhook/<provider>`. The adapters are unit tested against fakes but still need a first run with
  real test keys. Going live then only means swapping in `sk_live_` keys.
- [ ] **Real-device microphone test.** Only synthetic speech has been measured (`docs/QUALITY.md`). Record a
  few real Taglish orders (kiosk speaker/microphone, phone browser, noisy room), add them to the real-audio
  eval and compare. Expect to tune: Transcribe custom vocabulary or language-model hints for menu words
  ("yumburger", "palabok", "chickenjoy"), number words, and a spoken confirm step.
- [ ] Voice accuracy: English orders by US English voices reach 0.80 to 0.85 cart match end to end; synthetic Taglish
  reaches only 0.40 to 0.53 (WER 0.47 to 0.62). No real Filipino speakers tested. Measure `lang=auto` on Taglish before making it the default.
- [ ] Eval cart comparison ignores options, so bundled combo drinks are not scored; compare options too. Make the
  flaky "chickenjoy and a coke" case (asks which chickenjoy) stable.
- [ ] Browser end-to-end tests of the serverless track in CI (today: unit tests plus the manual/weekly live smoke).
- [ ] Unit tests for the POS shell, kitchen display, staff/shift/audit screens and `KioskApp` orchestration.
- [ ] Remaining gaps listed under "Known gaps" in `docs/QUALITY.md` (budget action never triggered for real,
  WAF, DynamoDB PITR).

Deliberately parked: Meta (Messenger/WhatsApp) channels, monitoring dashboards and alarms, backups, a secrets
manager, abuse protection beyond the app-level rate limits, stack renaming.

# Build backlog

## Done

- [x] Audit v1, tag `v1-openai`
- [x] Plan, two-track monorepo, shared contracts/UI
- [x] Server-owned menu, cart, pricing/VAT, order state machine, idempotency
- [x] DynamoDB single table + GSIs + events; conventional Postgres + Drizzle
- [x] Kiosk, phone, POS, kitchen display, public board, admin availability
- [x] Order tracking + digital receipt
- [x] Counter cash/GCash/Maya, split tender, change
- [x] Senior/PWD capture + BIR VAT/discount
- [x] QR Ph demo provider, manager refunds/voids
- [x] Printable 80 mm receipt
- [x] SMS opt-in and ready notification with fake provider
- [x] Local SSE realtime for POS, kitchen, board

## Remaining

### Phase 3 — admin + reports
- [x] Admin: edit menu items (name, price, description, image, availability)
- [x] Admin: create items and archive (soft delete)
- [x] Admin: attach/detach existing modifier groups per item
- [x] Admin: edit modifier group contents (name, required, min/max, options, price deltas)
- [x] Admin: per-item availability schedules (days, time window, overnight)
- [ ] Admin: combo meals
- [x] Admin: audit log viewer (order transitions, manager-only)
- [x] Admin: staff management (create, role change, password reset)
- [ ] Admin: configurable promo/discount rules
- [x] Shifts: open/close, cash count, variance
- [x] Daily sales report (shared UI, both APIs, CSV export)
- [x] X/Z readings and open/close shift totals
- [ ] Thermal ESC/POS bridge

### Phase 4 — agent + evals
- [x] Local deterministic agent runtime (Taglish planner + cart tools)
- [x] Chat UI at `/chat` on both tracks, cart sync, confirm-before-checkout
- [x] Taglish numbers/notes, aliases, clarification, off-menu suggestions
- [x] Text eval dataset (60 cases) + runner + committed results
- [x] CI eval gate on the deterministic runner
- [ ] Strands agent on AgentCore Runtime (blocked: AWS credentials)
- [ ] AgentCore Gateway/MCP wrapper around the tool contract
- [ ] AgentCore Memory for session context
- [ ] Option/modifier selection in the agent + v1 OpenAI baseline

### Phase 5 — voice + evals
- [x] `VoiceApi` with browser STT/TTS local adapter behind the production seam
- [x] Voice UI on `/chat` (Speak button, spoken replies toggle, text fallback)
- [x] Simulated voice dataset (WER + cart match) and runner
- [x] Transcribe streaming `tl-PH`/`en-US` through the API; real-audio eval with synthetic speech (no Polly `fil-PH` voice exists)
- [ ] Recorded real-human audio manifest and WER; CI nightly budget guard

### Phase 6 — auth + offline
- [x] Local staff auth/roles (signed HttpOnly cookie, seeded manager/cashier, AUTH_REQUIRED switch)
- [ ] Cognito user pool + hosted UI in AWS (blocked: deployment)
- [x] Offline POS queue + replay + conflict UI (localStorage)
- [ ] Semaphore/AWS End User Messaging live provider
- [x] PayMongo and Stripe hosted checkout, test mode (webhook, server-side verify, refund)
- [ ] PayMongo live settlement (see Open items)

### Phase 7 — production
- [ ] AppSync Events production adapter
- [ ] Full CDK stacks + Amplify Hosting
- [ ] OIDC deploy workflow + smoke test
- [ ] CloudWatch dashboards, alarms, budgets
- [x] Playwright flows across all six surfaces + admin/auth/chat/staff
- [ ] Playwright visual regression and serverless-track e2e
- [ ] Load test + cost report
- [ ] README demo video, eval results, final ADRs
- [ ] Fix Vercel project Root Directory to `apps/conventional`
