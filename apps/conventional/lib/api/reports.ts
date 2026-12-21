import { and, eq, inArray } from "drizzle-orm";
import type { DailyReport } from "@kiosk/contracts";

import { db } from "../db";
import { orderLines, orders } from "../db/schema";
import { businessDate } from "../domain/business-date";
import { buildDailyReport, type ReportOrder } from "../domain/reports";

const BRANCH_ID = "demo";

export async function getDailyReport(day = businessDate()): Promise<DailyReport> {
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.branchId, BRANCH_ID), eq(orders.businessDate, day)));
  if (rows.length === 0) return buildDailyReport(day, []);
  const lines = await db
    .select()
    .from(orderLines)
    .where(inArray(orderLines.orderId, rows.map((row) => row.id)));
  const reportOrders: ReportOrder[] = rows.map((row) => ({
    status: row.status,
    paymentStatus: row.paymentStatus,
    subtotal: row.subtotal,
    discount: row.discount,
    vatAmount: row.vatAmount,
    total: row.total,
    payments: row.payments.map((payment) => ({ method: payment.method, amount: payment.amount })),
    lines: lines
      .filter((line) => line.orderId === row.id)
      .map((line) => ({
        itemId: line.itemId,
        name: line.name,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
      })),
  }));
  return buildDailyReport(day, reportOrders);
}
