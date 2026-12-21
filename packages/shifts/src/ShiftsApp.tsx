"use client";

import { useCallback, useEffect, useState } from "react";
import type { Shift, ShiftSummary } from "@kiosk/contracts";
import { Button, formatMoney } from "@kiosk/ui";

import type { ShiftsApi } from "./api";

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{label}</p>
      <p className={`mt-1 text-2xl font-black tabular-nums ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

export function ShiftsApp({ api }: { api: ShiftsApi }) {
  const [shift, setShift] = useState<Shift | null>(null);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [closed, setClosed] = useState<{ shift: Shift; summary: ShiftSummary | null } | null>(null);
  const [openingFloat, setOpeningFloat] = useState("0.00");
  const [countedCash, setCountedCash] = useState("0.00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const current = await api.getCurrent();
      setShift(current);
      setSummary(current ? await api.getCurrentSummary() : null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load the shift");
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const opened = await api.open({
        openingFloat: Math.round(Number(openingFloat) * 100),
        openedBy: "manager",
      });
      setClosed(null);
      setShift(opened);
      setSummary(await api.getCurrentSummary());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not open the shift");
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (!shift) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.close({
        countedCash: Math.round(Number(countedCash) * 100),
        closedBy: "manager",
      });
      setClosed({ shift: result, summary: await api.getSummary(result.id) });
      setShift(null);
      setSummary(null);
      setCountedCash("0.00");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not close the shift");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-neutral-200">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-red">Manager</p>
          <h1 className="text-3xl font-black tracking-tight">Shifts and cash</h1>
          <p className="text-sm text-neutral-500">Open the drawer, take an X reading, close with a cash count.</p>
        </div>
        <div className="flex gap-2">
          <a href="/admin" className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100">
            Menu
          </a>
          <a href="/admin/reports" className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100">
            Daily report
          </a>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </div>
      )}

      {!shift && (
        <section className="space-y-4 rounded-3xl border border-neutral-200 bg-white p-5">
          <h2 className="text-lg font-black">No shift open</h2>
          <label className="block max-w-xs text-xs font-bold uppercase text-neutral-500">
            Opening float (PHP)
            <input
              type="number"
              min="0"
              step="0.01"
              value={openingFloat}
              onChange={(event) => setOpeningFloat(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            />
          </label>
          <Button size="lg" disabled={busy} onClick={() => void open()}>
            {busy ? "Opening…" : "Open shift"}
          </Button>
        </section>
      )}

      {shift && (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Orders" value={String(summary?.orderCount ?? 0)} />
            <Stat label="Gross sales" value={formatMoney(summary?.grossSales ?? 0)} />
            <Stat label="Cash sales" value={formatMoney(summary?.cashSales ?? 0)} />
            <Stat label="Digital" value={formatMoney(summary?.digitalSales ?? 0)} />
          </section>
          <section className="grid gap-3 rounded-3xl border border-neutral-200 bg-white p-5 sm:grid-cols-2">
            <div className="text-sm text-neutral-600">
              <p>
                Opened <strong>{new Date(shift.openedAt).toLocaleString()}</strong> by {shift.openedBy}
              </p>
              <p>Opening float {formatMoney(shift.openingFloat)}</p>
              <p className="mt-1 text-xs uppercase tracking-wide text-neutral-400">X reading</p>
            </div>
            <div className="space-y-3">
              <label className="block text-xs font-bold uppercase text-neutral-500">
                Counted cash (PHP)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={countedCash}
                  onChange={(event) => setCountedCash(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
                />
              </label>
              <Button size="lg" variant="danger" className="w-full" disabled={busy} onClick={() => void close()}>
                {busy ? "Closing…" : "Close shift (Z reading)"}
              </Button>
            </div>
          </section>
        </>
      )}

      {closed && (
        <section className="space-y-3 rounded-3xl border border-neutral-200 bg-white p-5">
          <h2 className="text-lg font-black">Shift closed</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Expected cash" value={formatMoney(closed.shift.expectedCash ?? 0)} />
            <Stat label="Counted cash" value={formatMoney(closed.shift.countedCash ?? 0)} />
            <Stat
              label="Variance"
              value={formatMoney(closed.shift.variance ?? 0)}
              tone={(closed.shift.variance ?? 0) < 0 ? "text-red-700" : "text-green-700"}
            />
            <Stat label="Orders" value={String(closed.summary?.orderCount ?? 0)} />
          </div>
          <p className="text-sm text-neutral-500">
            Z reading saved for {new Date(closed.shift.closedAt ?? closed.shift.openedAt).toLocaleString()}.
          </p>
        </section>
      )}
    </main>
  );
}
