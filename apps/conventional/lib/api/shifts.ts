import { and, desc, eq, gte, ne } from "drizzle-orm";
import type { CloseShiftInput, OpenShiftInput, Shift, ShiftSummary } from "@kiosk/contracts";

import { db } from "../db";
import { orders, shifts } from "../db/schema";
import { ConflictError, NotFoundError } from "../domain/errors";
import { newId } from "../domain/ids";

const BRANCH_ID = "demo";

type ShiftRow = typeof shifts.$inferSelect;
type OrderRow = typeof orders.$inferSelect;

function view(row: ShiftRow): Shift {
  return {
    id: row.id,
    branchId: row.branchId,
    openedAt: row.openedAt.toISOString(),
    openedBy: row.openedBy,
    openingFloat: row.openingFloat,
    closedAt: row.closedAt?.toISOString() ?? null,
    closedBy: row.closedBy,
    countedCash: row.countedCash,
    expectedCash: row.expectedCash,
    variance: row.variance,
    status: row.status === "closed" ? "closed" : "open",
  };
}

export async function currentShift(): Promise<Shift | null> {
  const [row] = await db
    .select()
    .from(shifts)
    .where(and(eq(shifts.branchId, BRANCH_ID), eq(shifts.status, "open")))
    .orderBy(desc(shifts.openedAt))
    .limit(1);
  return row ? view(row) : null;
}

async function shiftRow(shiftId: string): Promise<ShiftRow> {
  const [row] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
  if (!row) throw new NotFoundError("Shift not found");
  return row;
}

function summarize(shift: Shift, rows: OrderRow[]): ShiftSummary {
  let cash = 0;
  let digital = 0;
  let refunds = 0;
  for (const order of rows) {
    if (order.paymentStatus === "refunded") refunds += order.total;
    for (const payment of order.payments) {
      if (payment.method === "cash") cash += payment.amount;
      else digital += payment.amount;
    }
  }
  return {
    shift,
    orderCount: rows.length,
    grossSales: rows.reduce((sum, order) => sum + order.total, 0),
    cashSales: cash - refunds,
    digitalSales: digital,
  };
}

async function summaryFor(row: ShiftRow): Promise<ShiftSummary> {
  const window = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.branchId, BRANCH_ID),
        gte(orders.createdAt, row.openedAt),
        ne(orders.status, "cancelled"),
      ),
    );
  return summarize(view(row), window);
}

export async function openShift(input: OpenShiftInput): Promise<Shift> {
  if ((await currentShift()) !== null) throw new ConflictError("A shift is already open");
  const [row] = await db
    .insert(shifts)
    .values({
      id: newId("shift"),
      branchId: BRANCH_ID,
      openedAt: new Date(),
      openedBy: input.openedBy,
      openingFloat: input.openingFloat,
    })
    .returning();
  if (!row) throw new ConflictError("Could not open the shift");
  return view(row);
}

export async function getCurrentSummary(): Promise<ShiftSummary> {
  const shift = await currentShift();
  if (!shift) throw new NotFoundError("No open shift");
  return summaryFor(await shiftRow(shift.id));
}

export async function getShiftSummary(shiftId: string): Promise<ShiftSummary> {
  return summaryFor(await shiftRow(shiftId));
}

export async function closeShift(input: CloseShiftInput): Promise<Shift> {
  const shift = await currentShift();
  if (!shift) throw new NotFoundError("No open shift");
  const row = await shiftRow(shift.id);
  const summary = await summaryFor(row);
  const expected = row.openingFloat + summary.cashSales;
  const [updated] = await db
    .update(shifts)
    .set({
      status: "closed",
      closedAt: new Date(),
      closedBy: input.closedBy,
      countedCash: input.countedCash,
      expectedCash: expected,
      variance: input.countedCash - expected,
    })
    .where(and(eq(shifts.id, shift.id), eq(shifts.status, "open")))
    .returning();
  if (!updated) throw new ConflictError("Shift changed concurrently");
  return view(updated);
}
