import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col justify-center gap-8 px-5 py-12">
      <header className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-red">
          Conventional track
        </p>
        <h1 className="text-balance text-5xl font-black tracking-tight">
          Next.js + Postgres,
          <br />
          all in one repo.
        </h1>
        <p className="max-w-2xl text-lg text-neutral-600">
          The expected full-stack version: React UI, route handlers, Drizzle, and a local Postgres
          (PGlite) you can swap for Neon or Vercel Postgres.
        </p>
      </header>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/kiosk"
          className="inline-flex min-h-14 items-center rounded-xl bg-brand-red px-6 text-base font-bold text-white hover:bg-red-700"
        >
          Open the kiosk
        </Link>
        <Link
          href="/chat"
          className="inline-flex min-h-14 items-center rounded-xl border border-neutral-300 bg-white px-6 text-base font-bold hover:bg-neutral-50"
        >
          Talk to the assistant
        </Link>
        <Link
          href="/api/menu"
          className="inline-flex min-h-14 items-center rounded-xl border border-neutral-300 bg-white px-6 text-base font-bold hover:bg-neutral-50"
        >
          View the menu API
        </Link>
      </div>
      <p className="text-sm text-neutral-500">
        Serverless version: <code>apps/web</code>. Shared UI and contracts: <code>packages/</code>.
      </p>
    </main>
  );
}
