import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-start justify-center gap-4 px-5">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-red">404</p>
      <h1 className="text-4xl font-black tracking-tight">This screen is not on the menu.</h1>
      <Link className="font-medium text-brand-red hover:underline" href="/">
        Back to the surfaces
      </Link>
    </main>
  );
}
