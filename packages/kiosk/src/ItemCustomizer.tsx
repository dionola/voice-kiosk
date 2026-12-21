"use client";

import { useEffect, useMemo, useState } from "react";
import type { MenuItem, Option, OptionGroup } from "@kiosk/contracts";
import { Button, LoadingImage, QuantityStepper, cn, formatMoney } from "@kiosk/ui";

export interface CustomizerResult {
  itemId: string;
  quantity: number;
  optionIds: string[];
  notes: string | null;
}

function defaultOptions(item: MenuItem, groups: Record<string, OptionGroup>): string[] {
  return item.optionGroupIds.flatMap((groupId) => {
    const group = groups[groupId];
    return group?.defaultOptionId ? [group.defaultOptionId] : [];
  });
}

function toggleOption(
  selected: string[],
  option: Option,
  group: OptionGroup,
): string[] {
  if (group.maxSelect === 1) return [option.id];
  if (selected.includes(option.id)) return selected.filter((id) => id !== option.id);
  if (selected.length >= group.maxSelect) return selected;
  return [...selected, option.id];
}

export function ItemCustomizer({
  item,
  groups,
  onAdd,
  onClose,
}: {
  item: MenuItem;
  groups: Record<string, OptionGroup>;
  onAdd: (result: CustomizerResult) => void;
  onClose: () => void;
}) {
  const [quantity, setQuantity] = useState(1);
  const [selected, setSelected] = useState<string[]>(() => defaultOptions(item, groups));
  const [notes, setNotes] = useState("");

  useEffect(() => {
    setQuantity(1);
    setSelected(defaultOptions(item, groups));
    setNotes("");
  }, [item, groups]);

  const itemGroups = item.optionGroupIds.map((id) => groups[id]).filter(Boolean);
  const missing = itemGroups.filter(
    (group) =>
      group.required &&
      !group.options.some((option) => selected.includes(option.id)),
  );
  const extras = itemGroups
    .flatMap((group) => group.options)
    .filter((option) => selected.includes(option.id))
    .reduce((sum, option) => sum + option.priceDelta, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="relative h-44 shrink-0 bg-neutral-100">
          <LoadingImage src={item.image} alt={item.name} className="h-full w-full object-cover" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item"
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-xl font-bold shadow"
          >
            ×
          </button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div>
            <h2 className="text-2xl font-black">{item.name}</h2>
            <p className="text-lg font-bold text-brand-red">{formatMoney(item.price)}</p>
          </div>
          {itemGroups.map((group) => (
            <fieldset key={group.id} className="space-y-2">
              <legend className="text-sm font-bold uppercase tracking-wide text-neutral-500">
                {group.name}
                {group.required ? " *" : ""}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {group.options.map((option) => {
                  const active = selected.includes(option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelected((current) => toggleOption(current, option, group))}
                      className={cn(
                        "flex min-h-11 items-center justify-between rounded-xl border px-3 text-left text-sm font-medium",
                        active
                          ? "border-brand-red bg-red-50 text-brand-red"
                          : "border-neutral-200 bg-white text-neutral-800 hover:bg-neutral-50",
                      )}
                    >
                      <span>{option.name}</span>
                      <span>{option.priceDelta ? `+${formatMoney(option.priceDelta)}` : "Included"}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <label className="block space-y-1">
            <span className="text-sm font-bold uppercase tracking-wide text-neutral-500">Notes</span>
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="e.g. no onions"
              maxLength={200}
              className="w-full rounded-xl border border-neutral-300 px-3 py-3 text-base outline-none focus:border-brand-red focus:ring-4 focus:ring-brand-yellow/40"
            />
          </label>
        </div>
        <div className="flex items-center gap-3 border-t border-neutral-200 p-4">
          <QuantityStepper value={quantity} onChange={setQuantity} />
          <Button
            size="lg"
            className="flex-1"
            disabled={missing.length > 0}
            onClick={() =>
              onAdd({
                itemId: item.id,
                quantity,
                optionIds: selected,
                notes: notes.trim() || null,
              })
            }
          >
            Add {formatMoney((item.price + extras) * quantity)}
          </Button>
        </div>
      </div>
    </div>
  );
}
