"use client";

import { useState } from "react";
import type { Category, MenuItem, MenuItemCreateInput, OptionGroup } from "@kiosk/contracts";
import { Button } from "@kiosk/ui";

function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

export function EditItemModal({
  item,
  categories,
  groups,
  busy,
  onClose,
  onSubmit,
}: {
  item: MenuItem | null;
  categories: Category[];
  groups: Record<string, OptionGroup>;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: MenuItemCreateInput) => void;
}) {
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? categories[0]?.id ?? "");
  const [name, setName] = useState(item?.name ?? "");
  const [price, setPrice] = useState(((item?.price ?? 0) / 100).toFixed(2));
  const [description, setDescription] = useState(item?.description ?? "");
  const [image, setImage] = useState(item?.image ?? "");
  const [available, setAvailable] = useState(item?.available ?? true);
  const [optionGroupIds, setOptionGroupIds] = useState<string[]>(item?.optionGroupIds ?? []);
  const [useSchedule, setUseSchedule] = useState(Boolean(item?.schedule?.days.length));
  const [days, setDays] = useState<number[]>(item?.schedule?.days ?? []);
  const [startTime, setStartTime] = useState(minutesToTime(item?.schedule?.startMinute ?? 360));
  const [endTime, setEndTime] = useState(minutesToTime(item?.schedule?.endMinute ?? 600));

  const toggleDay = (day: number) =>
    setDays((current) =>
      current.includes(day) ? current.filter((value) => value !== day) : [...current, day].sort(),
    );

  const toggleGroup = (groupId: string) =>
    setOptionGroupIds((current) =>
      current.includes(groupId)
        ? current.filter((id) => id !== groupId)
        : [...current, groupId],
    );
  const valid = name.trim().length > 0 && Number(price) >= 0 && categoryId.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex items-start justify-between px-5 pb-2 pt-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-red">Menu item</p>
            <h2 className="text-2xl font-black">{item ? `Edit ${item.name}` : "New item"}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close edit" className="text-2xl text-neutral-400">
            ×
          </button>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-2">
        <label className="block text-xs font-bold uppercase text-neutral-500">
          Category
          <select
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            disabled={Boolean(item)}
            className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold disabled:bg-neutral-100"
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold uppercase text-neutral-500">
          Name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            maxLength={160}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-bold uppercase text-neutral-500">
            Price (PHP)
            <input
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            />
          </label>
          <label className="flex items-center gap-2 pt-6 text-sm font-semibold text-neutral-700">
            <input
              type="checkbox"
              checked={available}
              onChange={(event) => setAvailable(event.target.checked)}
              className="h-4 w-4"
            />
            Available now
          </label>
        </div>
        <label className="block text-xs font-bold uppercase text-neutral-500">
          Description
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm"
            rows={3}
            maxLength={600}
          />
        </label>
        <fieldset className="space-y-2 rounded-2xl border border-neutral-200 p-3">
          <legend className="px-1 text-xs font-bold uppercase text-neutral-500">Availability</legend>
          <label className="flex items-center gap-2 text-sm font-semibold text-neutral-700">
            <input
              type="checkbox"
              checked={useSchedule}
              onChange={(event) => setUseSchedule(event.target.checked)}
              className="h-4 w-4"
            />
            Only available during a window
          </label>
          {useSchedule && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label, day) => (
                  <label key={label} className="flex items-center gap-1 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={days.includes(day)}
                      onChange={() => toggleDay(day)}
                      className="h-4 w-4"
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className="flex gap-3">
                <label className="text-xs font-bold uppercase text-neutral-500">
                  From
                  <input
                    type="time"
                    value={startTime}
                    onChange={(event) => setStartTime(event.target.value)}
                    className="mt-1 block rounded-xl border border-neutral-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="text-xs font-bold uppercase text-neutral-500">
                  To
                  <input
                    type="time"
                    value={endTime}
                    onChange={(event) => setEndTime(event.target.value)}
                    className="mt-1 block rounded-xl border border-neutral-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xs font-bold uppercase text-neutral-500">Modifier groups</legend>
          {Object.values(groups).map((group) => (
            <label key={group.id} className="flex items-center gap-2 text-sm font-semibold text-neutral-700">
              <input
                type="checkbox"
                checked={optionGroupIds.includes(group.id)}
                onChange={() => toggleGroup(group.id)}
                className="h-4 w-4"
              />
              {group.name}
              {group.required && <span className="text-xs font-bold uppercase text-brand-red">required</span>}
            </label>
          ))}
        </fieldset>
        <label className="block text-xs font-bold uppercase text-neutral-500">
          Image URL
          <input
            value={image}
            onChange={(event) => setImage(event.target.value)}
            className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm"
            maxLength={500}
          />
        </label>
        </div>
        <div className="border-t border-neutral-100 p-4">
        <Button
          size="lg"
          className="w-full"
          disabled={!valid || busy}
          onClick={() =>
            onSubmit({
              categoryId,
              name: name.trim(),
              price: Math.round(Number(price) * 100),
              description: description.trim() || null,
              image: image.trim() || null,
              available,
              optionGroupIds,
              schedule: useSchedule
                ? {
                    days,
                    startMinute: timeToMinutes(startTime),
                    endMinute: timeToMinutes(endTime),
                  }
                : { days: [], startMinute: 0, endMinute: 0 },
            })
          }
        >
          {busy ? "Saving…" : item ? "Save item" : "Create item"}
        </Button>
        </div>
      </div>
    </div>
  );
}
