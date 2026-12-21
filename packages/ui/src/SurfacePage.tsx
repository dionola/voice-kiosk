import Link from "next/link";
import type { ReactNode } from "react";

type SurfacePageProps = {
  title: string;
  kicker: string;
  description: string;
  children?: ReactNode;
};

export function SurfacePage({ title, kicker, description, children }: SurfacePageProps) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 px-5 py-8">
      <nav aria-label="Surface navigation" className="text-sm text-neutral-500">
        <Link className="font-medium text-brand-red hover:underline" href="/">
          Kiosk v2
        </Link>
        <span aria-hidden="true"> / </span>
        <span>{kicker}</span>
      </nav>
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-red">{kicker}</p>
        <h1 className="text-balance text-4xl font-black tracking-tight sm:text-5xl">{title}</h1>
        <p className="max-w-2xl text-balance text-lg text-neutral-600">{description}</p>
      </header>
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 shadow-sm">
        {children ?? (
          <p className="text-neutral-500">
            Phase 0 shell. This surface is wired in a later phase; the API and quality gates are ready
            first.
          </p>
        )}
      </section>
    </main>
  );
}
