"use client";

import { useEffect, useState } from "react";
import type { StaffSession } from "@kiosk/contracts";
import { Button } from "@kiosk/ui";

import type { AuthApi } from "./api";

export function LoginApp({ api }: { api: AuthApi }) {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [email, setEmail] = useState("manager@jollibee.test");
  const [password, setPassword] = useState("manager123");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Demo shortcut: /login?demo=manager|cashier pre-fills the seeded demo account.
  useEffect(() => {
    const role = new URLSearchParams(window.location.search).get("demo");
    if (role === "manager" || role === "cashier") {
      setEmail(`${role}@jollibee.test`);
      setPassword(`${role}123`);
    }
  }, []);

  useEffect(() => {
    api
      .me()
      .then(setSession)
      .catch(() => setSession(null));
  }, [api]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      setSession(await api.login({ email: email.trim(), password }));
      setPassword("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    try {
      await api.logout();
      setSession(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 p-5">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-red">Jollibee</p>
        <h1 className="text-3xl font-black tracking-tight">Staff sign in</h1>
        <p className="text-sm text-neutral-500">
          Local adapter now; Cognito replaces it in AWS. Try manager@jollibee.test / manager123.
        </p>
      </header>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </div>
      )}

      {session ? (
        <section className="space-y-3 rounded-3xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Signed in</p>
          <p className="text-lg font-black">{session.email}</p>
          <p className="text-sm text-neutral-500">
            {session.role} · branch {session.branchId}
          </p>
          <div className="flex flex-wrap gap-2">
            {session.role === "manager" && (
              <a
                href="/admin"
                className="inline-flex min-h-11 items-center rounded-xl bg-brand-red px-4 text-sm font-bold text-white hover:bg-red-700"
              >
                Open manager
              </a>
            )}
            <a
              href="/pos"
              className="inline-flex min-h-11 items-center rounded-xl border border-neutral-300 px-4 text-sm font-bold hover:bg-neutral-50"
            >
              Open POS
            </a>
            <Button variant="secondary" disabled={busy} onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        </section>
      ) : (
        <form
          className="space-y-3 rounded-3xl border border-neutral-200 bg-white p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="block text-xs font-bold uppercase text-neutral-500">
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
              autoComplete="username"
            />
          </label>
          <label className="block text-xs font-bold uppercase text-neutral-500">
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
              autoComplete="current-password"
            />
          </label>
          <Button size="lg" type="submit" className="w-full" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      )}

      <p className="text-xs text-neutral-400">
        Seed accounts: manager@jollibee.test / manager123 · cashier@jollibee.test / cashier123.
      </p>
    </main>
  );
}
