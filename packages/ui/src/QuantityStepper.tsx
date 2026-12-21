"use client";

import { cn } from "./cn";

type QuantityStepperProps = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  label?: string;
};

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 99,
  label = "Quantity",
}: QuantityStepperProps) {
  return (
    <div
      className="inline-flex items-center rounded-xl border border-neutral-300 bg-white"
      aria-label={label}
    >
      <button
        type="button"
        aria-label={`Decrease ${label.toLowerCase()}`}
        className="flex h-11 w-11 items-center justify-center text-xl font-bold text-neutral-700 hover:bg-neutral-100 disabled:opacity-40"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        −
      </button>
      <span className="min-w-10 text-center text-lg font-bold tabular-nums">{value}</span>
      <button
        type="button"
        aria-label={`Increase ${label.toLowerCase()}`}
        className="flex h-11 w-11 items-center justify-center text-xl font-bold text-neutral-700 hover:bg-neutral-100 disabled:opacity-40"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </button>
      <span className={cn("sr-only")}>{value}</span>
    </div>
  );
}
