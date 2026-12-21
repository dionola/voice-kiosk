# Vercel deployment (conventional track)

The conventional app is **not at the repo root**. In the Vercel project:

1. Set **Root Directory** to `apps/conventional`.
2. Framework preset: **Next.js**.
3. Environment variables:
   - `DATABASE_URL` — Neon/Vercel Postgres connection string
   - `ORDER_TOKEN_SECRET` — a long random secret
4. Build command: `pnpm build` (Vercel sets the working directory to the root directory).
5. Install command: `pnpm install`.
6. Output: Vercel's Next.js default (`.next`).

The existing `jollibee` Vercel project still points at the repository root from v1, so its preview check
fails on every PR. Either change that project's Root Directory to `apps/conventional`, or create a new
Vercel project and disable the old one. This is a dashboard setting, not a `vercel.json` setting.

Local equivalent:

```bash
createdb kiosk 2>/dev/null || true
pnpm --filter conventional db:migrate
pnpm --filter conventional db:seed
pnpm --filter conventional dev
```
