"use client";

import type { OrderStatus, OrderView, Role } from "@kiosk/contracts";
import { Button, cn, formatMoney } from "@kiosk/ui";

const STATUS_STYLE: Record<OrderStatus, string> = {
  placed: "bg-amber-100 text-amber-800",
  preparing: "bg-blue-100 text-blue-800",
  ready: "bg-green-100 text-green-800",
  served: "bg-neutral-200 text-neutral-700",
  completed: "bg-neutral-200 text-neutral-700",
  cancelled: "bg-red-100 text-red-800",
};

function ageLabel(createdAt: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  return minutes < 1 ? "just now" : `${minutes} min`;
}

export function OrderCard({
  order,
  role,
  busy,
  onAction,
  onPay,
  onDiscount,
  onReceipt,
}: {
  order: OrderView;
  role: Role;
  busy: boolean;
  onAction: (
    event: "start_preparing" | "mark_ready" | "mark_served" | "cancel" | "refund" | "void",
  ) => void;
  onPay: () => void;
  onDiscount: () => void;
  onReceipt: () => void;
}) {
  const unpaid = order.paymentStatus === "unpaid";
  const canStart = !unpaid || order.payLaterAllowed;
  const manager = role === "manager";
  const canPay = role !== "kitchen";
  const canReady = role !== "cashier";
  const canServe = role !== "kitchen";
  const canCancel = role === "cashier" ? order.status === "placed" && !unpaid : manager;
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-3xl font-black tabular-nums">#{order.orderNumberDisplay}</p>
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
            {order.orderType} · {ageLabel(order.createdAt)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={cn("rounded-full px-3 py-1 text-xs font-bold uppercase", STATUS_STYLE[order.status])}>
            {order.status}
          </span>
          <span className="text-xs font-semibold text-neutral-500">
            {order.paymentStatus === "paid" ? "Paid" : order.paymentStatus}
          </span>
        </div>
      </header>
      <ul className="space-y-1 text-sm">
        {order.pricing.lines.map((line) => (
          <li key={line.lineId} className="flex justify-between gap-2">
            <span>
              {line.quantity}× {line.name}
              {line.optionNames.length > 0 && (
                <span className="block text-xs text-neutral-500">{line.optionNames.join(", ")}</span>
              )}
              {line.notes && <span className="block text-xs italic text-neutral-500">{line.notes}</span>}
            </span>
            <span className="font-semibold">{formatMoney(line.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between border-t border-neutral-100 pt-2">
        <span className="font-black">{formatMoney(order.pricing.total)}</span>
        <div className="flex flex-wrap justify-end gap-2">
          {unpaid && canPay && (
            <>
              <Button size="md" variant="ghost" disabled={busy} onClick={onDiscount}>
                Senior/PWD
              </Button>
              <Button size="md" variant="secondary" disabled={busy} onClick={onPay}>
                Take payment
              </Button>
            </>
          )}
          {!unpaid && canPay && (
            <Button size="md" variant="ghost" disabled={busy} onClick={onReceipt}>
              Receipt
            </Button>
          )}
          {order.status === "placed" && (
            <Button
              size="md"
              disabled={busy || !canStart}
              onClick={() => onAction("start_preparing")}
            >
              {canStart ? "Start preparing" : "Collect payment first"}
            </Button>
          )}
          {order.status === "preparing" && canReady && (
            <Button size="md" disabled={busy} onClick={() => onAction("mark_ready")}>
              Mark ready
            </Button>
          )}
          {order.status === "ready" && canServe && (
            <Button size="md" variant="secondary" disabled={busy} onClick={() => onAction("mark_served")}>
              Mark served
            </Button>
          )}
          {canCancel && (
            <Button size="md" variant="ghost" disabled={busy} onClick={() => onAction("cancel")}>
              Cancel
            </Button>
          )}
          {manager && order.paymentStatus === "paid" && order.status !== "cancelled" && (
            <Button size="md" variant="danger" disabled={busy} onClick={() => onAction("refund")}>
              Refund
            </Button>
          )}
          {manager && order.paymentStatus === "unpaid" && (
            <Button size="md" variant="danger" disabled={busy} onClick={() => onAction("void")}>
              Void
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
