"use client";

import { useMemo, useState } from "react";
import type { OrderView, PaymentMethod, PaymentTender } from "@kiosk/contracts";
import { Button, formatMoney } from "@kiosk/ui";

interface TenderRow {
  method: PaymentMethod;
  amount: number;
  tendered: number;
}

function fromPesos(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
}

export function PaymentModal({
  order,
  busy,
  onClose,
  onSubmit,
  onQr,
}: {
  order: OrderView;
  busy: boolean;
  onClose: () => void;
  onSubmit: (tenders: PaymentTender[]) => void;
  onQr: () => void;
}) {
  const [rows, setRows] = useState<TenderRow[]>([
    { method: "cash", amount: order.pricing.total, tendered: order.pricing.total },
  ]);

  const applied = rows.reduce((sum, row) => sum + row.amount, 0);
  const change = rows.reduce((sum, row) => sum + Math.max(0, row.tendered - row.amount), 0);
  const remaining = order.pricing.total - applied;
  const valid = applied === order.pricing.total && remaining === 0;

  const summary = useMemo(
    () => [
      { label: "Total", value: formatMoney(order.pricing.total) },
      { label: "Applied", value: formatMoney(applied) },
      { label: "Remaining", value: formatMoney(Math.max(0, remaining)) },
      { label: "Change", value: formatMoney(change) },
    ],
    [applied, change, order.pricing.total, remaining],
  );

  const update = (index: number, patch: Partial<TenderRow>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const addTender = () => {
    setRows((current) => [
      ...current,
      { method: remaining > 0 ? "gcash" : "cash", amount: Math.max(0, remaining), tendered: Math.max(0, remaining) },
    ]);
  };

  const submit = () => {
    onSubmit(
      rows.map((row) => ({
        method: row.method,
        amount: row.amount,
        tendered: row.method === "cash" ? row.tendered : null,
      })),
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-xl space-y-4 rounded-3xl bg-white p-5 shadow-2xl">
        <header className="flex items-start justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-red">Take payment</p>
            <h2 className="text-2xl font-black">Order #{order.orderNumberDisplay}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close payment" className="text-2xl text-neutral-400">
            ×
          </button>
        </header>
        <div className="space-y-3">
          {rows.map((row, index) => (
            <div key={index} className="rounded-2xl border border-neutral-200 p-3">
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Tender ${index + 1} method`}
                  value={row.method}
                  onChange={(event) => update(index, { method: event.target.value as PaymentMethod })}
                  className="min-h-11 flex-1 rounded-xl border border-neutral-300 px-3 font-semibold"
                >
                  <option value="cash">Cash</option>
                  <option value="gcash">GCash</option>
                  <option value="maya">Maya</option>
                  <option value="other">Other</option>
                </select>
                <button
                  type="button"
                  onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  disabled={rows.length === 1}
                  className="text-sm font-semibold text-neutral-400 disabled:opacity-30"
                >
                  Remove
                </button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="text-xs font-bold uppercase text-neutral-500">
                  Applied
                  <input
                    aria-label={`Tender ${index + 1} amount`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.amount / 100}
                    onChange={(event) => update(index, { amount: fromPesos(event.target.value) })}
                    className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm font-semibold"
                  />
                </label>
                {row.method === "cash" && (
                  <label className="text-xs font-bold uppercase text-neutral-500">
                    Cash tendered
                    <input
                      aria-label={`Tender ${index + 1} cash tendered`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.tendered / 100}
                      onChange={(event) => update(index, { tendered: fromPesos(event.target.value) })}
                      className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm font-semibold"
                    />
                  </label>
                )}
              </div>
            </div>
          ))}
          <Button variant="secondary" onClick={addTender} disabled={remaining <= 0}>
            Add another tender
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-neutral-50 p-3 text-sm sm:grid-cols-4">
          {summary.map((item) => (
            <div key={item.label}>
              <p className="text-[10px] font-bold uppercase text-neutral-500">{item.label}</p>
              <p className="font-black">{item.value}</p>
            </div>
          ))}
        </div>
        {!valid && (
          <p className="text-sm font-semibold text-red-700">
            Tender total must equal the order total before confirming.
          </p>
        )}
        <div className="flex flex-col gap-2">
          <Button size="lg" className="w-full" disabled={!valid || busy} onClick={submit}>
            {busy ? "Recording payment…" : "Confirm payment"}
          </Button>
          <Button variant="secondary" onClick={onQr}>
            Use GCash / Maya QR
          </Button>
        </div>
      </div>
    </div>
  );
}
