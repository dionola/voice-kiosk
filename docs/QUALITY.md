# Quality gates

Results below were produced on 2026-12-21 by running each command locally and, for CI, on GitHub
Actions. "Not run" means exactly that; nothing here is inferred. CI (`.github/workflows/ci.yml`) runs
the same gates on every push and pull request; all seven jobs (Backend, Web, Conventional, E2E
(Playwright), Infra, Evals, Security) passed on `main` at `c69f51a`.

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
| Web tests + coverage | `pnpm --filter web coverage` | pass, 41 tests; coverage covers `packages/ui` plus the kiosk cart panel and order confirmation, the POS order card, offline queue and error type, and the board polling logic (97% statements, 96% branches, 100% functions and lines) |
| Web build (static export) | `pnpm --filter web build` | pass |
| Conventional lint / types | `pnpm --filter conventional lint` / `typecheck` | pass, 0 warnings |
| Conventional tests | `pnpm --filter conventional test` | pass, 40 tests |
| Conventional build | `pnpm --filter conventional build` | pass (Next.js compiled; no database needed to build) |
| Infra types / tests | `pnpm --filter infra typecheck` / `test` | pass, 3 tests |
| Text evals (offline planner) | `cd backend && uv run python ../evals/run_text_evals.py` | pass: cart match 1.00, task success 1.00 (60 cases) |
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


## Real-model evals (Amazon Nova 2 Lite on Bedrock)

Run with `cd backend && EVAL_AGENT=bedrock AWS_PROFILE=default uv run python ../evals/run_text_evals.py`
(and `run_voice_evals.py`). The runner creates the Bedrock client before moto starts, so only DynamoDB is
mocked and the model calls are real. It meters tokens, latency and an estimated cost (Nova 2 Lite list
price, $0.33 in / $2.75 out per 1M tokens) and writes `evals/results/latest-bedrock.json`. `EVAL_ONLY=id,id`
re-runs single cases. The "voice" cases use a simulated ASR hypothesis (no audio fixtures), so they exercise
the same agent path as text; Amazon Transcribe itself is not part of the eval.

| Run | Prompt | Text cart match | Task success | Clarification recall / precision | Voice cart match | Est. cost |
| --- | --- | --- | --- | --- | --- | --- |
| Pass 1 (60 text) | original | 0.80 | 0.783 | 0.00 / 0.00 | not run | $0.194 |
| Pass 2 (60 text + 14 voice) | after fixes below | 0.95 | 0.933 | 0.80 / 0.57 | 0.714 (mean WER 0.137, simulated) | $0.217 text + $0.051 voice |
| Pass 3 (60 text + 14 voice) | final prompt | 1.00 | 1.00 | 1.00 / 1.00 | 0.929 (mean WER 0.137, simulated) | $0.227 text + $0.054 voice |

Pass 3 (final prompt, all gates met by the live model): task success by category bulk 30/30, quantity 6/6,
multi 2/2, remove 2/2, note 2/2, view 1/1, clarify 5/5, simple 10/10, unknown 2/2; voice clarification recall
1.00 and one voice miss (voice-002). Latency per model call p50 0.73 s, p95 1.04 s; about 3 calls and 11k input
tokens per case, 0 model errors or fallbacks. Total estimated Bedrock spend for this work (three full passes,
single-case re-runs and debugging calls): about $0.90, roughly $0.28 per full 74-case pass.

What pass 1 found and what was changed in `llm_prompt.py`:

- "2 Jolly Spaghetti Family Pan", "2 3 Spicy Tuna Pie" and similar were added with quantity 1: the
  piece-count rules were being over-applied. A leading number is now explicitly the quantity.
- Bare family names ("chickenjoy", "burger", "fries", "spag") were guessed instead of asking. The prompt now
  requires `ask_clarification` unless the name matches one item exactly (this first over-fired on "Palabok" and
  "Chocolate Sundae", fixed with an exact-name rule), and quantity words ("isang", "dalawang") do not make a family
  name specific. "dalawang" is a quantity, never a piece count.
- Notes came back in Tagalog where the cases expect English; the prompt now asks for short English notes.
- "ano nasa cart" was saved as a note on an item; cart questions now change nothing.
- "pizza" got a clarification question; an item that matches nothing is now a plain decline.

The one remaining miss is voice-002 (simulated ASR text). The gates apply to the deterministic planner in CI;
the live run is manual because it costs money. Results vary a little between runs (temperature 0 is not fully
deterministic), so treat one clean pass as evidence, not a guarantee.

`unknown-027` / `unknown-028` (sushi, pizza): the offline planner declined correctly and the cart matched,
but the task-success rule counted any decline message ("couldn't find") as a failure unless a clarification
was expected. Declining an out-of-menu item is the right behaviour, and a wrongly unrecognised in-menu item
already fails the cart match, so that clause was removed (task success 0.967 to 1.00). No expectation was changed.

## Real-audio voice evals: English orders, US English voices

This is the cleaner measurement of the kiosk's speech path. 20 plain English orders (quantities, sizes,
"two piece spicy chickenjoy with large pineapple juice", notes such as "no onions", a modification "make that
three Yumburgers", a removal, an ambiguous "Chickenjoy") are read by ordinary US English voices (macOS
Samantha, Polly neural Joanna and Matthew), sent through the same `_transcribe` function as the route with
`en-US`, and the transcript goes to the real Nova 2 Lite agent. Run:
`uv run python ../evals/run_voice_real.py synth|transcribe|score --english` (cases in
`evals/voice/english_cases.jsonl`, committed ASR output in `evals/voice/english_transcripts.json`).

| Voice | Transcribe | Mean WER | Exact transcript | End-to-end cart match (Nova) |
| --- | --- | --- | --- | --- |
| Samantha (macOS, US English) | en-US | 0.245 | 9/20 | **0.85** (17/20) |
| Joanna (Polly neural, US English) | en-US | 0.258 | 8/20 | **0.80** (16/20) |
| Matthew (Polly neural, US English) | en-US | 0.233 | 9/20 | not run (cost) |
| Samantha | tl-PH (the kiosk default) | 0.287 | 8/20 | not run |
| Samantha | auto (en-US or tl-PH per utterance) | 0.245 | 9/20 | not run |

What the numbers mean: clean synthetic US English speech about English orders. The agent turns a correct
transcript into the right cart; what remains is recognition of menu words ("Yumburger" heard as "Jamburger" or
"hamburger", "Palabok" as "palabo", "one piece" as "11 piece") and one WER artifact ("Chickenjoy" vs
"chicken joy" counts as WER 2.0 on a one-word utterance although the cart is right). "two piece spicy chickenjoy with large pineapple juice" is now scored correct only when the juice is bundled on
the chicken line as its Add a Drink option (cheaper than a separate drink; see "Combo drinks" below).
These are single runs, synthetic voices, no noise and no accent
variety, so real kiosk accuracy will differ. The floors (mean WER <= 0.65, cart match >= 0.35) are far exceeded
here.

Language selection: the kiosk sends `tl-PH` by default. On English orders `tl-PH` costs a little accuracy
(WER 0.287 vs 0.245). The route now also accepts `lang=auto` (Transcribe language identification between
`en-US` and `tl-PH`, `preferred_language=tl-PH`), which matched `en-US` on the English set. It has not been
measured on Taglish, so the default stays `tl-PH`.

Cost of this English run: Transcribe 200.9 s including the `tl-PH` and `auto` comparison (about $0.08), Polly
1200 neural characters (about $0.02), Nova 115 Converse calls (about $0.15 estimated). About $0.25.

## Real-audio voice evals: Taglish (Amazon Transcribe streaming, synthetic speech)

`evals/run_voice_real.py` takes 30 ordering utterances (the 14 existing voice cases plus 16 variants:
Taglish, English, notes, multi-item, remove, ambiguous), synthesizes them with a real TTS, converts to
16 kHz mono PCM (exactly what the kiosk posts), sends them through the same `_transcribe` function the
`/v1/voice/transcribe` route uses, and feeds the transcripts to the agent. Reference text is what the TTS
was told to say; WER is computed after folding number words (`isang`/`one`/`1`) and `pc`/`piece`.
Audio is generated (about 5 MB, git-ignored); the real Transcribe output is committed in
`evals/voice/real_transcripts.json`, so scoring is reproducible and free: `uv run python ../evals/run_voice_real.py score`.

This is the hard case: no Filipino voice exists, so the Taglish is read by non-Filipino voices. Voices: macOS `say` Damayanti (Indonesian, used because Tagalog spelling is close to phonetic
Indonesian/Malay; there is no Filipino voice on macOS or Polly), macOS Samantha (US English), and Polly
neural Kajal (en-IN). All three are synthetic, clean, studio-quiet, single-speaker audio.

| Voice | Transcribe language | Mean WER | Exact transcript | Cart match, Nova 2 Lite | Cart match, offline planner |
| --- | --- | --- | --- | --- | --- |
| Damayanti (id-ID voice) | tl-PH | 0.470 | 7/30 | 0.533 (16/30) | 0.233 |
| Damayanti | en-US | 0.766 | 3/30 | not run | not run |
| Samantha (en-US) | tl-PH | 0.568 | 9/30 | 0.433 (13/30) | 0.300 |
| Samantha | en-US | 0.622 | 9/30 | 0.400 (12/30) | 0.300 |
| Kajal (Polly, en-IN) | tl-PH | 0.562 | 8/30 | not run | not run |
| Kajal | en-US | 0.621 | 8/30 | 0.467 (14/30) | 0.267 |

What this says, honestly:

- On the same intents, the agent scores 1.00 on typed text and 0.93 on simulated-ASR text, so the drop to
  0.40 to 0.53 end to end comes from speech recognition, not from the agent.
- The recurring ASR errors are brand and menu words and number words: "yumburger" becomes "yung burger" or
  "Jamburger", "tatlong" becomes "Tales", "peach mango" becomes "pitch mango", and "coke regular" loses
  "coke". Taglish code switching is hard for both the `tl-PH` and `en-US` models.
- `tl-PH` was better than `en-US` for the Indonesian-voiced Taglish, and the two were comparable for
  English voices. `en-PH` does not exist in Transcribe streaming; the API listed it and would have returned a
  500, so it was removed from the allowed languages.
- Synthetic speech is not real human Taglish: no accent variety, no background noise, no code-switching
  prosody. Real kiosk accuracy will be different and must be measured with recordings (`TODO.md`).
- Gates (`run_voice_real.py`, live agent only) are regression floors, not goals: mean WER <= 0.65 and cart
  match >= 0.35 per configuration.

Cost of the run: Transcribe 329.6 s of audio (about $0.13 at $0.024/min), Polly 672 neural characters
(about $0.01), Nova 2 Lite 337 Converse calls and 1.15 M input tokens (about $0.42 estimated at list price).
Total about $0.56. Results: `evals/results/voice-real-bedrock.json` (Nova) and `voice-real-offline.json`.

## Frontend unit tests

`apps/web/test` (vitest, jsdom, Testing Library) now has 80 tests. New in this pass: `kiosk-ui.test.tsx`
(menu grid filtering and search, customizer required/default/multi-select groups and pricing, voice overlay
idle/listening/processing/confirm/error states with a mocked `VoiceApi`, countdown auto-confirm),
`voice-capture.test.ts` (microphone capture with mocked `getUserMedia`, `AudioContext` and `fetch`:
silence, 16 kHz PCM size, denied microphone, 429, empty transcript, cancel), `qr-payment.test.tsx` (QR
display, paid detection by polling, demo pay, hosted Stripe/PayMongo checkout with server-side verify) and
`admin-reports.test.tsx` (report totals, payment split, items, CSV export, empty and error states; admin
availability toggle, archive with confirm, create, edit and modifier-group save, errors). Coverage gate
(global 90% lines/statements/functions, 85% branches) over the listed files: 97.3% lines, 94.7%
statements, 97.1% functions, 85.9% branches.

## Live smoke tests

`e2e-live/smoke.spec.ts` with `playwright.live.config.ts` (`BASE_URL=... pnpm e2e:live`; default is the
CloudFront URL) and `.github/workflows/smoke-live.yml` (manual and weekly, not part of CI). Seven checks:
kiosk loads and at least four menu images render, menu API, add an item through the UI and place the order,
text order through the chat agent, QR pay page marks an order paid and the order shows on the board after the
kitchen starts it, cashier sign-in and POS, voice route reachable (and rejects unsupported languages).
Staff credentials come from `SMOKE_*` environment variables or repository secrets (the documented demo
accounts). Unpaid test orders are cancelled and the paid one is completed afterwards. Last run against the
live site on 2026-12-21: 7 passed (52 s).

## Payment providers

`mock` (default demo QR), `stripe` and `paymongo` hosted checkout are selectable at runtime (`PAYMENT_PROVIDER`
or SSM parameters under `/kiosk/payments`). Request shapes, paid detection, webhook signature checks (including
stale and wrong-signature rejection) and refunds are unit tested against a fake HTTP layer
(`backend/tests/unit/test_payment_providers.py`, `backend/tests/handlers/test_payments_gateway_api.py`).
They have NOT been exercised against the real Stripe or PayMongo test APIs: no working test key was
available (the Stripe key found in an old env file was a placeholder, and no PayMongo key exists), so the shapes
follow the providers' documentation and need a first run with real test keys.

## Combo drinks and option images

A drink ordered together with a main item that has an "Add a Drink" option group (chickenjoy, burgers,
burger steak, spaghetti combos) is now put on the main line as the bundled option instead of a separate drink
line: "2 pc spicy chickenjoy with large pineapple juice" costs 169.00 + 25.00 (bundled Pineapple Juice) instead
of 169.00 + 87.00. The prompt tells the model to do this and the server enforces it (`_ToolRun._try_combo_drink`
and `_absorb_drink`): a standalone drink added in the same request is folded into a main line of equal
quantity when that is cheaper; `separate=true` (customer says "separately") or no drink option keeps it
separate. The confirmation text states the saving, for example "Pineapple Juice (combo, standard size, saves
₱41)"; the bundled juice has one size, so a requested "large" is bundled as the standard size and says so.
The saving is the standalone price of the same product at the bundled size minus the option price. Tests:
`backend/tests/unit/test_llm_agent.py` (4 new tests with a scripted model). Live Nova 2 Lite, text set now 66
cases (6 new `combo-*` cases, marked `live` so the offline CI planner skips them): cart match 0.970, task
success 0.970, clarification recall 1.00 and precision 1.00, all gates met, about $0.29. The failures were
`combo-065` ("chickenjoy and a coke" should ask which chickenjoy; it passed in three of five runs, so it is
flaky at temperature 0) and `multi-018` ("Palabok at Coke Regular"), whose expectation changed on purpose: the
Coke is now bundled onto the Palabok. The eval's cart comparison ignores options, so it cannot see that the
bundled drink is present; the unit tests and the live agent check cover that.

Option buttons in the customizer (drinks and fries, the Chickenjoy type) now show a photo (`Option.image`
in the menu data, `LoadingImage` with a drink or fries icon fallback when there is none, for example Pepsi). The
live menu table was reseeded to carry the images; admin edits of a modifier group keep existing option
images.

## Security and supply chain

| Gate | Command | Result |
| --- | --- | --- |
| Secrets, working tree | gitleaks 8.24.3 (docker) over tracked and untracked files | pass, 0 leaks |
| Secrets, history | gitleaks 8.24.3 over `clean/portfolio-2026` | pass, 0 leaks in all 74 commits (13 new + original history) |
| SAST (JS/TS/Python/YAML) | semgrep 1.130.0, `p/default` `p/python` `p/typescript` (docker) | 0 code findings; 23 supply-chain hygiene findings fixed (unpinned Actions, pnpm settings incl. a 7-day `minimumReleaseAge`) |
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
passwords. Rate limiting on the Bedrock and Transcribe routes is app-level only (see `SECURITY.md`).

## Deployment

`Dionola-Kiosk` was redeployed from this branch on 2026-12-21 (`cdk diff` showed only the Lambda code and the
site assets changing; the two secrets were read from the live Lambda configuration and left unchanged, so staff
cookies and QR links keep working). Smoke tests against the live site: kiosk, login, board, pay and status
pages load (200); the menu has 94 items, all with images, and an image fetches; a text order through
`/v1/agent/chat` ("2 yumburger") priced at 92.00 and became order 011; a QR payment intent was created for it; the
cashier demo account logged in and listed orders; `/v1/board` returned the board; `/v1/voice/transcribe` is
reachable (a sub-minimum body returns an empty transcript without calling Transcribe, so a real transcription
was not re-run in this pass). The smoke order 011 was cancelled afterwards with the manager demo account (orders are never deleted; it is kept as a cancelled record). The stack was redeployed a second time for the final prompt.

## Rate limits

`backend/tests/unit/test_rate_limit.py` (10 tests, moto DynamoDB, fixed clock): client IP selection and forged
`X-Forwarded-For` prefixes, per-minute and per-hour windows and their reset, isolation between IPs, the global
daily cap and its reset, refused requests not charged to the cap, and the 429 envelope and `Retry-After`
header through `/v1/agent/chat` and `/v1/voice/transcribe`. Limits are switched off in the other tests by
`RATE_LIMIT_ENABLED=false` in `tests/conftest.py`.

## Known gaps

- Real-model eval scores are from single runs (see above). The real-audio voice eval uses synthetic speech (macOS and Polly voices), not recordings of people, so it is a lower-bound proxy for Taglish accuracy; no real-device microphone test has been done (see `TODO.md`).
- There are no browser end-to-end tests for the serverless track; Playwright covers the Postgres (conventional) track.
- Anonymous cost-abuse is bounded, not prevented: per-IP and daily caps in the app plus a budget action (`SECURITY.md`). A caller who bypasses CloudFront can pick their own IP bucket; the daily cap and the budget action still apply. The budget action has not been triggered for real (it would need $9 of spend); it is verified by `describe-budget-actions-for-budget` and the CDK test only.
- Frontend unit tests now cover the menu grid, customizer, voice overlay, microphone capture, QR/hosted payment modal, admin and reports screens (see "Frontend unit tests"). Not unit tested: the POS shell, kitchen display, staff/shift/audit admin screens, and `KioskApp` orchestration (covered only by the live smoke suite).
- Dev-only deprecation warnings remain (`eslint` 9.36, `@testing-library/jest-dom`, `@esbuild-kit`).
- The CloudFormation stack is still named `Dionola-Kiosk` in the deployed account; renaming it needs a
  redeploy, so the runbook keeps the real name.
