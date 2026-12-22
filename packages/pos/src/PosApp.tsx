"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DiscountGrant,
  OrderEvent,
  OrderStatus,
  OrderView,
  PaymentTender,
  Role,
} from "@kiosk/contracts";
import { Button, cn } from "@kiosk/ui";

import type { RealtimeApi } from "@kiosk/realtime";

import { ApiError } from "./errors";
import type { PosApi } from "./api";
import {
  loadQueue,
  newMutationId,
  saveQueue,
  type QueuedMutation,
} from "./queue";
import { DiscountModal } from "./DiscountModal";
import { OrderCard } from "./OrderCard";
import { PaymentModal } from "./PaymentModal";
import { QrPaymentModal } from "./QrPaymentModal";
import { ReceiptModal } from "./ReceiptModal";

const FILTERS: Array<{ label: string; value: "all" | OrderStatus }> = [
  { label: "All", value: "all" },
  { label: "Placed", value: "placed" },
  { label: "Preparing", value: "preparing" },
  { label: "Ready", value: "ready" },
];

const ROLES: Role[] = ["cashier", "kitchen", "manager"];

const NEXT_STATUS: Partial<Record<OrderEvent, OrderStatus>> = {
  start_preparing: "preparing",
  mark_ready: "ready",
  mark_served: "served",
  complete: "completed",
  cancel: "cancelled",
};

function optimistic(order: OrderView, event: OrderEvent): OrderView {
  const paymentStatus =
    event === "pay" ? "paid" : event === "refund" ? "refunded" : event === "void" ? "voided" : order.paymentStatus;
  return {
    ...order,
    status: NEXT_STATUS[event] ?? order.status,
    paymentStatus,
    updatedAt: new Date().toISOString(),
  };
}

async function replayMutation(api: PosApi, item: QueuedMutation): Promise<void> {
  if (item.kind === "transition") {
    await api.transition(item.orderId, item.event, item.expectedVersion, item.role, item.reason);
    return;
  }
  if (item.kind === "payment") {
    await api.recordPayment(item.orderId, item.tenders, item.expectedVersion, item.role);
    return;
  }
  await api.applyDiscount(item.orderId, item.discount, item.expectedVersion, item.role);
}

export function PosApp({ api, realtime }: { api: PosApi; realtime?: RealtimeApi }) {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [role, setRole] = useState<Role>("cashier");
  const [filter, setFilter] = useState<"all" | OrderStatus>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [payOrder, setPayOrder] = useState<OrderView | null>(null);
  const [discountOrder, setDiscountOrder] = useState<OrderView | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<OrderView | null>(null);
  const [qrOrder, setQrOrder] = useState<OrderView | null>(null);
  const [queue, setQueue] = useState<QueuedMutation[]>([]);
  const [online, setOnline] = useState(true);
  const [replaying, setReplaying] = useState(false);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [retryTick, setRetryTick] = useState(0);
  const replayingRef = useRef(false);
  const mountedRef = useRef(true);
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);

  const refresh = useCallback(async () => {
    try {
      setOrders(await api.listOrders(role));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load orders");
    }
  }, [api, role]);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setQueue(loadQueue());
    setOnline(window.navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  const enqueue = useCallback((mutation: QueuedMutation, order: OrderView, event?: OrderEvent) => {
    const next = [...loadQueue(), mutation];
    saveQueue(next);
    setQueue(next);
    if (event) {
      setOrders((current) =>
        current.map((item) => (item.orderId === order.orderId ? optimistic(item, event) : item)),
      );
    }
    setError("Saved offline. It will sync when the connection returns.");
  }, []);

  useEffect(() => {
    if (!online || replayingRef.current) return;
    const pending = loadQueue();
    if (pending.length === 0) return;
    // One run at a time, to the end: a role change or a retry must not leave it half done.
    replayingRef.current = true;
    setReplaying(true);
    void (async () => {
      const failed: string[] = [];
      for (const item of pending) {
        if (!mountedRef.current) break;
        try {
          await replayMutation(api, item);
        } catch (error) {
          if (error instanceof ApiError && error.network) break;
          failed.push(`${item.kind} · ${item.orderId}: ${error instanceof Error ? error.message : "failed"}`);
        }
        // Read again: the cashier may have queued more while this one was sending.
        const left = loadQueue().filter((queued) => queued.id !== item.id);
        saveQueue(left);
        setQueue(left);
      }
      replayingRef.current = false;
      if (!mountedRef.current) return;
      setConflicts(failed);
      setReplaying(false);
      await refreshRef.current();
    })();
  }, [online, retryTick, api]);

  useEffect(() => {
    if (!online || queue.length === 0) return;
    const timer = setInterval(() => setRetryTick((tick) => tick + 1), 15000);
    return () => clearInterval(timer);
  }, [online, queue.length]);

  useEffect(() => {
    void refresh();
    if (realtime) return realtime.subscribe(() => void refresh());
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [refresh, realtime]);

  const act = async (order: OrderView, event: OrderEvent) => {
    let reason: string | null = null;
    if (event === "cancel" || event === "refund" || event === "void") {
      reason = window.prompt(`Reason for ${event}?`);
      if (!reason) return;
    }
    setBusyId(order.orderId);
    setError(null);
    try {
      const updated = await api.transition(order.orderId, event, order.version, role, reason);
      setOrders((current) => current.map((item) => (item.orderId === updated.orderId ? updated : item)));
    } catch (caught) {
      if (caught instanceof ApiError && caught.network) {
        enqueue(
          {
            id: newMutationId(),
            kind: "transition",
            orderId: order.orderId,
            event,
            expectedVersion: order.version,
            role,
            reason,
          },
          order,
          event,
        );
        return;
      }
      setError(caught instanceof Error ? caught.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  const replaceOrder = (updated: OrderView) =>
    setOrders((current) => current.map((item) => (item.orderId === updated.orderId ? updated : item)));

  const takePayment = async (tenders: PaymentTender[]) => {
    if (!payOrder) return;
    setBusyId(payOrder.orderId);
    setError(null);
    try {
      const updated = await api.recordPayment(
        payOrder.orderId,
        tenders,
        payOrder.version,
        role,
      );
      replaceOrder(updated);
      setPayOrder(null);
      setReceiptOrder(updated);
    } catch (reason) {
      if (reason instanceof ApiError && reason.network) {
        enqueue(
          {
            id: newMutationId(),
            kind: "payment",
            orderId: payOrder.orderId,
            tenders,
            expectedVersion: payOrder.version,
            role,
          },
          payOrder,
          "pay",
        );
        setPayOrder(null);
        return;
      }
      setError(reason instanceof Error ? reason.message : "Payment failed");
    } finally {
      setBusyId(null);
    }
  };

  const applyDiscount = async (discount: DiscountGrant) => {
    if (!discountOrder) return;
    setBusyId(discountOrder.orderId);
    setError(null);
    try {
      const updated = await api.applyDiscount(
        discountOrder.orderId,
        discount,
        discountOrder.version,
        role,
      );
      replaceOrder(updated);
      setDiscountOrder(null);
    } catch (reason) {
      if (reason instanceof ApiError && reason.network) {
        enqueue(
          {
            id: newMutationId(),
            kind: "discount",
            orderId: discountOrder.orderId,
            discount,
            expectedVersion: discountOrder.version,
            role,
          },
          discountOrder,
        );
        setDiscountOrder(null);
        return;
      }
      setError(reason instanceof Error ? reason.message : "Could not apply discount");
    } finally {
      setBusyId(null);
    }
  };

  const visible = filter === "all" ? orders : orders.filter((order) => order.status === filter);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-4 p-4 lg:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-brand-red p-5 text-white shadow-lg">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-yellow">Staff POS</p>
          <h1 className="text-3xl font-black tracking-tight">Counter queue</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm font-semibold text-white/70" htmlFor="role">
            Acting as
          </label>
          <select
            id="role"
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
            className="min-h-11 rounded-xl border border-white/20 bg-white/10 px-3 font-bold text-white"
          >
            {ROLES.map((value) => (
              <option key={value} value={value} className="text-neutral-900">
                {value}
              </option>
            ))}
          </select>
          <Button variant="secondary" onClick={() => void refresh()}>
            Refresh
          </Button>
        </div>
      </header>

      {(!online || queue.length > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <strong>{online ? "Syncing offline actions" : "Offline mode"}</strong>
          <span className="text-sm">
            {queue.length} action{queue.length === 1 ? "" : "s"} queued for replay
            {replaying ? " · replaying…" : ""}.
          </span>
          {online && queue.length > 0 && !replaying && (
            <Button variant="secondary" size="md" onClick={() => setRetryTick((tick) => tick + 1)}>
              Retry now
            </Button>
          )}
        </div>
      )}

      {conflicts.length > 0 && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">
          <p className="font-bold">{conflicts.length} queued action(s) conflicted and need review:</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {conflicts.map((conflict) => (
              <li key={conflict}>{conflict}</li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </div>
      )}

      <nav className="no-scrollbar flex gap-2 overflow-x-auto" aria-label="Order filters">
        {FILTERS.map((option) => {
          const count =
            option.value === "all"
              ? orders.length
              : orders.filter((order) => order.status === option.value).length;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
              className={cn(
                "min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold",
                filter === option.value
                  ? "border-brand-red bg-brand-red text-white"
                  : "border-neutral-200 bg-white text-neutral-700",
              )}
            >
              {option.label} <span className="opacity-70">{count}</span>
            </button>
          );
        })}
      </nav>

      {visible.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-neutral-300 p-10 text-center text-neutral-500">
          No orders in this view. Place a kiosk order to see it here.
        </p>
      ) : (
        <section className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3" aria-live="polite">
          {visible.map((order) => (
            <OrderCard
              key={order.orderId}
              order={order}
              role={role}
              busy={busyId === order.orderId}
              onAction={(event) => void act(order, event)}
              onPay={() => setPayOrder(order)}
              onDiscount={() => setDiscountOrder(order)}
              onReceipt={() => setReceiptOrder(order)}
            />
          ))}
        </section>
      )}

      {payOrder && (
        <PaymentModal
          order={payOrder}
          busy={busyId === payOrder.orderId}
          onClose={() => setPayOrder(null)}
          onSubmit={(tenders) => void takePayment(tenders)}
          onQr={() => {
            setQrOrder(payOrder);
            setPayOrder(null);
          }}
        />
      )}
      {discountOrder && (
        <DiscountModal
          order={discountOrder}
          busy={busyId === discountOrder.orderId}
          onClose={() => setDiscountOrder(null)}
          onSubmit={(discount) => void applyDiscount(discount)}
        />
      )}
      {qrOrder && (
        <QrPaymentModal
          api={api}
          order={qrOrder}
          role={role}
          onClose={() => setQrOrder(null)}
          onPaid={(updated) => {
            replaceOrder(updated);
            setQrOrder(null);
            setReceiptOrder(updated);
          }}
        />
      )}
      {receiptOrder && (
        <ReceiptModal order={receiptOrder} onClose={() => setReceiptOrder(null)} />
      )}
    </main>
  );
}
