"use client";

import type { OrderCreatedResponse } from "@kiosk/contracts";
import { Button, formatMoney } from "@kiosk/ui";

export function OrderConfirmation({
  created,
  onNewOrder,
}: {
  created: OrderCreatedResponse;
  onNewOrder: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col items-center justify-center gap-6 p-6 text-center">
      <p className="text-sm font-bold uppercase tracking-[0.2em] text-brand-red">Order placed</p>
      <div className="rounded-full bg-brand-red px-10 py-8 text-white shadow-xl">
        <p className="text-sm font-semibold uppercase tracking-wide">Queue number</p>
        <p className="text-7xl font-black tabular-nums">{created.order.orderNumberDisplay}</p>
      </div>
      <div className="space-y-1">
        <h1 className="text-3xl font-black">Salamat! Your order is in.</h1>
        <p className="text-neutral-600">
          {created.order.orderType === "dine-in" ? "Dine in" : "Take out"}
          {created.order.tableId ? ` · Table ${created.order.tableId}` : ""} ·{" "}
          {formatMoney(created.order.pricing.total)}
        </p>
        <p className="text-sm text-neutral-500">
          {created.order.paymentStatus === "unpaid"
            ? "Please pay at the counter. Your order starts once payment is recorded."
            : "Watch the board for “Preparing” and “Ready to serve”."}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <a
          href={`/status?order=${created.order.orderId}&token=${encodeURIComponent(created.token)}`}
          className="inline-flex min-h-14 items-center rounded-xl border border-neutral-300 bg-white px-6 text-base font-bold text-neutral-900 hover:bg-neutral-50"
        >
          Track this order
        </a>
        <Button size="lg" onClick={onNewOrder}>
          Start another order
        </Button>
      </div>
    </div>
  );
}
