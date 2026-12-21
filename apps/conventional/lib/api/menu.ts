import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type {
  Menu,
  MenuItem,
  MenuItemCreateInput,
  MenuItemPatch,
  MenuItemUpdateResult,
  OptionGroup,
  OptionGroupPatch,
  OptionInput,
} from "@kiosk/contracts";

import { db } from "../db";
import {
  categories,
  itemOptionGroups,
  menuItems,
  menuMeta,
  optionGroups,
  options,
} from "../db/schema";
import { NotFoundError, ValidationError } from "../domain/errors";

async function itemGroupIds(itemId: string): Promise<string[]> {
  const rows = await db
    .select({ groupId: itemOptionGroups.groupId })
    .from(itemOptionGroups)
    .where(eq(itemOptionGroups.itemId, itemId))
    .orderBy(itemOptionGroups.sequence);
  return rows.map((row) => row.groupId);
}

async function syncOptionGroups(itemId: string, groupIds: string[]): Promise<void> {
  await db.delete(itemOptionGroups).where(eq(itemOptionGroups.itemId, itemId));
  if (groupIds.length === 0) return;
  await db.insert(itemOptionGroups).values(
    groupIds.map((groupId, sequence) => ({ itemId, groupId, sequence })),
  );
}

export async function updateMenuItem(
  itemId: string,
  patch: MenuItemPatch,
): Promise<MenuItemUpdateResult> {
  const { optionGroupIds, ...columns } = patch;
  if (Object.keys(columns).length > 0) {
    const [updated] = await db
      .update(menuItems)
      .set(columns)
      .where(eq(menuItems.id, itemId))
      .returning({ id: menuItems.id });
    if (!updated) throw new NotFoundError("Menu item not found");
  }
  if (optionGroupIds !== undefined) await syncOptionGroups(itemId, optionGroupIds);
  const [row] = await db.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
  if (!row) throw new NotFoundError("Menu item not found");
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: row.price,
    image: row.image,
    available: row.available,
    archived: row.archived,
    optionGroupIds: await itemGroupIds(itemId),
    schedule: row.schedule,
  };
}

async function nextSequence(categoryId: string): Promise<number> {
  const [row] = await db
    .select({ sequence: sql<number>`coalesce(max(${menuItems.sequence}), 0) + 1` })
    .from(menuItems)
    .where(eq(menuItems.categoryId, categoryId));
  return row?.sequence ?? 1;
}

async function requireCategory(categoryId: string): Promise<void> {
  const [category] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);
  if (!category) throw new NotFoundError("Category not found");
}

function toMenuItem(row: typeof menuItems.$inferSelect): MenuItem {
  return {
    id: row.id,
    categoryId: row.categoryId,
    name: row.name,
    description: row.description,
    price: row.price,
    image: row.image,
    available: row.available,
    sequence: row.sequence,
    optionGroupIds: [],
    aliases: row.aliases,
    station: row.station,
    discountEligible: row.discountEligible,
    schedule: row.schedule,
  };
}

function createValues(input: MenuItemCreateInput, sequence: number) {
  return {
    id: `item_${randomUUID().replaceAll("-", "")}`,
    categoryId: input.categoryId,
    name: input.name,
    price: input.price,
    description: input.description ?? null,
    image: input.image ?? null,
    available: input.available ?? true,
    sequence,
    schedule: input.schedule ?? null,
  };
}

export async function createMenuItem(input: MenuItemCreateInput): Promise<MenuItem> {
  await requireCategory(input.categoryId);
  const sequence = input.sequence ?? (await nextSequence(input.categoryId));
  const [created] = await db.insert(menuItems).values(createValues(input, sequence)).returning();
  if (!created) throw new ValidationError("Could not create the item");
  const groupIds = input.optionGroupIds ?? [];
  if (groupIds.length > 0) {
    await db
      .insert(itemOptionGroups)
      .values(groupIds.map((groupId, index) => ({ itemId: created.id, groupId, sequence: index })));
  }
  return { ...toMenuItem(created), optionGroupIds: groupIds };
}

export async function archiveMenuItem(itemId: string): Promise<MenuItemUpdateResult> {
  return updateMenuItem(itemId, { archived: true, available: false });
}

function validateLimits(required: boolean, minSelect: number, maxSelect: number): void {
  if (minSelect > maxSelect) throw new ValidationError("minSelect cannot exceed maxSelect");
  if (required && minSelect === 0) {
    throw new ValidationError("required groups need minSelect of at least 1");
  }
}

function validateDefault(defaultOptionId: string | null, optionIds: string[] | null): void {
  if (optionIds === null || defaultOptionId === null) return;
  if (!optionIds.includes(defaultOptionId)) {
    throw new ValidationError("default option must be one of the group options");
  }
}

function pick<T>(value: T | undefined, fallback: T): T {
  return value ?? fallback;
}

function mergeGroup(
  current: typeof optionGroups.$inferSelect,
  columns: Omit<OptionGroupPatch, "options">,
) {
  return {
    id: current.id,
    name: pick(columns.name, current.name),
    kind: current.kind,
    required: pick(columns.required, current.required),
    minSelect: pick(columns.minSelect, current.minSelect),
    maxSelect: pick(columns.maxSelect, current.maxSelect),
    defaultOptionId:
      columns.defaultOptionId === undefined ? current.defaultOptionId : columns.defaultOptionId,
  };
}

async function replaceOptions(groupId: string, inputs: OptionInput[]): Promise<void> {
  await db.delete(options).where(eq(options.groupId, groupId));
  if (inputs.length === 0) return;
  await db.insert(options).values(
    inputs.map((option) => ({
      id: option.id ?? `opt_${randomUUID().replaceAll("-", "")}`,
      groupId,
      name: option.name,
      priceDelta: option.priceDelta,
    })),
  );
}

export async function updateOptionGroup(
  groupId: string,
  patch: OptionGroupPatch,
): Promise<OptionGroup> {
  const [current] = await db.select().from(optionGroups).where(eq(optionGroups.id, groupId)).limit(1);
  if (!current) throw new NotFoundError("Modifier group not found");
  const { options: nextOptions, ...columns } = patch;
  const merged = mergeGroup(current, columns);
  validateLimits(merged.required, merged.minSelect, merged.maxSelect);
  validateDefault(
    merged.defaultOptionId,
    nextOptions === undefined ? null : nextOptions.map((option) => option.id ?? "new"),
  );
  await db
    .update(optionGroups)
    .set({
      name: merged.name,
      required: merged.required,
      minSelect: merged.minSelect,
      maxSelect: merged.maxSelect,
      defaultOptionId: merged.defaultOptionId,
    })
    .where(eq(optionGroups.id, groupId));
  if (nextOptions !== undefined) await replaceOptions(groupId, nextOptions);
  const rows = await db.select().from(options).where(eq(options.groupId, groupId));
  return {
    id: merged.id,
    name: merged.name,
    kind: merged.kind,
    required: merged.required,
    minSelect: merged.minSelect,
    maxSelect: merged.maxSelect,
    defaultOptionId: merged.defaultOptionId,
    options: rows.map((option) => ({
      id: option.id,
      name: option.name,
      priceDelta: option.priceDelta,
    })),
  };
}

export async function loadMenu(): Promise<Menu> {
  const [meta] = await db.select().from(menuMeta).limit(1);
  if (!meta) throw new NotFoundError("Menu is not published");
  const [categoryRows, itemRows, groupRows, optionRows, linkRows] = await Promise.all([
    db.select().from(categories).orderBy(categories.sequence),
    db
      .select()
      .from(menuItems)
      .where(eq(menuItems.archived, false))
      .orderBy(menuItems.sequence),
    db.select().from(optionGroups),
    db.select().from(options),
    db.select().from(itemOptionGroups).orderBy(itemOptionGroups.sequence),
  ]);
  const groups: Record<string, OptionGroup> = {};
  for (const group of groupRows) {
    groups[group.id] = {
      id: group.id,
      name: group.name,
      kind: group.kind,
      required: group.required,
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      defaultOptionId: group.defaultOptionId,
      options: optionRows
        .filter((option) => option.groupId === group.id)
        .map((option) => ({
          id: option.id,
          name: option.name,
          priceDelta: option.priceDelta,
        })),
    };
  }
  const categoryOrder = new Map(categoryRows.map((category) => [category.id, category.sequence]));
  const items: MenuItem[] = [...itemRows]
    .sort(
      (left, right) =>
        (categoryOrder.get(left.categoryId) ?? 0) - (categoryOrder.get(right.categoryId) ?? 0) ||
        left.sequence - right.sequence ||
        left.name.localeCompare(right.name),
    )
    .map((item) => ({
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    price: item.price,
    image: item.image,
    available: item.available,
    sequence: item.sequence,
    optionGroupIds: linkRows
      .filter((link) => link.itemId === item.id)
      .map((link) => link.groupId),
    aliases: item.aliases ?? [],
    station: item.station,
    discountEligible: item.discountEligible,
    schedule: item.schedule,
  }));
  return {
    version: meta.version,
    currency: "PHP",
    categories: categoryRows,
    optionGroups: groups,
    items,
  };
}
