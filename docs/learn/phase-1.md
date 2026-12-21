# Phase 1 — Domain, DynamoDB and the order state machine

**Status:** code complete, tests green. **Quiz at the end. Do not start phase 2 until you answer it and I
correct it.**

Phase 1 turns the v1 prototype's client-trusted blob into a server-owned transaction core:

```text
catalog ──▶ cart (server-owned) ──▶ pricing ──▶ order (immutable snapshot)
                                                   │
                                                   ├─ state machine (status + payment)
                                                   ├─ DynamoDB (single table + GSIs)
                                                   └─ stream event → EventBridge
```

Run it:

```bash
make test
curl -s localhost:8000/health
```

The local smoke test from this phase creates a session, adds `1-pc-chickenjoy`, creates an order twice
with the same `Idempotency-Key`, pays it, starts preparation, and marks it ready.

---

## 1. What was added

| File | Job |
|---|---|
| `backend/src/kiosk/domain/money.py` | Integer-centavo `Money`; no floats |
| `backend/src/kiosk/domain/pricing.py` | Line pricing, 12% VAT, senior/PWD discount |
| `backend/src/kiosk/domain/menu/options.py` | Required/default option validation |
| `backend/src/kiosk/domain/cart/service.py` | Server-owned cart mutations and merges |
| `backend/src/kiosk/domain/orders/models.py` | Order snapshot, enums, priced lines |
| `backend/src/kiosk/domain/orders/state_machine.py` | The only transition validator |
| `backend/src/kiosk/domain/orders/service.py` | Idempotent creation, transitions, tokens |
| `backend/src/kiosk/adapters/dynamodb/*` | Cart/order/counter/audit repositories |
| `backend/src/kiosk/api/routers/cart.py` | `/v1/sessions`, `/v1/sessions/{id}/cart` |
| `backend/src/kiosk/api/routers/orders.py` | `/v1/orders`, status, phase-1 transitions |
| `backend/src/kiosk/domain/events/*` | Stream record → order event mapping |
| `backend/src/kiosk/handlers/events.py` | EventBridge publisher, batches of 10 |

**Not yet in this phase:** CDK stream/DLQ wiring (phase 2 with the realtime stack), Cognito staff auth
(phase 2), payment capture (phase 3), admin editing of menu flags (phase 3).

---

## 2. Money: the BIR example everyone gets wrong

All amounts are integer **centavos**. `Money` rejects floats, negative values, and non-integer
quantities. Conversions use `Decimal` and `ROUND_HALF_UP`.

The senior/PWD rule is **not** "20% off the sticker price". For a VAT-registered restaurant:

```text
gross (VAT-inclusive)        ₱1,120.00
remove 12% VAT               ₱1,000.00   (gross / 1.12)
20% discount on net          ₱  200.00
amount payable               ₱  800.00   (VAT-exempt)
```

Paying ₱896 (20% off ₱1,120) is wrong. `price_lines` implements the right order:
`remove_vat → discount → total`. The receipt fields are stored separately:
`vatable_sale`, `vat_exempt_sale`, `zero_rated_sale`, `vat_amount`, `discount`, `total`.

Group sharing uses the BIR formula: if 4 diners share a ₱1,120 bill and 1 is a senior, the senior's
share is `1120 / 4 = 280` gross → `250` net → `50` discount → `200` payable; the other three pay `840`;
the bill is `1,040`. `Money.split(covers, diners)` does that.

**Trade-off:** only items flagged `discount_eligible` participate. Children's meals are excluded by BIR
guidance; alcohol is excluded. The recovered dataset currently uses a name heuristic; Admin will make
the flag explicit in phase 3. Rounding happens at the total level, not per line, and is covered by tests.

Tests: `tests/unit/test_money.py`, `tests/unit/test_pricing.py`.

---

## 3. Cart: the server owns the truth

The client sends **choices**, never prices:

```json
{ "itemId": "1-pc-chickenjoy", "quantity": 2, "optionIds": ["spicy-chickenjoy"], "notes": "no onions" }
```

`CartService` validates the item, availability, option groups (required, min/max, defaults), merges
identical lines, and writes a versioned cart. The response is priced from the catalog on every read, so
a stale client cannot carry an old price.

The cart item is:

```text
PK = BRANCH#demo#SESSION#<sessionId>
SK = CART
version, lines[], expiresAt (TTL, 2h)
```

Writes use `ConditionExpression: version = :expected`. A concurrent writer gets `409`, not a silent
lost update. The client reloads and retries; phase 6's offline POS will queue mutations with the same
contract.

**Why store only choices?** Because prices, options and availability change. Storing a price in the cart
means a menu update silently charges the wrong amount. The cart stores intent; the order stores the
priced snapshot.

Tests: `tests/unit/test_cart_service.py`, `tests/handlers/test_cart_api.py`.

---

## 4. Order lifecycle: one module, two dimensions

`status` (fulfilment) and `payment_status` (money) are separate because they change independently:
a POS dine-in tab can start cooking before payment; a completed order can be refunded later. A single
enum would create impossible states or force fake transitions.

```text
status:          placed ──▶ preparing ──▶ ready ──▶ served ──▶ completed
                    │           │          │
                    └───────────┴──────────┴──▶ cancelled

payment_status:  unpaid ──▶ paid ──▶ refunded
                    │
                    └──▶ voided
```

`state_machine.apply_event(order, event, actor, reason)` is the only place that validates:

- role (`cashier`, `kitchen`, `manager`, `system`),
- current status,
- payment guard (`start_preparing` needs `paid` unless `pay_later_allowed`),
- cancellation approval (manager if paid or already in the kitchen),
- refund/void rules,
- repeated events are no-ops (a double kitchen bump does not error).

The HTTP layer never writes `status` directly. `OrderService.transition` loads, checks
`expected_version`, applies the event, saves with a version condition, and appends an immutable audit
record. A stale version is `409`; a forbidden transition is `403 INVALID_TRANSITION`.

Tests: `tests/unit/test_state_machine.py` (100% line and branch coverage) and
`tests/unit/test_order_service.py`.

---

## 5. Idempotent order creation (no idempotency table)

Two clients retrying a create must not create two orders. The design:

1. `order_id = "ord_" + sha256(branch + ":" + idempotency_key)[:24]`. Deterministic.
2. `request_hash = sha256(session, orderType, source, tableId, discount)`. No cart contents.
3. If an order with that id exists:
   - same request hash → return the existing order (200 semantics), even though the cart was deleted;
   - different hash → `409`.
4. Otherwise price the cart, allocate an order number, and `PutItem` with
   `attribute_not_exists(PK)`.
5. If two requests race, one put wins; the loser reloads and returns the winner if the hash matches.

Why check the existing order **before** loading the cart? Because a successful order deletes the cart.
A retry after success must return the order, not 404. I found this by writing the retry test first.

**Trade-off:** the hash covers the request inputs, not the cart contents. Reusing the same key in the
same session with a changed cart returns the original order. That is standard idempotency semantics:
the key is the promise, not the payload. If you need "same key must prove the same cart", include a
client-generated cart version or keep an idempotency record. We can add that if a real client needs it.

Order numbers are allocated per branch per business day with a DynamoDB `ADD` counter. A lost race can
waste a number (a gap), never duplicate one. Gaps are acceptable; duplicate queue numbers are not.

---

## 6. DynamoDB keys and access patterns

One table, branch-scoped keys, four GSIs:

| Need | Key |
|---|---|
| Cart | `BRANCH#b#SESSION#s` / `CART` |
| Order by id | `BRANCH#b#ORDER#o` / `ORDER` |
| Active orders | GSI1: `BRANCH#b#STATUS#<status>` / `<createdAt>#<orderId>` |
| Day report | GSI2: `BRANCH#b#DAY#<yyyy-mm-dd>` / `<createdAt>#<orderId>` |
| Session history | GSI3: `SESSION#s` / `<createdAt>#<orderId>` |
| Order by number | GSI4: `BRANCH#b#NUMBER#<date>` / `<number:06d>` |

The order item is a snapshot: priced lines, discount grant (when present), totals, statuses, version,
correlation id, request hash. The audit entries live beside it (`SK = AUDIT#...`). TTL removes carts
after 2 hours and orders/audit after 90 days.

**Trade-off:** per-branch partitions make branch isolation trivial and the common queries single-
partition. Cross-branch reporting needs GSI2 or a pre-aggregated report item. At 50 branches, GSI1's
`STATUS#preparing` partition becomes the hot spot; the fix is an hour shard in the GSI key, not a
redesign. That is a measure-first decision, documented in the plan.

Tests: `tests/contract/test_repositories.py` runs against moto's DynamoDB API (table, GSIs, conditions,
TTL, counters).

---

## 7. Events: stream records to EventBridge

`domain/events/stream.py` parses `NewImage`/`OldImage` with boto3's `TypeDeserializer` and emits:

| Stream change | Event |
|---|---|
| INSERT | `order.placed` |
| status changed | `order.status_changed` |
| payment unpaid → paid | `order.paid` |
| payment paid → refunded | `order.refunded` |
| payment unpaid → voided | `order.voided` |

The event id is `orderId:version:eventType`. That makes consumer deduplication trivial and stable across
at-least-once retries. `handlers/events.py` batches EventBridge entries in groups of 10 (the API limit)
and raises if `FailedEntryCount > 0`, so Lambda retries and the DLQ can capture it.

**Not yet wired:** the CDK subscription from the table stream to this Lambda and the DLQ alarm. That
lands with the real-time stack in phase 2, because the first consumer is the AppSync publisher. The
handler and contract are tested now so the wiring is a small, boring step.

Tests: `tests/handlers/test_events.py`.

---

## 8. Decisions and trade-offs

| Decision | Why | Cost |
|---|---|---|
| Pydantic models for domain snapshots | One validation layer, easy DynamoDB round-trip | Domain depends on Pydantic (acceptable) |
| Integer centavos + `Decimal` for tax | Correctness; no float drift | Slightly more ceremony |
| Deterministic order id from idempotency key | No extra table; retries are safe | Idempotency is scoped to branch + key |
| Separate status and payment status | Real restaurant behaviour | Two fields to reason about |
| Server-owned cart with optimistic version | No lost updates; shared across surfaces | Clients must handle 409 |
| Audit beside the order | One query for the timeline; cheap | More items; TTL needed |
| Phase-1 actor header | Lets us test roles before Cognito | Not deployable as-is; phase 2 replaces it |
| Moto for local DynamoDB | No Docker/JRE | Real AWS smoke test still required |

---

## 9. Interview questions and strong answers

**Q1. Why not trust the client's price?**
Because the client is not the authority. A kiosk in a public lobby can be tampered with; a phone can
replay an old menu. The server stores choices, recomputes from the catalog, and snapshots the priced
lines into the order. The client only displays the result.

**Q2. How do you compute the senior/PWD discount correctly?**
Remove VAT first (`gross / 1.12`), then take 20% of the VAT-exclusive amount. The sale is VAT-exempt, so
VAT is not added back. ₱1,120 becomes ₱800, not ₱896. Group sharing allocates the gross bill by covers
before removing VAT.

**Q3. Why separate `status` and `payment_status`?**
They change independently. A dine-in tab can be preparing while unpaid; a completed order can be
refunded. A single enum creates combinations like "paid but cancelled" that are hard to guard. Two
fields plus one transition module keeps the invariants explicit.

**Q4. How is order creation idempotent without an idempotency table?**
The order id is a deterministic hash of branch + idempotency key. The order stores a request hash. A
retry finds the order by id: same request returns it, different request returns 409. The conditional
put handles the race. The trade-off is that the key is scoped to the branch and the request inputs, not
the exact cart contents.

**Q5. What happens when two kiosks update the same cart?**
The cart has a version. Each write is a conditional put on `version = expected`. The loser gets 409 and
reloads. The client retries with the new version. This is optimistic concurrency; it is cheaper than a
lock and fits short cart operations.

**Q6. Why does the cart not store prices?**
Prices and availability change. A cart stores intent (item, quantity, options, notes); the order stores
the priced snapshot at checkout. If the menu changes between add and checkout, the customer sees the
new price, and the order remains auditable.

**Q7. How do you avoid duplicate queue numbers?**
A DynamoDB `ADD` on a per-branch, per-business-day counter is atomic. Two orders can never get the same
number. A lost race may waste a number (gap), which is harmless. The order number is display data; the
order id is the identity.

**Q8. Why is the event id `orderId:version:eventType`?**
DynamoDB Streams and EventBridge are at-least-once. Consumers need a deterministic dedupe key. The
order version increments on every transition, so `(orderId, version, type)` is unique and stable across
retries.

**Q9. How would you add payments without changing the state machine?**
The payment webhook calls `OrderService.transition(event=PAY)` after verifying signature, amount,
currency and event-id dedupe. The state machine already owns the `unpaid → paid` rule. The webhook is
just another actor (`system`), with a payment record for audit.

**Q10. What would you change at 50 branches?**
Add branch sharding to the hot status GSI (for example `STATUS#preparing#<hour>`), pre-aggregate daily
reports via events instead of querying all orders, and add per-branch rate limits/quotas. The table key
design already isolates tenants; the changes are in access-pattern shape and operational limits.

---

## 10. System design talking point

**"Design the order-number and queue-number system for 50 branches."**

The naive answer is a global counter. It creates a hot partition and couples every branch to one key.
Here each branch/day gets its own counter item and an atomic `ADD`. Numbers are local, human-friendly,
and reset daily; the globally unique identity is the order id. The trade-off is that numbers are not
globally unique, which is fine because the board, receipt and kitchen are branch-scoped. If a branch
needs overflow past 999, format with more digits; if it needs a prefix per order type, add it to the
display field, not the counter. The counter is intentionally not part of the order transaction: a
crash can leave a gap, but never a duplicate. That is the right failure mode for queue numbers.

---

## 11. Quiz

Answer in your own words. I will correct them before phase 2.

1. A ₱560 VAT-inclusive meal is bought by a senior with one ID. What is the total, and why is it not
   ₱448?
2. Why does `OrderService` check for an existing order before loading the cart?
3. What is the difference between `status` and `payment_status`? Give one order that is valid only
   because they are separate.
4. Walk through `POST /v1/orders` twice with the same `Idempotency-Key`. What does the second request
   return, and what would make it return 409 instead?
5. Why is the cart write a conditional put on `version`? What does the client do on 409?
6. Which GSI would you query for the kitchen's "preparing" list, and what is the key prefix?
7. Why does the order snapshot store priced lines instead of item ids only?
8. What does the event id contain, and which failure mode does that protect against?
9. The state machine lets `start_preparing` happen on an unpaid POS dine-in order but not on an unpaid
   kiosk order. Where is that rule implemented, and why not in the HTTP route?
10. At 50 branches, which DynamoDB access pattern becomes hot, and what is the first fix you would try?
11. Where would the payment webhook call into this code, and what must it verify before calling
    `transition(PAY)`?
12. What is still a placeholder in phase 1 that must be replaced before deployment?

When you are ready, send the answers. Phase 2 (kiosk/phone/POS/KDS/board + real-time) waits for the
correction.
