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
| No WAF, no per-IP rate limit | Costs money while idle | An AWS Budget alert, the account's small Lambda concurrency quota and a 15 s cap on voice audio bound the blast radius. The Bedrock and Transcribe routes can still be called anonymously and cost real money if abused |
| Demo staff logins (`manager@jollibee.test`, `cashier@jollibee.test`) are seeded and documented | Lets reviewers try the POS | Only seeded when `SEED_DEMO_STAFF=true`; turn it off for anything real |
| The fake QR payment page marks an order paid | There is no real payment provider | The pay link carries an HMAC intent bound to the order id, so it cannot be forged for another order; it still proves nothing about real money |
| CloudFront uses the default `*.cloudfront.net` certificate (TLS minimum is not configurable), S3 uses AWS-managed encryption, DynamoDB has no point-in-time recovery | Cost | Trivy findings AVD-AWS-0011/0013/0132 are ignored in `.trivyignore` with reasons |
| Deployed environments refuse to start with the default signing secrets | Prevents forgeable staff cookies and order tokens | `Settings` validates it in the backend; the CDK stack refuses to synthesize without `AUTH_SECRET` and `ORDER_TOKEN_SECRET` |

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
