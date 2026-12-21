# Phase 0 — Foundations

**Goal:** make the repo safe to build in. The domain comes next; this phase is about the seams.

No quiz for phase 0. The first quiz is at the end of phase 1, after the state machine and pricing exist.

---

## What is now in the repo

```text
apps/web/        Next.js shell with all six routes and a testable UI primitive
backend/         Python 3.12 package, FastAPI app, menu read model, tests
infra/           CDK TypeScript app that synthesizes with no resources yet
evals/           dataset/result layout (runners land in phase 4)
docs/            architecture, ADRs, learn notes, runbooks
scripts/dev.sh   one command to run the local stack
```

Open `PLAN.md` §3 for the full layout and `docs/architecture.md` for the target diagram.

## The key pieces

### 1. One Python package, several Lambda entrypoints

`backend/src/kiosk/` is a normal Python package. `handlers/api.py` is the synchronous HTTP entrypoint.
Later phases add `handlers/events.py`, `handlers/payments.py`, and `handlers/tools.py`, all reusing the
same domain and adapters.

Why not one package per Lambda? Because the domain would be duplicated or shared through a layer, and a
solo project pays the coordination cost without the scaling benefit. The API is a **modular monolith**:
split by router when a route needs different memory, concurrency, or release cadence. This is ADR-0001.

`create_app()` is a factory. Uvicorn imports `app` for local development; API Gateway invokes `handler`
(a Mangum adapter) in AWS. The route code does not know which one is running.

### 2. The boundary between domain and infrastructure

- `backend/src/kiosk/domain/` is pure Python. It must not import boto3, FastAPI, or provider SDKs.
- `backend/src/kiosk/adapters/` owns DynamoDB and, later, PayMongo/SMS/TTS.
- `backend/src/kiosk/api/` parses HTTP, validates with Pydantic, calls a domain service, and maps errors.
- `backend/src/kiosk/handlers/` is the Lambda/uvicorn seam.

The menu models in `domain/menu/models.py` use Pydantic aliases so Python sees `snake_case` while the
API and the recovered JSON use `camelCase`. One model, two spellings, no hand-written mapping.

### 3. The menu is data, not code

`backend/data/menu.json` is the recovered 105-item dataset. `Catalog.from_file` validates it, derives
aliases, kitchen stations, and discount eligibility, and returns an immutable snapshot.

The API reads the menu from DynamoDB, not from the JSON file. The seed script is the bridge:

```text
menu.json → Catalog → MenuRepository.put_menu → DynamoDB
                                               ↓
                         GET /v1/menu ← MenuRepository.get_menu
```

The repository writes one partition per branch:

```text
PK = BRANCH#demo
  SK = MENU#META
  SK = MENU#CAT#chickenjoy
  SK = MENU#OPT#chicken-type
  SK = MENU#ITEM#1-pc-chickenjoy
```

This is the first slice of the single-table design. The order/cart/payment keys and the four GSIs are in
`PLAN.md` §5 and `adapters/dynamodb/table.py`. Phase 1 adds the repositories and tests for each access
pattern.

### 4. Local AWS without Docker or Java

This machine has no Docker and no JRE, so DynamoDB Local is not available. `moto_server` gives the same
boto3 API for the features we use (table, GSIs, conditions, TTL, streams). `make dev` starts it on
`:8001`, seeds the menu, then starts the API and web.

The contract tests use `moto` in-process. The CDK stack and a real AWS smoke test remain the source of
truth for service behaviour; switching the endpoint is a config change (`AWS_ENDPOINT_URL_DYNAMODB`).

### 5. Quality gates before code

`backend/pyproject.toml` enforces:

- Ruff with `C901` max complexity **5**
- `mypy --strict`
- pytest coverage `--cov-fail-under=90`
- a custom AST check for **≤100 lines per function** (`scripts/check_function_length.py`)

`apps/web` enforces TypeScript strict, ESLint `complexity: 5` and `max-lines-per-function: 100`, and
Vitest coverage thresholds. The CI runs all three jobs on every PR.

The point is not the numbers. The point is that a function that is hard to test usually has too many
reasons to change. The gates make the next phase's "small services" real.

### 6. The web shell is deliberately boring

Six routes exist so links, layouts, and accessibility can be tested before the menu UI arrives. The
`SurfacePage` component is the only shared UI primitive. Phase 2 replaces the placeholders with the
kiosk/phone/POS/KDS/board experiences and adds the design system.

Static export (`output: "export"`) means the web app has no Next server. Every dynamic value comes from
API Gateway or AppSync. This removes a whole class of deployment and security problems; it also means
no server-side secrets and no Next API routes. That is ADR-0006 (phase 2).

---

## Decisions and trade-offs

| Decision | Why | What we give up |
|---|---|---|
| FastAPI + Mangum over Powertools Router | OpenAPI, `TestClient`, Pydantic, uvicorn local e2e | A little cold-start time and an extra adapter |
| One API Lambda for now | Shared domain, one deploy, easy local e2e | A noisy neighbour could affect all routes; split later |
| Moto instead of DynamoDB Local | No Docker/JRE on this machine | Slightly less faithful than the real emulator; AWS smoke test still required |
| Branch-scoped PKs | Tenant isolation and clear access patterns | Menu data is duplicated per branch (small, and publish is a copy) |
| camelCase on the wire, snake_case in Python | Matches the recovered data and JS clients | Pydantic alias config must be consistent |
| Static export | No Next server to secure/scale; cheap on Amplify | No SSR, no Next API routes, query-param routing for dynamic values |
| $1 idle budget | Owner's approved cap | The full stack cannot stay deployed; demos are short, measured windows |

---

## System design talking point: why put the branch in the partition key?

A single-table design lives or dies on its access patterns. The first question is not "what is the PK?"
but "what does the application always know when it asks?" Here, every request is scoped to a branch:
the kiosk is in a branch, the phone QR carries a branch, the POS belongs to a branch, the board shows a
branch. Putting `BRANCH#<id>` in the PK makes the tenant boundary impossible to forget and makes the
common queries single-partition.

The trade-off is that a cross-branch report cannot be one query. That is fine: cross-branch reporting is
a manager feature with a different access pattern (GSI2 by day, or a pre-aggregated report item). If the
demo grew to 50 branches, the status GSI would become the hot spot (`BRANCH#b#STATUS#preparing`); the
fix is an hour shard in the GSI key, not a redesign of the table. That is the kind of thing we will
measure in phase 7, not guess now.

---

## Try it

```bash
make setup
make dev
curl -s localhost:8000/health | jq
curl -s localhost:8000/v1/menu | jq '.items | length'
curl -s 'localhost:8000/v1/menu/search?q=spag' | jq '.[0] | {id, name, aliases}'
```

Expected: 105 items, and the first search result is `jolly-spaghetti` with `spag` in its aliases.

---

## What phase 1 adds

- The cart, pricing, VAT/discount, order state machine and idempotent order creation.
- DynamoDB repositories for every access pattern in the plan.
- EventBridge events from DynamoDB Streams.
- The first real learn doc and quiz.

Do not start phase 2 until the phase 1 quiz is answered and corrected.
