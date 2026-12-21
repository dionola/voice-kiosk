"use client";

import { useCallback, useEffect, useState } from "react";
import type { OrderView, Role } from "@kiosk/contracts";
import { Button, LoadingImage, cn } from "@kiosk/ui";

import type { RealtimeApi } from "@kiosk/realtime";

import type { PosApi } from "./api";

const STATIONS = ["all", "fry", "grill", "pasta", "drinks", "dessert", "counter"] as const;

function ageMinutes(createdAt: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
}

function ageTone(minutes: number): string {
  if (minutes >= 15) return "bg-red-600 text-white";
  if (minutes >= 10) return "bg-amber-400 text-neutral-950";
  return "bg-neutral-100 text-neutral-700";
}

export function KdsApp({ api, realtime }: { api: PosApi; realtime?: RealtimeApi }) {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [role, setRole] = useState<Role>("kitchen");
  const [station, setStation] = useState<(typeof STATIONS)[number]>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setOrders(await api.listOrders(role));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load the queue");
    }
  }, [api, role]);

  useEffect(() => {
    void refresh();
    if (realtime) return realtime.subscribe(() => void refresh());
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [refresh, realtime]);

  const bump = async (order: OrderView) => {
    setBusyId(order.orderId);
    setError(null);
    try {
      const updated = await api.transition(order.orderId, "mark_ready", order.version, role);
      setOrders((current) => current.map((item) => (item.orderId === updated.orderId ? updated : item)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not bump the order");
    } finally {
      setBusyId(null);
    }
  };

  const preparing = orders.filter((order) => order.status === "preparing");
  const visible = preparing.filter(
    (order) => station === "all" || order.pricing.lines.some((line) => line.station === station),
  );

  return (
    <main className="flex min-h-screen flex-col bg-neutral-50 p-4 text-brand-ink lg:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-brand-red p-5 text-white shadow-lg">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-brand-yellow">Staff only</p>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Kitchen display</h1>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-sm font-semibold text-white/90" htmlFor="kds-role">
            Acting as
          </label>
          <select
            id="kds-role"
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
            className="min-h-11 rounded-xl border border-white/40 bg-white/15 px-3 font-bold text-white"
          >
            <option value="kitchen" className="text-neutral-900">
              kitchen
            </option>
            <option value="manager" className="text-neutral-900">
              manager
            </option>
          </select>
        </div>
      </header>

      {error && (
        <div role="alert" className="mt-3 rounded-2xl bg-red-50 p-3 font-semibold text-red-800">
          {error}
        </div>
      )}

      <nav className="no-scrollbar mt-4 flex gap-2 overflow-x-auto" aria-label="Kitchen stations">
        {STATIONS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={station === value}
            onClick={() => setStation(value)}
            className={cn(
              "min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold uppercase tracking-wide",
              station === value
                ? "border-brand-red bg-brand-red text-white"
                : "border-neutral-300 bg-white text-neutral-700 hover:border-brand-red",
            )}
          >
            {value}
          </button>
        ))}
      </nav>

      {visible.length === 0 ? (
        <p className="flex flex-1 items-center justify-center text-2xl text-neutral-400">
          No preparing orders for this station.
        </p>
      ) : (
        <section className="mt-4 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3" aria-live="polite">
          {visible.map((order) => {
            const minutes = ageMinutes(order.createdAt);
            const lines = order.pricing.lines.filter(
              (line) => station === "all" || line.station === station,
            );
            return (
              <article key={order.orderId} className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
                <header className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-4xl font-black tabular-nums">#{order.orderNumberDisplay}</p>
                    <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      {order.orderType} · {order.orderNumberDisplay}
                    </p>
                  </div>
                  <span className={cn("rounded-full px-3 py-1 text-sm font-black tabular-nums", ageTone(minutes))}>
                    {minutes} min
                  </span>
                </header>
                <ul className="mt-3 space-y-2">
                  {lines.map((line) => (
                    <li key={line.lineId} className="flex gap-3 rounded-xl border border-neutral-100 bg-neutral-50 p-3">
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-white">
                        <LoadingImage src={line.image} alt="" className="h-full w-full object-cover" />
                      </div>
                      <div className="min-w-0">
                      <p className="font-bold">
                        {line.quantity}× {line.name}
                      </p>
                      {line.optionNames.length > 0 && (
                        <p className="text-xs text-neutral-600">{line.optionNames.join(", ")}</p>
                      )}
                      {line.notes && <p className="text-xs font-semibold italic text-brand-red">{line.notes}</p>}
                      <span className="mt-1 inline-block rounded bg-neutral-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-neutral-600">
                        {line.station}
                      </span>
                      </div>
                    </li>
                  ))}
                </ul>
                <Button
                  className="mt-3 w-full"
                  size="lg"
                  disabled={busyId === order.orderId}
                  onClick={() => void bump(order)}
                >
                  {busyId === order.orderId ? "Bumping…" : "Bump to ready"}
                </Button>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
