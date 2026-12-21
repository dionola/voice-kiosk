"use client";

import { useEffect, useMemo, useState } from "react";
import type { MenuItem, Option, OptionGroup } from "@kiosk/contracts";
import { Button, LoadingImage, QuantityStepper, cn, formatMoney } from "@kiosk/ui";

const KIND_ICON: Record<string, string> = {
  drink: "🥤",
  "drink-size": "🥤",
  fries: "🍟",
  chicken: "🍗",
};

/** Thumbnail for an option button: the option photo, or an icon for its kind when there is none. */
function OptionThumb({ option, group }: { option: Option; group: OptionGroup }) {
  if (!option.image && !KIND_ICON[group.kind]) return null;
  return (
    <span
      data-testid="option-thumb"
      className="mr-3 h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-neutral-100 md:mr-5 md:h-20 md:w-20 md:rounded-xl"
    >
      <LoadingImage
        src={option.image}
        alt=""
        className="h-full w-full object-cover"
        fallback={<span className="text-2xl md:text-4xl">{KIND_ICON[group.kind] ?? "🍽️"}</span>}
      />
    </span>
  );
}

export interface CustomizerResult {
  itemId: string;
  quantity: number;
  optionIds: string[];
  notes: string | null;
}

function defaultOptions(item: MenuItem, groups: Record<string, OptionGroup>): string[] {
  return item.optionGroupIds.flatMap((groupId) => {
    const group = groups[groupId];
    if (!group?.defaultOptionId) return [];
    // Option ids are namespaced by group ("chicken-type:regular-chickenjoy"); the default is not.
    const match = group.options.find(
      (option) => option.id === group.defaultOptionId || option.id.endsWith(`:${group.defaultOptionId}`),
    );
    return match ? [match.id] : [];
  });
}

function toggleOption(selected: string[], option: Option, group: OptionGroup): string[] {
  const inGroup = selected.filter((id) => group.options.some((candidate) => candidate.id === id));
  const others = selected.filter((id) => !inGroup.includes(id));
  if (inGroup.includes(option.id)) {
    // Tapping a chosen option clears it, unless the group requires a choice.
    return group.required && group.maxSelect === 1 ? selected : selected.filter((id) => id !== option.id);
  }
  if (group.maxSelect === 1) return [...others, option.id];
  if (inGroup.length >= group.maxSelect) return selected;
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
      <div className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl md:max-w-4xl">
        <div className="relative h-44 shrink-0 bg-neutral-100 md:h-80">
          <LoadingImage src={item.image} alt={item.name} className="h-full w-full object-cover" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item"
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-xl font-bold shadow md:right-5 md:top-5 md:h-16 md:w-16 md:text-4xl"
          >
            ×
          </button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-5 md:space-y-8 md:p-10">
          <div>
            <h2 className="text-2xl font-black md:text-5xl">{item.name}</h2>
            <p className="text-lg font-bold text-brand-red md:mt-1 md:text-4xl">{formatMoney(item.price)}</p>
          </div>
          {itemGroups.map((group) => (
            <fieldset key={group.id} className="space-y-2">
              <legend className="text-sm font-bold uppercase tracking-wide text-neutral-500 md:text-xl">
                {group.name}
                {group.required ? " *" : ""}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2 md:gap-4">
                {group.options.map((option) => {
                  const active = selected.includes(option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelected((current) => toggleOption(current, option, group))}
                      className={cn(
                        "flex min-h-11 items-center justify-between rounded-xl border px-3 text-left text-sm font-medium md:min-h-20 md:rounded-2xl md:border-2 md:px-6 md:text-2xl",
                        active
                          ? "border-brand-red bg-red-50 text-brand-red"
                          : "border-neutral-200 bg-white text-neutral-800 hover:bg-neutral-50",
                      )}
                    >
                      <OptionThumb option={option} group={group} />
                      <span className="flex-1">{option.name}</span>
                      <span>{option.priceDelta ? `+${formatMoney(option.priceDelta)}` : ""}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <label className="block space-y-1">
            <span className="text-sm font-bold uppercase tracking-wide text-neutral-500 md:text-xl">Notes</span>
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="e.g. no onions"
              maxLength={200}
              className="w-full rounded-xl border border-neutral-300 px-3 py-3 text-base outline-none md:rounded-2xl md:px-6 md:py-5 md:text-2xl focus:border-brand-red focus:ring-4 focus:ring-brand-yellow/40"
            />
          </label>
        </div>
        <div className="flex items-center gap-3 border-t border-neutral-200 p-4 md:gap-6 md:p-8">
          <QuantityStepper responsive value={quantity} onChange={setQuantity} />
          <Button
            size="lg"
            className="flex-1 md:min-h-20 md:!text-4xl"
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
