# Quality gates

Results below were produced on branch `clean/portfolio-2026` on 2026-12-21 by running each command
locally. "Not run" means exactly that; nothing here is inferred. CI (`.github/workflows/ci.yml`)
runs the same gates on every push and pull request, but that workflow has not yet executed on GitHub.

## Code quality

| Gate | Command | Result |
| --- | --- | --- |
| Python lint | `cd backend && uv run ruff check .` | pass (0 findings; was 74) |
| Python format | `cd backend && uv run ruff format --check .` | pass |
| Function length (max 100) | `cd backend && uv run python scripts/check_function_length.py src` | pass |
| Python types | `cd backend && uv run mypy src` | pass (strict, 81 files) |
| Python tests + coverage | `cd backend && uv run pytest` | pass, 156 tests, 93.9% coverage (gate 90%; was 86.6%) |
| Web lint | `pnpm --filter web lint` | pass, 0 warnings |
| Web types | `pnpm --filter web typecheck` | pass |
| Web tests + coverage | `pnpm --filter web coverage` | pass, 11 tests, 100% lines (threshold 85% branches met) |
| Web build (static export) | `pnpm --filter web build` | pass |
| Conventional lint / types | `pnpm --filter conventional lint` / `typecheck` | pass, 0 warnings |
| Conventional tests | `pnpm --filter conventional test` | pass, 40 tests |
| Conventional build | `pnpm --filter conventional build` | pass (Next.js compiled; no database needed to build) |
| Infra types / tests | `pnpm --filter infra typecheck` / `test` | pass, 3 tests |
| Text evals (offline planner) | `cd backend && uv run python ../evals/run_text_evals.py` | pass: cart match 1.00, task success 0.967 |
| Voice evals (simulated ASR) | `cd backend && uv run python ../evals/run_voice_evals.py` | pass: cart match 0.929 |

Changes made to reach this: `llm.py` was split (prompt and tool schemas moved to `llm_prompt.py`),
long functions were decomposed, imports moved to module level (two circular imports remain,
annotated), and the 59 findings in `llm.py`/`voice.py` were fixed in code. The only suppressions are
`E501` for the prose prompt file (`llm_prompt.py`, in `pyproject.toml`), annotated `noqa`s for the
service/llm circular import, and one `C901` on a test with nested fakes.

New tests: `tests/unit/test_llm_agent.py` (scripted fake Bedrock client: tool loop, prices can never
be set by the model, unknown ids rejected, number-word and "piece" normalisation, preview/confirm plan
reuse, update/remove, clarification, checkout confirmation, bounded loop, fallback to the offline
planner on model failure) and `tests/handlers/test_voice_api.py`.

Eval fixtures: 10 cases referenced removed per-size drink ids (`coke-regular`, `coke-medium`,
`sprite-large`, ...). They now expect the base item (`coke`, `sprite`, ...), and the offline planner
learned to read a trailing size word ("coke medium") and select the matching size option.
Live-model evals were not run.

## Security and supply chain

| Gate | Command | Result |
| --- | --- | --- |
| Secrets, working tree | gitleaks 8.24.3 (docker) over tracked and untracked files | pass, 0 leaks |
| Secrets, history | gitleaks 8.24.3 over `clean/portfolio-2026` | pass, 0 leaks in all 74 commits (13 new + original history) |
| SAST (JS/TS/Python/YAML) | semgrep 1.130.0, `p/default` `p/python` `p/typescript` (docker) | 0 code findings; 23 supply-chain hygiene findings fixed (unpinned Actions, pnpm settings) |
| SAST (Python) | `uvx bandit@1.8.6 -r src` | pass (1 false positive on an enum named `PWD`, suppressed with a comment) |
| JS dependencies | `pnpm audit` | pass, 0 known vulnerabilities (was 103 incl. 8 critical; 46 in prod) |
| Python dependencies | `uvx pip-audit@2.9.0` on the exported lockfile | pass, 0 known vulnerabilities |
| IaC | trivy 0.65.0 `config` on the synthesized template, HIGH+CRITICAL | pass with 3 documented exceptions (`.trivyignore`) |
| Lockfiles | `pnpm-lock.yaml`, `backend/uv.lock` committed; CI uses `--frozen-lockfile` | pass |
| Licenses | `pnpm licenses list --prod`, `pip-licenses` | informational: JS prod is MIT/Apache/ISC/BSD plus one LGPL-3.0 (`sharp`'s libvips, an optional Next.js image-optimisation binary not used by the static export); Python is permissive plus MPL-2.0 (2 packages) |

Real findings fixed:

- Next.js 15.5.15 had many advisories (3 critical); upgraded to 15.5.31 and added overrides for patched
  transitive dependencies (postcss, sharp, nanoid, vite, minimatch, ...).
- The CDK stack fell back to the literal secret `"set-at-deploy"` for `AUTH_SECRET` and
  `ORDER_TOKEN_SECRET` if the deployer forgot to set them, which would have made staff cookies and
  order links forgeable. The stack now refuses to synthesize, and the backend refuses to start outside
  `local`/`test` with the default secrets.
- `create_fake_qr` had a default signing secret (`"local"`); it is now a required argument.
- A personal email address and an AWS billing detail in the deploy runbook were generalised.

Accepted with reason (also in `SECURITY.md` and `.trivyignore`): public Lambda function URL
(`AuthType: NONE`, intentional for the demo), no WAF (AVD-AWS-0011), CloudFront default certificate
TLS minimum (AVD-AWS-0013), S3 AWS-managed keys instead of a CMK (AVD-AWS-0132), no DynamoDB
point-in-time recovery or access logging (all cost), seeded demo staff accounts with documented
passwords, no rate limiting on the Bedrock and Transcribe routes.

## Known gaps

- The GitHub Actions workflow has not run on GitHub yet; the commands in it were run locally.
- Playwright end-to-end tests (Postgres track) were not run here (they need Postgres and a browser).
  There are no browser end-to-end tests for the serverless track.
- No live-model eval. The Bedrock agent is covered by unit tests with a fake client and was verified
  manually on the deployed stack (see `docs/deploy/aws-demo.md`).
- Two text eval cases (`unknown-027`, `unknown-028`) do not count as task successes even though the cart matches
  (task success 0.967, above the 0.90 gate); the cause was not investigated.
- Anonymous cost-abuse is possible on the public demo (Bedrock/Transcribe) until a WAF or auth is added.
- `pnpm` `minimumReleaseAge` (delay on brand-new releases) is not enabled because some pinned
  versions are recent.
- Frontend code coverage is only measured for `packages/ui`; the feature packages have no unit tests.
- Dev-only deprecation warnings remain (`eslint` 9.36, `@testing-library/jest-dom`, `@esbuild-kit`).
- The CloudFormation stack is still named `Dionola-Kiosk` in the deployed account; renaming it needs a
  redeploy, so the runbook keeps the real name.
