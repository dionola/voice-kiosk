import type { ComponentProps } from "react";

import { cn } from "./cn";

type ButtonProps = ComponentProps<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "lg";
};

const VARIANTS = {
  primary: "bg-brand-red text-white hover:bg-red-700 disabled:bg-red-300",
  secondary: "border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50",
  ghost: "text-neutral-700 hover:bg-neutral-100",
  danger: "bg-red-700 text-white hover:bg-red-800",
};

const SIZES = {
  md: "min-h-11 px-4 text-sm",
  lg: "min-h-14 px-6 text-base",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center rounded-xl font-bold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-yellow/60 disabled:cursor-not-allowed",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
