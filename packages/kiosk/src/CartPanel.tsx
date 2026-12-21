"use client";

import type { CartView, OrderType } from "@kiosk/contracts";
import { Button, QuantityStepper, formatMoney } from "@kiosk/ui";

export function CartPanel({
  cart,
  orderType,
  busy,
  onOrderType,
  onQuantity,
  onRemove,
  onClear,
  onCheckout,
  sms,
  onClose,
}: {
  cart: CartView;
  orderType: OrderType;
  busy: boolean;
  onOrderType: (value: OrderType) => void;
  onQuantity: (lineId: string, quantity: number) => void;
  onRemove: (lineId: string) => void;
  onClear: () => void;
  onCheckout: () => void;
  onClose?: () => void;
  sms?: {
    phone: string;
    consent: boolean;
    onPhone: (value: string) => void;
    onConsent: (value: boolean) => void;
  };
}) {
  const lines = cart.pricing.lines;
  return (
    <aside className="flex h-full flex-col rounded-3xl border border-neutral-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-neutral-200 p-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-red">Your order</p>
          <h2 className="text-2xl font-black">Cart</h2>
        </div>
        <div className="flex items-center gap-1">
          {lines.length > 0 && (
            <Button variant="ghost" size="md" onClick={onClear}>
              Clear
            </Button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cart"
              className="flex h-11 w-11 items-center justify-center rounded-full text-2xl text-neutral-400 hover:bg-red-50 hover:text-brand-red"
            >
              ×
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {lines.length === 0 && (
          <p className="rounded-2xl bg-neutral-50 p-5 text-neutral-500">
            Tap a menu item to start your order.
          </p>
        )}
        {lines.map((line) => (
          <div key={line.lineId} className="rounded-2xl border border-neutral-200 p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold leading-tight">{line.name}</p>
                {line.optionNames.length > 0 && (
                  <p className="text-xs text-neutral-500">{line.optionNames.join(", ")}</p>
                )}
                {line.notes && <p className="text-xs italic text-neutral-500">“{line.notes}”</p>}
              </div>
              <button
                type="button"
                onClick={() => onRemove(line.lineId)}
                className="text-sm font-semibold text-neutral-400 hover:text-brand-red"
              >
                Remove
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <QuantityStepper
                value={line.quantity}
                onChange={(value) => onQuantity(line.lineId, value)}
              />
              <span className="font-black">{formatMoney(line.lineTotal)}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-4 border-t border-neutral-200 p-5">
        {sms && (
          <div className="space-y-2 rounded-2xl bg-neutral-50 p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
              SMS updates (optional)
            </p>
            <input
              aria-label="Mobile number for SMS updates"
              value={sms.phone}
              onChange={(event) => sms.onPhone(event.target.value)}
              placeholder="+63 917 123 4567"
              inputMode="tel"
              maxLength={20}
              className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
            />
            <label className="flex items-start gap-2 text-xs text-neutral-600">
              <input
                type="checkbox"
                checked={sms.consent}
                onChange={(event) => sms.onConsent(event.target.checked)}
                className="mt-0.5 h-4 w-4"
              />
              I agree to receive one SMS when this order is ready.
            </label>
          </div>
        )}
        <label className="block space-y-1">
          <span className="text-xs font-bold uppercase tracking-wide text-neutral-500">Order type</span>
          <select
            value={orderType}
            onChange={(event) => onOrderType(event.target.value as OrderType)}
            className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-3 text-base font-semibold"
          >
            <option value="dine-in">Dine in</option>
            <option value="take-out">Take out</option>
          </select>
        </label>
        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-neutral-500">
            <span>Subtotal</span>
            <span>{formatMoney(cart.pricing.subtotal)}</span>
          </div>
          <div className="flex justify-between text-lg font-black">
            <span>Total</span>
            <span>{formatMoney(cart.pricing.total)}</span>
          </div>
        </div>
        <Button
          size="lg"
          className="w-full"
          disabled={lines.length === 0 || busy}
          onClick={onCheckout}
        >
          {busy ? "Placing order…" : "Place order"}
        </Button>
      </div>
    </aside>
  );
}
