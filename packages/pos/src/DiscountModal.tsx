"use client";

import { useState } from "react";
import type { DiscountGrant, DiscountType, OrderView } from "@kiosk/contracts";
import { Button, formatMoney } from "@kiosk/ui";

export function DiscountModal({
  order,
  busy,
  onClose,
  onSubmit,
}: {
  order: OrderView;
  busy: boolean;
  onClose: () => void;
  onSubmit: (discount: DiscountGrant) => void;
}) {
  const [type, setType] = useState<DiscountType>("senior");
  const [idNumber, setIdNumber] = useState("");
  const [name, setName] = useState("");
  const [covers, setCovers] = useState(1);
  const [diners, setDiners] = useState(1);
  const valid = idNumber.trim().length > 0 && name.trim().length > 0 && covers <= diners;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-5 shadow-2xl">
        <header className="flex items-start justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-red">Discount</p>
            <h2 className="text-2xl font-black">Senior / PWD</h2>
            <p className="text-sm text-neutral-500">
              Order #{order.orderNumberDisplay} · {formatMoney(order.pricing.total)}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close discount" className="text-2xl text-neutral-400">
            ×
          </button>
        </header>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold uppercase text-neutral-500">
            Type
            <select
              value={type}
              onChange={(event) => setType(event.target.value as DiscountType)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            >
              <option value="senior">Senior citizen</option>
              <option value="pwd">PWD</option>
            </select>
          </label>
          <label className="text-xs font-bold uppercase text-neutral-500">
            ID number
            <input
              aria-label="ID number"
              value={idNumber}
              onChange={(event) => setIdNumber(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
              maxLength={80}
            />
          </label>
          <label className="text-xs font-bold uppercase text-neutral-500 sm:col-span-2">
            Name on ID
            <input
              aria-label="Name on ID"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
              maxLength={120}
            />
          </label>
          <label className="text-xs font-bold uppercase text-neutral-500">
            Covers
            <input
              type="number"
              min={1}
              max={20}
              value={covers}
              onChange={(event) => setCovers(Number(event.target.value))}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            />
          </label>
          <label className="text-xs font-bold uppercase text-neutral-500">
            Diners
            <input
              type="number"
              min={1}
              max={50}
              value={diners}
              onChange={(event) => setDiners(Number(event.target.value))}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            />
          </label>
        </div>
        <p className="rounded-xl bg-neutral-50 p-3 text-xs text-neutral-600">
          VAT is removed first, then 20% is applied to the VAT-exclusive amount. The receipt records the
          ID for BIR purposes.
        </p>
        {!valid && <p className="text-sm font-semibold text-red-700">Enter the ID and name; covers cannot exceed diners.</p>}
        <Button
          size="lg"
          className="w-full"
          disabled={!valid || busy}
          onClick={() => onSubmit({ type, idNumber: idNumber.trim(), name: name.trim(), covers, diners })}
        >
          {busy ? "Applying…" : "Apply discount"}
        </Button>
      </div>
    </div>
  );
}
