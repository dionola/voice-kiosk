# AWS demo deployment (cheapest version)

Deployed 2026-12-21 to `ap-southeast-1` as the CloudFormation stack `Dionola-Kiosk`.
Live URL: https://d17ylz2z7wbp2f.cloudfront.net (kiosk at `/kiosk/`, staff login at `/login/`).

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
AppSync, Cognito, Secrets Manager, WAF, a custom domain.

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

## Agent

`AGENT_PROVIDER=bedrock` turns on `backend/src/kiosk/domain/agent/llm.py` (the Next.js track has the same
agent in `apps/conventional/lib/api/agent-llm.ts`). Tools: `search_menu`, `add_item`, `update_line`,
`remove_line`, `ask_clarification`, `checkout`. Every call is validated against the menu and options and goes
through the same cart service as the UI. The model never sets a price. If the model call fails the request
falls back to the offline planner. Preview and apply share one model call through a 2 minute plan cache.

Verified on the live stack, twice, with the same result:

| Turn | Said | Cart after |
| --- | --- | --- |
| 1 | "Two piece spicy chickenjoy with large pineapple juice" | 2-pc. Chickenjoy (spicy), Pineapple Juice (Large), ₱256.00 |
| 2 | "Actually, let's do the chickenjoy with fries" | 2-pc. Chickenjoy (spicy, Regular Fries), juice removed, ₱209.00 |

Also verified on the live stack: kiosk order placed (queue #001), cashier login, order visible on the POS.

## Microphone (real speech to text)

The kiosk records the microphone in the browser (16 kHz PCM, stops itself after 1.3 s of silence), posts it to
`POST /v1/voice/transcribe`, and the Lambda streams it to Amazon Transcribe (`tl-PH`, Taglish). It works in any
browser with a microphone, not only Chrome. Set by `NEXT_PUBLIC_VOICE_STT=server` in `infra/scripts/build.sh`.
Transcribe streaming costs about $0.024 per audio minute, so an order is about $0.002.
Verified with a real capture stream (Chromium fake audio device playing a recording): audio -> Transcribe ->
agent -> preview -> cart with the same result as typed input.

## QR payment

The QR encodes `https://<site>/pay/?order=...&intent=...`. Scanning it on a phone opens a pay page; tapping Pay
marks the order paid and the POS screen closes the QR and updates on its own. The intent id is an HMAC of the
order id, so a link cannot be forged for another order. It is a demo provider: no real money moves. Real GCash and
Maya settlement needs a PayMongo (QR Ph) merchant account and keys; the provider boundary is
`backend/src/kiosk/domain/payments_qr.py`.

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

- **Evals.** Not run against the model. Cost estimate is below. Three text cases and one voice case reference
  the removed `coke-regular` id and need new expected ids (`coke` plus a size option).
- **Lambda concurrency cap.** The account quota is 10, which leaves no room to reserve any. A runaway client can
  run up Bedrock calls until the budget alert fires. Add API throttling or a CloudFront WAF rate rule if the URL is
  shared widely.
- **Secrets** are Lambda environment variables, not Secrets Manager (saves $0.80 per month).
- **Staff logins are public demo accounts** (`SEED_DEMO_STAFF=true`): manager and cashier, passwords in the README.
- **Realtime.** The serverless event stream is in-process, so the board and kitchen screens need polling or
  AppSync Events on Lambda. Check the board live before linking it.
- **Voice.** Browser `SpeechRecognition` works in Chrome only. Transcribe `tl-PH` and Polly are not wired.
- **Python track contracts.** `AgentPreviewItem` gained `change` and `options`; the TypeScript contract package
  is updated and the Python schema is updated, but there is no cross-track contract test for it yet.
- **Unit tests for the agent.** `llm.py` has none, so backend coverage fell below the 90% gate (87.7%). Needs a
  fake Bedrock client test. Also 59 ruff style findings in the new file (long lines, function imports).
- **Pepsi.** The menu has no standalone Pepsi item, only Coke, Coke Zero and Sprite. Pepsi exists as an add-on.
- **Custom domain, TLS and `kiosk.dionola.com`** still point at the old build.
- **Model.** Nova 2 Lite follows the cart rules most of the time, not always. Claude models are blocked on this
  account until the Anthropic use-case form is submitted.

## What a full eval pass costs

74 cases (60 text, 14 voice). Each case is about 3 model calls of roughly 2.5k input and 150 output tokens.
At Nova 2 Lite list prices (about $0.30 per million input and $2.50 per million output tokens, check the
Bedrock pricing page) that is about **$0.003 to $0.005 per case, so $0.25 to $0.40 for the full set**, and
under $2 even with 3 repeats per case. Voice cases add Transcribe and Polly, cents at this size. The evals are
cheap at this size; the cost risk is a bigger case set or a larger model.
