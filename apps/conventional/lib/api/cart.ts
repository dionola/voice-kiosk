/* eslint-disable complexity, max-params, max-lines-per-function -- first slice; tighten in phase 3 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { CartView, Menu } from "@kiosk/contracts";

import { db } from "../db";
import { cartLineOptions, cartLines, carts, menuItems } from "../db/schema";
import { ConflictError, NotFoundError, ValidationError } from "../domain/errors";
import { newId } from "../domain/ids";
import { resolveOptions } from "../domain/options";
import { isWithinSchedule } from "../domain/schedule";
import { priceLines, type ChoiceLine } from "../domain/pricing";
import { loadMenu } from "./menu";

const BRANCH_ID = "demo";
const TTL_HOURS = 2;

interface CartRow {
  id: string;
  branchId: string;
  version: number;
  expiresAt: Date;
}

export interface LoadedLine extends ChoiceLine {
  id: string;
}

function normalizeNotes(notes: string | null | undefined): string | null {
  if (notes == null) return null;
  const cleaned = notes.trim().replace(/\s+/g, " ");
  return cleaned.length > 0 ? cleaned : null;
}

async function getCartRow(cartId: string): Promise<CartRow> {
  const [row] = await db.select().from(carts).where(eq(carts.id, cartId)).limit(1);
  if (!row) throw new NotFoundError("Cart session not found");
  if (row.expiresAt.getTime() <= Date.now()) {
    await db.delete(carts).where(eq(carts.id, cartId));
    throw new NotFoundError("Cart session expired");
  }
  return row;
}

async function loadLines(cartId: string): Promise<LoadedLine[]> {
  const rows = await db.select().from(cartLines).where(eq(cartLines.cartId, cartId));
  if (rows.length === 0) return [];
  const options = await db
    .select()
    .from(cartLineOptions)
    .where(inArray(cartLineOptions.lineId, rows.map((row) => row.id)));
  return rows.map((row) => ({
    id: row.id,
    lineId: row.id,
    itemId: row.itemId,
    quantity: row.quantity,
    optionIds: options
      .filter((option) => option.lineId === row.id)
      .map((option) => option.optionId)
      .sort(),
    notes: row.notes,
  }));
}

function emptyPricing(): CartView["pricing"] {
  return {
    currency: "PHP",
    subtotal: 0,
    vatableSale: 0,
    vatExemptSale: 0,
    zeroRatedSale: 0,
    vatAmount: 0,
    discount: 0,
    total: 0,
    lines: [],
  };
}

async function view(cart: CartRow, menu: Menu): Promise<CartView> {
  const lines = await loadLines(cart.id);
  const pricing = lines.length === 0 ? emptyPricing() : priceLines(lines, menu);
  return {
    sessionId: cart.id,
    branchId: cart.branchId,
    version: cart.version,
    expiresAt: cart.expiresAt.toISOString(),
    pricing,
  };
}

export async function createSession(): Promise<CartView> {
  const menu = await loadMenu();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TTL_HOURS * 3600_000);
  const [cart] = await db
    .insert(carts)
    .values({ id: newId("sess"), branchId: BRANCH_ID, version: 1, createdAt: now, expiresAt })
    .returning();
  return view(cart, menu);
}

export async function cartChoices(cartId: string): Promise<LoadedLine[]> {
  await getCartRow(cartId);
  return loadLines(cartId);
}

export async function getCart(cartId: string): Promise<CartView> {
  const cart = await getCartRow(cartId);
  return view(cart, await loadMenu());
}

async function bumpVersion(tx: typeof db, cart: CartRow): Promise<void> {
  const updated = await tx
    .update(carts)
    .set({ version: sql`${carts.version} + 1` })
    .where(and(eq(carts.id, cart.id), eq(carts.version, cart.version)))
    .returning({ id: carts.id });
  if (updated.length === 0) throw new ConflictError("Cart changed concurrently");
}

function validateSelection(menu: Menu, itemId: string, optionIds: string[]): string[] {
  const item = menu.items.find((candidate) => candidate.id === itemId);
  if (!item) throw new ValidationError("Menu item does not exist");
  if (!item.available) throw new ValidationError("Menu item is unavailable");
  if (!isWithinSchedule(item.schedule)) {
    throw new ValidationError("Menu item is outside its availability window");
  }
  return resolveOptions(item, menu.optionGroups, optionIds)
    .map((option) => option.id)
    .sort();
}

function findExisting(lines: LoadedLine[], itemId: string, optionIds: string[], notes: string | null) {
  return lines.find(
    (line) =>
      line.itemId === itemId &&
      line.optionIds.join(",") === optionIds.join(",") &&
      line.notes === notes,
  );
}

export async function addLine(
  cartId: string,
  input: { itemId: string; quantity: number; optionIds?: string[]; notes?: string | null },
): Promise<CartView> {
  if (input.quantity < 1 || input.quantity > 99) {
    throw new ValidationError("Quantity must be between 1 and 99");
  }
  const cart = await getCartRow(cartId);
  const menu = await loadMenu();
  const optionIds = validateSelection(menu, input.itemId, input.optionIds ?? []);
  const notes = normalizeNotes(input.notes);
  const existing = findExisting(await loadLines(cartId), input.itemId, optionIds, notes);
  if (existing && existing.quantity + input.quantity > 99) {
    throw new ValidationError("Quantity must be between 1 and 99");
  }
  await db.transaction(async (tx) => {
    await bumpVersion(tx as unknown as typeof db, cart);
    if (existing) {
      await tx
        .update(cartLines)
        .set({ quantity: existing.quantity + input.quantity })
        .where(eq(cartLines.id, existing.id));
      return;
    }
    const lineId = newId("line");
    await tx.insert(cartLines).values({
      id: lineId,
      cartId,
      itemId: input.itemId,
      quantity: input.quantity,
      notes,
    });
    if (optionIds.length > 0) {
      await tx.insert(cartLineOptions).values(optionIds.map((optionId) => ({ lineId, optionId })));
    }
  });
  return view({ ...cart, version: cart.version + 1 }, menu);
}

export async function updateLine(
  cartId: string,
  lineId: string,
  input: { quantity?: number; optionIds?: string[]; notes?: string | null },
): Promise<CartView> {
  const cart = await getCartRow(cartId);
  const menu = await loadMenu();
  const lines = await loadLines(cartId);
  const current = lines.find((line) => line.id === lineId);
  if (!current) throw new NotFoundError("Cart line not found");
  const quantity = input.quantity ?? current.quantity;
  if (quantity < 1 || quantity > 99) throw new ValidationError("Quantity must be between 1 and 99");
  const optionIds = validateSelection(
    menu,
    current.itemId,
    input.optionIds ?? current.optionIds,
  );
  const notes = input.notes === undefined ? current.notes : normalizeNotes(input.notes);
  await db.transaction(async (tx) => {
    await bumpVersion(tx as unknown as typeof db, cart);
    await tx.update(cartLines).set({ quantity, notes }).where(eq(cartLines.id, lineId));
    await tx.delete(cartLineOptions).where(eq(cartLineOptions.lineId, lineId));
    if (optionIds.length > 0) {
      await tx
        .insert(cartLineOptions)
        .values(optionIds.map((optionId) => ({ lineId, optionId })));
    }
  });
  return view({ ...cart, version: cart.version + 1 }, menu);
}

export async function removeLine(cartId: string, lineId: string): Promise<CartView> {
  const cart = await getCartRow(cartId);
  const lines = await loadLines(cartId);
  if (!lines.some((line) => line.id === lineId)) throw new NotFoundError("Cart line not found");
  await db.transaction(async (tx) => {
    await bumpVersion(tx as unknown as typeof db, cart);
    await tx.delete(cartLines).where(eq(cartLines.id, lineId));
  });
  return view({ ...cart, version: cart.version + 1 }, await loadMenu());
}

export async function clearCart(cartId: string): Promise<CartView> {
  const cart = await getCartRow(cartId);
  await db.transaction(async (tx) => {
    await bumpVersion(tx as unknown as typeof db, cart);
    await tx.delete(cartLines).where(eq(cartLines.cartId, cartId));
  });
  return view({ ...cart, version: cart.version + 1 }, await loadMenu());
}

export async function loadCartForOrder(cartId: string): Promise<{
  cart: CartRow;
  lines: LoadedLine[];
  menu: Menu;
}> {
  const cart = await getCartRow(cartId);
  return { cart, lines: await loadLines(cartId), menu: await loadMenu() };
}

export async function menuHasItem(itemId: string): Promise<boolean> {
  const [row] = await db.select({ id: menuItems.id }).from(menuItems).where(eq(menuItems.id, itemId));
  return Boolean(row);
}
