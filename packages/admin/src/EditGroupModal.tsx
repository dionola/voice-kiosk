"use client";

import { useState } from "react";
import type { OptionGroup, OptionGroupPatch } from "@kiosk/contracts";
import { Button } from "@kiosk/ui";

interface DraftOption {
  id?: string;
  name: string;
  price: string;
}

export function EditGroupModal({
  group,
  busy,
  onClose,
  onSubmit,
}: {
  group: OptionGroup;
  busy: boolean;
  onClose: () => void;
  onSubmit: (patch: OptionGroupPatch) => void;
}) {
  const [name, setName] = useState(group.name);
  const [required, setRequired] = useState(group.required);
  const [minSelect, setMinSelect] = useState(String(group.minSelect));
  const [maxSelect, setMaxSelect] = useState(String(group.maxSelect));
  const [defaultOptionId, setDefaultOptionId] = useState(group.defaultOptionId ?? "");
  const [options, setOptions] = useState<DraftOption[]>(
    group.options.map((option) => ({
      id: option.id,
      name: option.name,
      price: (option.priceDelta / 100).toFixed(2),
    })),
  );

  const updateOption = (index: number, patch: Partial<DraftOption>) =>
    setOptions((current) =>
      current.map((option, position) => (position === index ? { ...option, ...patch } : option)),
    );

  const valid =
    name.trim().length > 0 &&
    options.every((option) => option.name.trim().length > 0 && Number(option.price) >= 0) &&
    Number(minSelect) >= 0 &&
    Number(maxSelect) >= 1 &&
    Number(minSelect) <= Number(maxSelect);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex items-start justify-between px-5 pb-2 pt-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-red">Modifier group</p>
            <h2 className="text-2xl font-black">Edit {group.name}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close modifier edit" className="text-2xl text-neutral-400">
            ×
          </button>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-2">
        <label className="block text-xs font-bold uppercase text-neutral-500">
          Group name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            maxLength={120}
          />
        </label>
        <div className="flex flex-wrap items-end gap-3 text-xs font-bold uppercase text-neutral-500">
          <label className="flex items-center gap-2 pb-3 text-sm font-semibold normal-case text-neutral-700">
            <input
              type="checkbox"
              checked={required}
              onChange={(event) => setRequired(event.target.checked)}
              className="h-4 w-4"
            />
            Required
          </label>
          <label>
            Min
            <input
              type="number"
              min="0"
              value={minSelect}
              onChange={(event) => setMinSelect(event.target.value)}
              className="mt-1 w-20 rounded-xl border border-neutral-300 px-3 py-2 text-sm font-semibold"
            />
          </label>
          <label>
            Max
            <input
              type="number"
              min="1"
              value={maxSelect}
              onChange={(event) => setMaxSelect(event.target.value)}
              className="mt-1 w-20 rounded-xl border border-neutral-300 px-3 py-2 text-sm font-semibold"
            />
          </label>
          <label className="normal-case">
            Default option
            <select
              value={defaultOptionId}
              onChange={(event) => setDefaultOptionId(event.target.value)}
              className="mt-1 block min-h-11 rounded-xl border border-neutral-300 px-3 text-sm font-semibold"
            >
              <option value="">None</option>
              {options
                .filter((option) => option.id)
                .map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
            </select>
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase text-neutral-500">Options</p>
            <Button
              size="md"
              variant="secondary"
              onClick={() => setOptions((current) => [...current, { name: "", price: "0.00" }])}
            >
              Add option
            </Button>
          </div>
          {options.map((option, index) => (
            <div key={option.id ?? `new-${index}`} className="flex flex-wrap items-end gap-2">
              <label className="flex-1 text-xs font-bold uppercase text-neutral-500">
                Name
                <input
                  value={option.name}
                  onChange={(event) => updateOption(index, { name: event.target.value })}
                  className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
                  maxLength={120}
                />
              </label>
              <label className="w-28 text-xs font-bold uppercase text-neutral-500">
                + PHP
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={option.price}
                  onChange={(event) => updateOption(index, { price: event.target.value })}
                  className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
                />
              </label>
              <Button
                size="md"
                variant="ghost"
                className="text-red-700"
                onClick={() => setOptions((current) => current.filter((_, position) => position !== index))}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>

        </div>
        <div className="border-t border-neutral-100 p-4">
        <Button
          size="lg"
          className="w-full"
          disabled={!valid || busy}
          onClick={() =>
            onSubmit({
              name: name.trim(),
              required,
              minSelect: Number(minSelect),
              maxSelect: Number(maxSelect),
              defaultOptionId: defaultOptionId || null,
              options: options.map((option) => ({
                ...(option.id ? { id: option.id } : {}),
                name: option.name.trim(),
                priceDelta: Math.round(Number(option.price) * 100),
              })),
            })
          }
        >
          {busy ? "Saving…" : "Save modifier group"}
        </Button>
        </div>
      </div>
    </div>
  );
}
