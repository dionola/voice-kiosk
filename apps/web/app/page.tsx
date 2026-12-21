import Link from "next/link";

const surfaces = [
  { href: "/kiosk", label: "Kiosk", note: "Touch + optional Taglish voice" },
  { href: "/chat", label: "Assistant", note: "Taglish text ordering agent" },
  { href: "/order", label: "Phone", note: "QR menu and order status" },
  { href: "/pos", label: "POS", note: "Staff orders, payments, sold-out" },
  { href: "/kitchen", label: "Kitchen", note: "Station queue and timers" },
  { href: "/board", label: "Board", note: "Preparing and ready numbers" },
  { href: "/admin", label: "Admin", note: "Menu, discounts, reports" },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center gap-10 px-5 py-12">
      <header className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-red">
          AWS-native restaurant ordering
        </p>
        <h1 className="text-balance text-5xl font-black tracking-tight sm:text-6xl">
          Six surfaces.
          <br />
          One order system.
        </h1>
        <p className="max-w-2xl text-balance text-lg text-neutral-600">
          The rebuild starts with a server-owned menu, cart and order lifecycle. Every surface reads the
          same truth.
        </p>
      </header>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {surfaces.map((surface) => (
          <li key={surface.href}>
            <Link
              className="block h-full rounded-2xl border border-neutral-200 bg-white p-5 transition hover:border-brand-red hover:shadow-md"
              href={surface.href}
            >
              <span className="text-lg font-bold">{surface.label}</span>
              <span className="mt-1 block text-sm text-neutral-500">{surface.note}</span>
            </Link>
          </li>
        ))}
      </ul>

      <p className="text-sm text-neutral-500">
        Phase 0: foundations. See <code className="rounded bg-neutral-200 px-1">PLAN.md</code> for the
        phases and acceptance criteria.
      </p>
    </main>
  );
}
