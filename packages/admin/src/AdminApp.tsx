"use client";

import { useEffect, useMemo, useState } from "react";
import type { Menu, MenuItem, MenuItemCreateInput, OptionGroup, OptionGroupPatch } from "@kiosk/contracts";
import { Button, cn, formatMoney } from "@kiosk/ui";

import type { AdminApi } from "./api";
import { EditGroupModal } from "./EditGroupModal";
import { EditItemModal } from "./EditItemModal";

export function AdminApp({ api }: { api: AdminApi }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingGroup, setEditingGroup] = useState<OptionGroup | null>(null);

  useEffect(() => {
    api
      .getMenu()
      .then(setMenu)
      .catch((reason: Error) => setError(reason.message));
  }, [api]);

  const items = useMemo(() => {
    if (!menu) return [];
    const term = search.trim().toLowerCase();
    return menu.items.filter((item) => !term || item.name.toLowerCase().includes(term));
  }, [menu, search]);

  const replaceItem = (updated: MenuItem) => {
    setMenu((current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) => (item.id === updated.id ? updated : item)),
          }
        : current,
    );
  };

  const toggle = async (itemId: string, available: boolean) => {
    const existing = menu?.items.find((item) => item.id === itemId);
    setBusyId(itemId);
    setError(null);
    try {
      const updated = await api.setAvailability(itemId, available);
      if (existing) replaceItem({ ...existing, ...updated });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the item");
    } finally {
      setBusyId(null);
    }
  };

  const saveItem = async (input: MenuItemCreateInput) => {
    const current = editing;
    setBusyId(current?.id ?? "new");
    setError(null);
    try {
      if (current) {
        const updated = await api.updateItem(current.id, {
          name: input.name,
          price: input.price,
          description: input.description,
          image: input.image,
          available: input.available,
          optionGroupIds: input.optionGroupIds,
          schedule: input.schedule,
        });
        replaceItem({ ...current, ...updated });
      } else {
        const created = await api.createItem(input);
        setMenu((state) => (state ? { ...state, items: [...state.items, created] } : state));
      }
      setEditing(null);
      setCreating(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the item");
    } finally {
      setBusyId(null);
    }
  };

  const archive = async (item: MenuItem) => {
    if (!window.confirm(`Archive ${item.name}? It will disappear from the menu.`)) return;
    setBusyId(item.id);
    setError(null);
    try {
      await api.archiveItem(item.id);
      setMenu((current) =>
        current
          ? { ...current, items: current.items.filter((candidate) => candidate.id !== item.id) }
          : current,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not archive the item");
    } finally {
      setBusyId(null);
    }
  };

  const saveGroup = async (patch: OptionGroupPatch) => {
    if (!editingGroup) return;
    setBusyId(editingGroup.id);
    setError(null);
    try {
      const updated = await api.updateOptionGroup(editingGroup.id, patch);
      setMenu((current) =>
        current
          ? {
              ...current,
              optionGroups: { ...current.optionGroups, [updated.id]: updated },
            }
          : current,
      );
      setEditingGroup(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the modifier group");
    } finally {
      setBusyId(null);
    }
  };

  if (!menu) {
    return (
      <main className="mx-auto flex min-h-screen max-w-5xl items-center justify-center p-6 text-neutral-500">
        {error ?? "Loading the menu…"}
      </main>
    );
  }

  const soldOut = menu.items.filter((item) => !item.available).length;
  const categoryName = (id: string) => menu.categories.find((category) => category.id === id)?.name ?? id;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-4 p-4 lg:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-neutral-200">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-red">Manager</p>
          <h1 className="text-3xl font-black tracking-tight">Menu availability</h1>
          <p className="text-sm text-neutral-500">
            {menu.items.length} items · {soldOut} sold out · changes apply immediately
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/admin/reports"
            className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100"
          >
            Daily report
          </a>
          <a
            href="/admin/shifts"
            className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100"
          >
            Shifts
          </a>
          <a
            href="/admin/audit"
            className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100"
          >
            Audit
          </a>
          <a
            href="/admin/staff"
            className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100"
          >
            Team
          </a>
          <a
            href="/login"
            className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100"
          >
            Staff
          </a>
          <input
            aria-label="Search menu"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search items…"
            className="min-h-11 w-full rounded-xl border border-neutral-300 px-3 sm:w-56"
          />
          <Button onClick={() => setCreating(true)}>Add item</Button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-3xl border border-neutral-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-4 py-3">Item</th>
              <th className="hidden px-4 py-3 sm:table-cell">Category</th>
              <th className="px-4 py-3">Price</th>
              <th className="px-4 py-3 text-right">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-t border-neutral-100">
                <td className="px-4 py-3 font-semibold">{item.name}</td>
                <td className="hidden px-4 py-3 text-neutral-500 sm:table-cell">
                  {categoryName(item.categoryId)}
                </td>
                <td className="px-4 py-3 tabular-nums">{formatMoney(item.price)}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button size="md" variant="ghost" onClick={() => setEditing(item)}>
                      Edit
                    </Button>
                    <Button
                      size="md"
                      variant="ghost"
                      disabled={busyId === item.id}
                      onClick={() => void archive(item)}
                      className="text-red-700 hover:bg-red-50"
                    >
                      Archive
                    </Button>
                    <Button
                      size="md"
                      variant={item.available ? "secondary" : "danger"}
                      disabled={busyId === item.id}
                      onClick={() => void toggle(item.id, !item.available)}
                      className={cn(!item.available && "bg-red-100 text-red-800 hover:bg-red-200")}
                    >
                      {item.available ? "Available" : "Sold out"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && (
          <p className="p-8 text-center text-neutral-500">No items match “{search}”.</p>
        )}
      </div>
      <section className="overflow-hidden rounded-3xl border border-neutral-200 bg-white">
        <h2 className="border-b border-neutral-100 px-4 py-3 text-sm font-bold uppercase tracking-wide text-neutral-500">
          Modifier groups
        </h2>
        <ul>
          {Object.values(menu.optionGroups).map((group) => (
            <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 px-4 py-3">
              <span>
                <span className="font-semibold">{group.name}</span>
                <span className="ml-2 text-xs text-neutral-500">
                  {group.options.length} options
                  {group.required ? ` · choose ${group.minSelect}–${group.maxSelect}` : ""}
                </span>
              </span>
              <Button size="md" variant="ghost" onClick={() => setEditingGroup(group)}>
                Edit modifiers
              </Button>
            </li>
          ))}
        </ul>
      </section>
      {(creating || editing) && (
        <EditItemModal
          item={creating ? null : editing}
          categories={menu.categories}
          groups={menu.optionGroups}
          busy={busyId !== null}
          onClose={() => {
            setEditing(null);
            setCreating(false);
          }}
          onSubmit={(input) => void saveItem(input)}
        />
      )}
      {editingGroup && (
        <EditGroupModal
          group={editingGroup}
          busy={busyId !== null}
          onClose={() => setEditingGroup(null)}
          onSubmit={(patch) => void saveGroup(patch)}
        />
      )}
    </main>
  );
}
