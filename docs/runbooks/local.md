# Local runbook

## Prerequisites

- Node 22+ and pnpm 10
- Python 3.12 and [uv](https://docs.astral.sh/uv/)
- No Docker or Java required: the local DynamoDB emulator is `moto_server` (Python).

## First run

```bash
make setup
make dev
```

Open:

- Web: <http://localhost:3000>
- API: <http://localhost:8000/health>
- API docs: <http://localhost:8000/docs>
- DynamoDB emulator: <http://localhost:8001>

`make dev` starts the emulator, seeds the `demo` branch, starts the API with reload, and starts the web
shell. Ctrl-C stops all three.

## Useful commands

```bash
make seed              # re-seed the menu (idempotent)
make test              # backend + web unit tests
make lint              # ruff + function length + mypy + eslint
make coverage          # both coverage reports
make synth             # CDK synth (no AWS credentials needed)
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Address already in use` on 8000/8001/3000 | Stop the old process or change the port in `scripts/dev.sh`. |
| API returns 404 for `/v1/menu` | Run `make seed`; the table exists but has no menu. |
| `uv: command not found` | Install uv, then re-run `make setup`. |
| Web build cannot find `next-env.d.ts` | Run `pnpm --filter web dev` once; Next generates it. |

## Why moto instead of DynamoDB Local?

DynamoDB Local needs Docker or a JRE. This machine has neither. Moto's DynamoDB implementation covers
the table, GSIs, conditions, TTL and streams used here. The CDK stack and a real AWS integration test
remain the source of truth for service behaviour; contract tests are written against the boto3 API, so
switching the endpoint later is a config change.
