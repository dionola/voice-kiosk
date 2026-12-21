"use client";

import { useEffect, useState } from "react";
import type { BoardOrder } from "@kiosk/contracts";

import type { RealtimeApi } from "@kiosk/realtime";

import type { BoardApi } from "./api";

export function BoardApp({ api, realtime }: { api: BoardApi; realtime?: RealtimeApi }) {
  const [orders, setOrders] = useState<BoardOrder[]>([]);
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const next = await api.listBoard();
        if (!active) return;
        setOrders(next);
        setConnected(true);
      } catch {
        if (active) setConnected(false);
      }
    };
    void load();
    const timer = realtime ? null : setInterval(() => void load(), 2000);
    const unsubscribe = realtime?.subscribe(() => void load());
    return () => {
      active = false;
      if (timer) clearInterval(timer);
      unsubscribe?.();
    };
  }, [api, realtime]);

  const preparing = orders.filter((order) => order.status === "preparing");
  const ready = orders.filter((order) => order.status === "ready");

  return (
    <main className="flex min-h-screen flex-col bg-neutral-950 p-6 text-white lg:p-10">
      <header className="flex items-center justify-between border-b border-white/10 pb-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-brand-yellow">Jollibee</p>
          <h1 className="text-4xl font-black tracking-tight sm:text-6xl">Order status</h1>
        </div>
        <span className="flex items-center gap-2 text-sm font-semibold text-white/60">
          <span
            aria-hidden="true"
            className={`h-3 w-3 rounded-full ${connected ? "bg-green-400" : "bg-red-500"}`}
          />
          {connected ? "Live" : "Reconnecting"}
        </span>
      </header>
      <div className="grid flex-1 gap-6 pt-6 lg:grid-cols-2">
        <Column title="Preparing" tone="preparing" orders={preparing} />
        <Column title="Ready to serve" tone="ready" orders={ready} />
      </div>
    </main>
  );
}

function Column({
  title,
  tone,
  orders,
}: {
  title: string;
  tone: "preparing" | "ready";
  orders: BoardOrder[];
}) {
  return (
    <section className="rounded-3xl border border-white/10 bg-white/5 p-5">
      <h2 className="mb-4 text-2xl font-black uppercase tracking-wide text-white/80">{title}</h2>
      {orders.length === 0 ? (
        <p className="py-16 text-center text-xl text-white/40">Waiting for orders…</p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {orders.map((order) => (
            <li
              key={order.orderId}
              className={
                tone === "ready"
                  ? "rounded-2xl bg-green-400 p-5 text-neutral-950 shadow-lg shadow-green-500/20"
                  : "rounded-2xl bg-amber-300 p-5 text-neutral-950 shadow-lg shadow-amber-500/20"
              }
            >
              <span className="block text-5xl font-black tabular-nums">#{order.orderNumberDisplay}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
