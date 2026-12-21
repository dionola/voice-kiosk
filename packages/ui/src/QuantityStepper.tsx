"use client";

import { cn } from "./cn";

type QuantityStepperProps = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  label?: string;
  large?: boolean;
  /** Large only from tablet width up (md). */
  responsive?: boolean;
};

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 99,
  label = "Quantity",
  large = false,
  responsive = false,
}: QuantityStepperProps) {
  return (
    <div
      className={cn("inline-flex items-center border border-neutral-300 bg-white", large || responsive ? "rounded-2xl" : "rounded-xl")}
      aria-label={label}
    >
      <button
        type="button"
        aria-label={`Decrease ${label.toLowerCase()}`}
        className={cn("flex items-center justify-center font-bold text-neutral-700 hover:bg-neutral-100 disabled:opacity-40", large ? "h-20 w-20 text-4xl" : responsive ? "h-11 w-11 text-xl md:h-20 md:w-20 md:text-4xl" : "h-11 w-11 text-xl")}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        −
      </button>
      <span className={cn("text-center font-bold tabular-nums", large ? "min-w-16 text-3xl" : responsive ? "min-w-10 text-lg md:min-w-16 md:text-3xl" : "min-w-10 text-lg")}>{value}</span>
      <button
        type="button"
        aria-label={`Increase ${label.toLowerCase()}`}
        className={cn("flex items-center justify-center font-bold text-neutral-700 hover:bg-neutral-100 disabled:opacity-40", large ? "h-20 w-20 text-4xl" : responsive ? "h-11 w-11 text-xl md:h-20 md:w-20 md:text-4xl" : "h-11 w-11 text-xl")}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </button>
    </div>
  );
}
