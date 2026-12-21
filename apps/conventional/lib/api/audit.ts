import { and, desc, eq } from "drizzle-orm";
import type { AuditEntry } from "@kiosk/contracts";

import { db } from "../db";
import { orderEvents, orders } from "../db/schema";
import { businessDate } from "../domain/business-date";

const BRANCH_ID = "demo";

export async function listAudit(day = businessDate()): Promise<AuditEntry[]> {
  const rows = await db
    .select({
      id: orderEvents.id,
      orderId: orderEvents.orderId,
      orderNumberDisplay: orders.orderNumberDisplay,
      event: orderEvents.event,
      actorId: orderEvents.actorId,
      actorRole: orderEvents.actorRole,
      fromStatus: orderEvents.fromStatus,
      toStatus: orderEvents.toStatus,
      reason: orderEvents.reason,
      occurredAt: orderEvents.occurredAt,
    })
    .from(orderEvents)
    .innerJoin(orders, eq(orderEvents.orderId, orders.id))
    .where(and(eq(orders.branchId, BRANCH_ID), eq(orders.businessDate, day)))
    .orderBy(desc(orderEvents.occurredAt))
    .limit(100);
  return rows.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() }));
}
