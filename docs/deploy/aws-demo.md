# AWS demo deployment (cheapest version)

Deployed 2026-12-21 to `ap-southeast-1` as the CloudFormation stack `Dionola-Kiosk`.
Live URL: https://kiosk.dionola.com (kiosk at `/kiosk/`, staff login at `/login/`). The default CloudFront URL
https://d17ylz2z7wbp2f.cloudfront.net serves the same distribution.

## What is deployed

```
browser -> CloudFront -+-> S3 (private, OAC)    static export of apps/web
                       +-> Lambda function URL  FastAPI + Mangum, Python 3.12, arm64, 512 MB   (/v1/*)
                                |-> DynamoDB    single table, on-demand, 4 GSIs, TTL
                                `-> Bedrock     Converse tool use, Amazon Nova 2 Lite
```

One CloudFront origin serves the site and the API, so there is no CORS and the staff cookie is first-party.
A CloudFront Function maps `/kiosk/` to `/kiosk/index.html`. Infra: `infra/lib/kiosk-stack.ts`.

Not used on purpose (each costs money while idle): API Gateway, NAT gateway, Aurora/RDS, Amplify,
AppSync, Cognito, Secrets Manager, WAF.

## Deploy and tear down

```bash
./infra/scripts/build.sh                      # Lambda bundle (infra/dist/api) + apps/web/out
cd infra
export AWS_PROFILE=default AWS_REGION=ap-southeast-1 KIOSK_STACK_NAME=Dionola-Kiosk
export AUTH_SECRET=$(openssl rand -hex 24) ORDER_TOKEN_SECRET=$(openssl rand -hex 24)
npx cdk deploy --require-approval never --outputs-file out.json
# seed the menu once (the script is guarded to local mode, so override for this table only)
cd ../backend && APP_ENV=local KIOSK_TABLE_NAME=<TableName from out.json> uv run python scripts/seed_local.py
```

Keep `AUTH_SECRET` and `ORDER_TOKEN_SECRET` stable across deploys or staff sessions and order links stop working.
Tear down: `npx cdk destroy` (table and bucket are `DESTROY`, nothing to snapshot).

## Custom domain

Optional and off by default. The stack adds a CloudFront alias, attaches an ACM certificate and, if a hosted zone
is given, creates the Route 53 A and AAAA alias records. The certificate must be in `us-east-1` (CloudFront
requirement) and validated beforehand. Pass context flags to `cdk deploy`:

```bash
npx cdk deploy -c domain=kiosk.dionola.com \
  -c certificateArn=arn:aws:acm:us-east-1:<account>:certificate/<id> \
  -c hostedZoneId=<Z...> -c hostedZoneName=dionola.com
```

`domain` and `certificateArn` enable the alias; `hostedZoneId` and `hostedZoneName` (both needed) add the DNS
records and the `CustomUrl` output. Without the zone flags, create the CNAME or alias to the distribution yourself.
Code: `infra/lib/kiosk-stack.ts`.

## Agent

`AGENT_PROVIDER=bedrock` turns on `backend/src/kiosk/domain/agent/llm.py` (the Next.js track has the same
agent in `apps/conventional/lib/api/agent-llm.ts`). Tools: `search_menu`, `add_item`, `update_line`,
`remove_line`, `ask_clarification`, `checkout`. Every call is validated against the menu and options and goes
through the same cart service as the UI. The model never sets a price. If the model call fails the request
falls back to the offline planner. Preview and apply share one model call through a 2 minute plan cache.

Verified on the live stack, twice, with the same result (this was before combo bundling, see "Combo drinks" below):

| Turn | Said | Cart after |
| --- | --- | --- |
| 1 | "Two piece spicy chickenjoy with large pineapple juice" | 2-pc. Chickenjoy (spicy), Pineapple Juice (Large), ₱256.00 |
| 2 | "Actually, let's do the chickenjoy with fries" | 2-pc. Chickenjoy (spicy, Regular Fries), juice removed, ₱209.00 |

Also verified on the live stack: kiosk order placed (queue #001), cashier login, order visible on the POS.

## Combo drinks

A drink ordered together with a main item that has an "Add a Drink" option group is bundled onto the main line at
the cheaper combo price, not added as a separate drink. The prompt asks for it and the server guarantees it
(`backend/src/kiosk/domain/agent/llm.py`): a standalone drink in the same request is folded into a main line of
equal quantity when that is cheaper. `separate=true` (customer says "separately") or a main item without a drink
option keeps it separate. The reply states the saving, for example "Pineapple Juice (combo, standard size, saves
₱41)". Option buttons in the customizer show photos (`Option.image`), with an icon fallback where none exists
(Spicy Chickenjoy and Pepsi). The live menu table was reseeded to carry the option images.

## Microphone (real speech to text)

The kiosk records the microphone in the browser (16 kHz PCM, stops itself after 1.3 s of silence), posts it to
`POST /v1/voice/transcribe`, and the Lambda streams it to Amazon Transcribe (`tl-PH`, Taglish). It works in any
browser with a microphone, not only Chrome. Set by `NEXT_PUBLIC_VOICE_STT=server` in `infra/scripts/build.sh`.
Transcribe streaming costs about $0.024 per audio minute, so an order is about $0.002.
Verified with a real capture stream (Chromium fake audio device playing a recording): audio -> Transcribe ->
agent -> preview -> cart with the same result as typed input.

## Payment providers (mock, Stripe, PayMongo)

The default is `mock`: the QR opens the demo pay page on this site and no money moves
(`backend/src/kiosk/domain/payments_qr.py`). `stripe` and `paymongo` use the provider's hosted checkout page (GCash,
Maya and card for PayMongo; card for Stripe), so the kiosk never touches card or wallet data. Paid status is only
trusted from the provider: the return page calls `GET /v1/orders/{id}/payments/verify` (server asks the provider), and
the provider webhook `POST /v1/payments/webhook/{stripe|paymongo}` is accepted only with a valid signature.
Refunding a paid order in the POS also refunds it at the provider.

Switching needs no redeploy. The Lambda reads these SSM parameters (cached 60 s) and falls back to the environment
variables of the same name (`PAYMENT_PROVIDER`, `STRIPE_SECRET_KEY`, ...):

```bash
P=/kiosk/payments
aws ssm put-parameter --name $P/provider --type String --overwrite --value paymongo   # mock | stripe | paymongo
aws ssm put-parameter --name $P/paymongo_secret_key --type SecureString --overwrite --value sk_test_...
aws ssm put-parameter --name $P/paymongo_webhook_secret --type SecureString --overwrite --value whsk_...
# stripe: stripe_secret_key (sk_test_...), stripe_webhook_secret (whsec_...)
```

Webhook URLs to register in the provider dashboards: `https://<site>/v1/payments/webhook/paymongo` (event
`checkout_session.payment.paid`) and `https://<site>/v1/payments/webhook/stripe` (`checkout.session.completed`).
Test keys move no money. Neither provider has been run against its real sandbox from this app yet. PayMongo **live** settlement needs
business activation; see `TODO.md`.

## Abuse limits and budget action

The chat and voice routes are anonymous, so they are capped in the app (counters in the DynamoDB table): chat 12 per
minute per IP, 100 per hour per IP, 300 per day site-wide; voice 8 per minute, 50 per hour, 100 per day. Beyond
that, an AWS Budgets action (stack `Dionola-Budget`, kept outside this repo) attaches a deny policy for Bedrock and
Transcribe to the Lambda roles when actual spend passes 90% of the $10 monthly budget. It has not fired for real.
Details and how to lift it: `SECURITY.md`, "Cost abuse controls".

**Monthly AI budget.** The app also counts what each paid call costs, in dollars, and stops at its own limit
(default $2.00 per calendar month, Manila time; chat and voice together). Past it, chat uses the built-in order
parser and voice asks people to type. If the counter cannot be read, AI stays off. Calls already running when the
limit is reached still finish, so the total can end a cent or so over. To see or change it:

```bash
cd backend
KIOSK_TABLE_NAME=<table> uv run python scripts/ai_budget.py         # spending this month
KIOSK_TABLE_NAME=<table> uv run python scripts/ai_budget.py 2.50    # new limit; 0 turns AI off
```

The numbers are estimates from token counts, audio seconds and list prices (`backend/src/kiosk/config.py`), so the
AWS budget action stays as the outer guard.

## Cost

| Item | Cost |
| --- | --- |
| Idle (S3 3.6 MB, DynamoDB storage, log storage) | about $0.01 to $0.05 per month |
| One agent turn (Nova 2 Lite, about 3 model calls) | well under $0.01 |
| 1 chat session per day | about $0.10 to $0.20 per month |
| Everything else (Lambda, DynamoDB requests, CloudFront) | inside the always-free tier at demo traffic |

Account month-to-date on 2026-12-21 before this stack showed up: **$0.76** (Route 53 $0.51 and Amplify
$0.16 from older projects). Cost Explorer lags about a day, so this stack's own spend is not in that number
yet. Budget `dionola-monthly`: **$10 per month**, alerts at 50% and 80% actual and 100% forecast to
the account owner (set via the budget alert email).

## Not done yet

- **Evals.** Run against the model: see `docs/QUALITY.md`. Text set is 66 cases, real Nova 2 Lite cart match 0.970
  (one flaky case, "chickenjoy and a coke"); the eval's cart comparison ignores options. Roughly $0.29 per text pass.
- **Lambda concurrency cap.** The account quota is 10, which leaves no room to reserve any. Abuse is limited by
  per-IP and daily caps in the app and a budget action that denies Bedrock and Transcribe at 90% of the budget
  (`SECURITY.md`, "Cost abuse controls").
- **Secrets** are Lambda environment variables, not Secrets Manager (saves $0.80 per month).
- **Staff logins are public demo accounts** (`SEED_DEMO_STAFF=true`): manager and cashier, passwords in the README.
- **Realtime.** The serverless event stream is in-process, so the board and kitchen screens need polling or
  AppSync Events on Lambda. Check the board live before linking it.
- **Voice.** Transcribe is wired (see Microphone above). Measured only with synthetic, non-Filipino voices; no real
  Filipino speakers tested. Polly spoken replies are not wired.
- **Python track contracts.** `AgentPreviewItem` gained `change` and `options`; the TypeScript contract package
  is updated and the Python schema is updated, but there is no cross-track contract test for it yet.
- **Pepsi.** The menu has no standalone Pepsi item, only Coke, Coke Zero and Sprite. Pepsi exists as an add-on, without a photo.
- **Model.** Nova 2 Lite follows the cart rules most of the time, not always. Claude models are blocked on this
  account until the Anthropic use-case form is submitted.

## What a full eval pass costs

74 cases (60 text, 14 voice). Each case is about 3 model calls of roughly 2.5k input and 150 output tokens.
At Nova 2 Lite list prices (about $0.30 per million input and $2.50 per million output tokens, check the
Bedrock pricing page) that is about **$0.003 to $0.005 per case, so $0.25 to $0.40 for the full set**, and
under $2 even with 3 repeats per case. Voice cases add Transcribe and Polly, cents at this size. The evals are
cheap at this size; the cost risk is a bigger case set or a larger model.
