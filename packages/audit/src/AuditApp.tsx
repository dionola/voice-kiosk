"use client";

import { useCallback, useEffect, useState } from "react";
import type { AuditEntry } from "@kiosk/contracts";
import { Button } from "@kiosk/ui";

import type { AuditApi } from "./api";

function today(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function AuditApp({ api }: { api: AuditApi }) {
  const [day, setDay] = useState(today);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setEntries(await api.list(day));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load the audit feed");
    } finally {
      setBusy(false);
    }
  }, [api, day]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-4 p-4 lg:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-neutral-200">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-red">Manager</p>
          <h1 className="text-3xl font-black tracking-tight">Audit log</h1>
          <p className="text-sm text-neutral-500">Every order transition, newest first.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/admin" className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100">
            Menu
          </a>
          <input
            type="date"
            aria-label="Audit date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
            className="min-h-11 rounded-xl border border-neutral-300 px-3 text-sm font-semibold"
          />
          <Button variant="secondary" disabled={busy} onClick={() => void load()}>
            {busy ? "Loading…" : "Refresh"}
          </Button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-3xl border border-neutral-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Event</th>
              <th className="px-4 py-3">By</th>
              <th className="px-4 py-3">Transition</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className="border-t border-neutral-100 align-top">
                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-neutral-500">
                  {new Date(entry.occurredAt).toLocaleTimeString()}
                </td>
                <td className="px-4 py-3 font-semibold">
                  {entry.orderNumberDisplay ? `#${entry.orderNumberDisplay}` : entry.orderId}
                </td>
                <td className="px-4 py-3">{entry.event}</td>
                <td className="px-4 py-3 text-neutral-500">
                  {entry.actorRole}
                  <span className="block text-xs">{entry.actorId}</span>
                </td>
                <td className="px-4 py-3 text-neutral-600">
                  {entry.fromStatus ?? "—"} → {entry.toStatus ?? "—"}
                  {entry.reason && <span className="block text-xs italic">{entry.reason}</span>}
                </td>
              </tr>
            ))}
            {entries.length === 0 && (
              <tr>
                <td className="px-4 py-8 text-center text-neutral-500" colSpan={5}>
                  No audit entries on {day}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
