# Security policy

This is a portfolio/demo project, not a production payment system. Reports are still welcome.

## Reporting a vulnerability

Open a private security advisory on the GitHub repository (Security tab, "Report a vulnerability"),
or contact the maintainer through the address on their GitHub profile. Please do not open a public
issue for anything exploitable. Expect an acknowledgement within a week.

## Known and accepted properties of the public demo

These are deliberate trade-offs for a cost-minimal demo deployment (`docs/deploy/aws-demo.md`).
Do not reuse them for a real business.

| Property | Why | Mitigation |
| --- | --- | --- |
| The Lambda function URL uses `AuthType: NONE` (public) | Avoids API Gateway/WAF cost; CloudFront and the function URL are both reachable | Staff routes require a signed session (`AUTH_REQUIRED=true`); order/payment mutations are validated server-side; there is no data of value in the table |
| No WAF | Costs money while idle (a CloudFront rate rule is about $6 per month) | Abuse is bounded in the app instead, see "Cost abuse controls" below. Anonymous callers can still reach the Bedrock and Transcribe routes, but only up to the per-IP and daily caps |
| Demo staff logins (`manager@jollibee.test`, `cashier@jollibee.test`) are seeded and documented | Lets reviewers try the POS | Only seeded when `SEED_DEMO_STAFF=true`; turn it off for anything real |
| The fake QR payment page marks an order paid | There is no real payment provider | The pay link carries an HMAC intent bound to the order id, so it cannot be forged for another order; it still proves nothing about real money |
| CloudFront uses the default `*.cloudfront.net` certificate (TLS minimum is not configurable), S3 uses AWS-managed encryption, DynamoDB has no point-in-time recovery | Cost | Trivy findings AVD-AWS-0011/0013/0132 are ignored in `.trivyignore` with reasons |
| Deployed environments refuse to start with the default signing secrets | Prevents forgeable staff cookies and order tokens | `Settings` validates it in the backend; the CDK stack refuses to synthesize without `AUTH_SECRET` and `ORDER_TOKEN_SECRET` |

## Cost abuse controls

The chat and speech routes call paid services without a login, so they are limited in three layers.

1. **Per-IP and daily caps in the app** (`backend/src/kiosk/api/rate_limit.py`). Fixed-window counters live in
   the existing DynamoDB table (atomic `ADD`, TTL cleanup, no extra resources). Defaults, all overridable by
   environment variable (`RATE_CHAT_PER_IP_MINUTE` and friends in `config.py`):

   | Route | Per IP per minute | Per IP per hour | Whole site per day |
   | --- | --- | --- | --- |
   | `POST /v1/agent/chat` | 12 | 100 | 300 |
   | `POST /v1/voice/transcribe` | 8 | 50 | 100 |

   A refusal is HTTP 429 with the normal error envelope (`RATE_LIMITED`), a friendly message the kiosk shows
   as is, and `Retry-After`. Requests refused for one IP are not charged to the daily cap. The daily caps
   keep the worst case near a dollar a day (about $0.005 per chat turn, $0.006 per 15 s transcription).
2. **Client address.** The viewer address is the entry second from the right of `X-Forwarded-For` (CloudFront
   appends the viewer, the Lambda function URL appends CloudFront). Anything to the left is client-supplied
   and ignored. Known limit: someone who calls the Lambda URL directly, skipping CloudFront, can pick their own
   bucket; the daily cap still holds. If the counter table is unreachable the request fails (closed), not open.
3. **Hard spend stop** (stack `Dionola-Budget`, in the `tahanan-store` repo, `deploy/aws/lib/budget-stack.ts`).
   When actual spend passes 90% of the $10 monthly budget, AWS Budgets attaches the managed policy
   `dionola-spend-deny` to the kiosk API Lambda role and the shop agent Lambda role only. It denies
   `bedrock:InvokeModel*`, `bedrock:Converse*`, `bedrock:ApplyGuardrail` and
   `transcribe:StartStreamTranscription*`. Cost data lags up to about a day, so this is a backstop for
   the caps above, not a real-time limit.

   Lift it: `aws iam detach-role-policy --role-name <role> --policy-arn arn:aws:iam::<account>:policy/dionola-spend-deny`
   for each role (`aws budgets describe-budget-actions-for-budget --account-id <id> --budget-name dionola-monthly`
   lists them), after raising the budget or waiting for the next month. It will fire again at the threshold.

## Controls in the repository

- Secrets: nothing is committed (`.env` is ignored, `.env.example` has placeholders only). CI runs
  gitleaks over the full history.
- Static analysis: ruff (including the `S` bandit rules), bandit, mypy strict, semgrep
  (`p/default`, `p/python`, `p/typescript`), ESLint and strict TypeScript.
- Dependencies: lockfiles are committed (`pnpm-lock.yaml`, `backend/uv.lock`); CI installs with
  `--frozen-lockfile`; `pnpm audit` and `pip-audit` run in CI; Dependabot opens weekly update PRs;
  `blockExoticSubdeps` and `trustPolicy: no-downgrade` are enabled in `pnpm-workspace.yaml`.
- CI: GitHub Actions are pinned to commit SHAs and the default token is read-only.
- The model cannot set prices: tool schemas contain no price field, every id is validated against
  the live menu and the same cart service the UI uses, and totals are computed server-side.
