"use client";

import type { Menu, MenuItem } from "@kiosk/contracts";
import { LoadingImage, cn, formatMoney } from "@kiosk/ui";

export function MenuGrid({
  menu,
  categoryId,
  onSelect,
  query = "",
}: {
  menu: Menu;
  categoryId: string;
  onSelect: (item: MenuItem) => void;
  query?: string;
}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = menu.items.filter((item) => {
    if (!item.available) return false;
    if (words.length === 0) return categoryId === "all" || item.categoryId === categoryId;
    const haystack = `${item.name} ${item.description ?? ""}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  if (items.length === 0) {
    return (
      <p className="p-10 text-center text-xl font-semibold text-neutral-500 md:text-3xl">
        Nothing matches &ldquo;{query}&rdquo;. Try another word.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 xl:grid-cols-4">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item)}
          className={cn(
            "group flex flex-col overflow-hidden rounded-2xl border border-red-100 bg-white/90 text-left shadow-sm transition",
            "hover:-translate-y-0.5 hover:border-brand-red hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-yellow/60",
          )}
        >
          <div className="relative aspect-square w-full bg-gradient-to-br md:aspect-[4/3] from-red-50 to-yellow-50">
            <LoadingImage src={item.image} alt={item.name} className="h-full w-full object-cover" />
          </div>
          <div className="flex flex-1 flex-col gap-1 p-3 md:gap-2 md:p-5">
            <span className="line-clamp-2 text-xs font-bold leading-tight text-neutral-900 sm:text-sm md:text-2xl">{item.name}</span>
            <span className="mt-auto text-sm font-extrabold text-brand-red sm:text-base md:text-3xl">
              {formatMoney(item.price)}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
