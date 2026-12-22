"use client";

import { useEffect, useState } from "react";
import type { OrderStatus, OrderView } from "@kiosk/contracts";
import { PrintButton, Receipt } from "@kiosk/receipt";
import { cn } from "@kiosk/ui";

import type { StatusApi } from "./api";

const STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: "placed", label: "Placed" },
  { status: "preparing", label: "Preparing" },
  { status: "ready", label: "Ready" },
  { status: "served", label: "Served" },
];

function stepIndex(status: OrderStatus): number {
  return STEPS.findIndex((step) => step.status === status);
}

export function OrderStatusApp({
  api,
  orderId,
  token,
}: {
  api: StatusApi;
  orderId: string;
  token: string;
}) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const next = await api.getOrder(orderId, token);
        if (active) {
          setOrder(next);
          setError(null);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load the order");
      }
    };
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, orderId, token]);

  if (error && !order) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6 text-center text-red-700">
        {error}
      </main>
    );
  }
  if (!order) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6 text-neutral-500">
        Loading your order…
      </main>
    );
  }

  const current = stepIndex(order.status);
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col gap-5 p-5">
      <header className="rounded-3xl bg-brand-red p-6 text-white shadow-lg">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-yellow">Jollibee</p>
        <h1 className="text-4xl font-black">Order #{order.orderNumberDisplay}</h1>
        <p className="mt-1 text-white/80">
          {order.orderType === "dine-in" ? "Dine in" : "Take out"}
          {order.tableId ? ` · Table ${order.tableId}` : ""}
        </p>
      </header>

      {error && (
        <p role="status" className="rounded-2xl bg-neutral-100 p-3 text-center text-sm font-semibold text-neutral-600">
          Reconnecting. This is the last update we received.
        </p>
      )}

      {order.status === "cancelled" ? (
        <p className="rounded-2xl bg-red-50 p-4 font-semibold text-red-800">
          This order was cancelled{order.cancelReason ? `: ${order.cancelReason}` : "."}
        </p>
      ) : (
        <ol className="grid grid-cols-4 gap-2" aria-label="Order progress">
          {STEPS.map((step, index) => (
            <li key={step.status} className="text-center">
              <span
                className={cn(
                  "mx-auto flex h-10 w-10 items-center justify-center rounded-full text-sm font-black",
                  index <= current ? "bg-brand-red text-white" : "bg-neutral-200 text-neutral-500",
                )}
              >
                {index + 1}
              </span>
              <span className="mt-1 block text-xs font-bold uppercase tracking-wide text-neutral-500">
                {step.label}
              </span>
            </li>
          ))}
        </ol>
      )}

      {order.paymentStatus === "unpaid" && order.status !== "cancelled" && (
        <p className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">
          Please pay at the counter. Your order will start once payment is recorded.
        </p>
      )}

      {order.notifications.length > 0 && (
        <p className="rounded-2xl bg-green-50 p-4 text-sm font-semibold text-green-900">
          SMS sent to {order.notifications[0].toMasked}: “{order.notifications[0].message}”
        </p>
      )}

      <Receipt order={order} />
      <div className="no-print">
        <PrintButton label="Print / save receipt" />
      </div>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-1 text-neutral-600">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
