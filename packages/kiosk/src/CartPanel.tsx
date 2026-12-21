"use client";

import type { CartView, OrderType } from "@kiosk/contracts";
import { Button, LoadingImage, QuantityStepper, formatMoney } from "@kiosk/ui";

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
      <div className="flex items-center justify-between border-b border-neutral-200 p-5 md:p-8">
        <div>
          <h2 className="text-2xl font-black md:text-5xl">Your order</h2>
        </div>
        <div className="flex items-center gap-1">
          {lines.length > 0 && (
            <Button variant="ghost" size="md" className="md:min-h-14 md:!text-2xl" onClick={onClear}>
              Clear
            </Button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cart"
              className="flex h-11 w-11 items-center justify-center rounded-full text-2xl md:h-16 md:w-16 md:text-5xl text-neutral-400 hover:bg-red-50 hover:text-brand-red"
            >
              ×
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 md:space-y-4 md:p-6">
        {lines.length === 0 && (
          <p className="rounded-2xl bg-neutral-50 p-5 text-base text-neutral-500 md:p-8 md:text-2xl">
            Tap a menu item to start your order.
          </p>
        )}
        {lines.map((line) => (
          <div
            key={line.lineId}
            className="flex gap-3 rounded-3xl border border-neutral-200 p-3 md:gap-6 md:p-5"
          >
            <div className="h-20 w-20 shrink-0 md:h-44 md:w-44 overflow-hidden rounded-2xl bg-neutral-50">
              <LoadingImage
                src={line.image}
                alt={line.name}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-base font-bold leading-tight md:text-4xl">{line.name}</p>
                  {line.optionNames.length > 0 && (
                    <p className="mt-1 text-xs text-neutral-500 md:text-xl">{line.optionNames.join(", ")}</p>
                  )}
                  {line.notes && (
                    <p className="mt-1 text-xs italic text-neutral-500 md:text-xl">“{line.notes}”</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onRemove(line.lineId)}
                  className="min-h-11 px-2 text-sm font-semibold md:min-h-14 md:px-3 md:text-2xl text-neutral-500 hover:text-brand-red"
                >
                  Remove
                </button>
              </div>
              <div className="flex items-center justify-between">
                <QuantityStepper
                  responsive
                  value={line.quantity}
                  onChange={(value) => onQuantity(line.lineId, value)}
                />
                <span className="text-lg font-black md:text-4xl">{formatMoney(line.lineTotal)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-4 border-t border-neutral-200 p-5 md:space-y-6 md:p-8">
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
        <div role="radiogroup" aria-label="Order type" className="flex justify-center gap-4 md:gap-8">
          {(
            [
              { value: "dine-in", label: "Dine in", icon: <DineInIcon /> },
              { value: "take-out", label: "Take out", icon: <TakeOutIcon /> },
            ] as const
          ).map((option) => {
            const active = orderType === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onOrderType(option.value)}
                className={`flex h-28 w-28 flex-col items-center justify-center gap-2 rounded-3xl border-2 text-base font-bold transition md:h-56 md:w-56 md:gap-4 md:border-4 md:text-3xl ${
                  active
                    ? "border-brand-red bg-brand-red text-white shadow-lg"
                    : "border-neutral-300 bg-white text-neutral-700"
                }`}
              >
                {option.icon}
                {option.label}
              </button>
            );
          })}
        </div>
        <div className="space-y-1 text-sm md:space-y-2 md:text-2xl">
          <div className="flex justify-between text-neutral-500">
            <span>Subtotal</span>
            <span>{formatMoney(cart.pricing.subtotal)}</span>
          </div>
          <div className="flex justify-between text-2xl font-black md:text-5xl">
            <span>Total</span>
            <span>{formatMoney(cart.pricing.total)}</span>
          </div>
        </div>
        <Button
          size="lg"
          className="min-h-14 w-full md:min-h-24 md:!text-4xl"
          disabled={lines.length === 0 || busy}
          onClick={onCheckout}
        >
          {busy ? "Placing order…" : "Place order"}
        </Button>
      </div>
    </aside>
  );
}

function DineInIcon() {
  return (
    <svg viewBox="0 0 64 64" className="h-12 w-12 md:h-24 md:w-24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="32" cy="34" r="16" />
      <circle cx="32" cy="34" r="9" />
      <path d="M6 14v14a4 4 0 0 0 4 4v20M10 14v12M14 14v14a4 4 0 0 1-4 4" />
      <path d="M58 14c-5 2-7 8-7 14 0 3 2 4 4 4h3v20" />
    </svg>
  );
}

function TakeOutIcon() {
  return (
    <svg viewBox="0 0 64 64" className="h-12 w-12 md:h-24 md:w-24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22h40l-3 34H15z" />
      <path d="M22 22v-4a10 10 0 0 1 20 0v4" />
      <path d="M26 36c2 3 10 3 12 0" />
    </svg>
  );
}
