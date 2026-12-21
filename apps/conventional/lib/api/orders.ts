/* eslint-disable complexity, max-params, max-lines-per-function -- first slice; tighten in phase 3 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type {
  BoardOrder,
  CreateOrderInput,
  DiscountGrant,
  OrderEvent,
  OrderView,
  PaymentTender,
  PriceBreakdown,
  PricedLine,
  Role,
} from "@kiosk/contracts";

import { db } from "../db";
import { carts, counters, orderEvents, orderLines, orders } from "../db/schema";
import { businessDate } from "../domain/business-date";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../domain/errors";
import { hashPayload, hashValue, newId, orderIdFor } from "../domain/ids";
import { priceLines, pricePricedLines } from "../domain/pricing";
import { fakeSms, maskPhone } from "../notifications";
import { buildPayments } from "../domain/payments";
import { applyEvent } from "../domain/state-machine";
import { issueOrderToken, verifyOrderToken } from "../domain/tokens";
import { loadCartForOrder } from "./cart";
import { publishOrderEvent } from "../server/events";

const BRANCH_ID = "demo";

type OrderRow = typeof orders.$inferSelect;
type OrderLineRow = typeof orderLines.$inferSelect;

function pricingFor(order: OrderRow, lines: OrderLineRow[]): PriceBreakdown {
  const priced: PricedLine[] = lines.map((line) => ({
    lineId: line.id,
    itemId: line.itemId,
    name: line.name,
    image: line.image,
    quantity: line.quantity,
    optionIds: line.optionIds,
    optionNames: line.optionNames,
    notes: line.notes,
    unitPrice: line.unitPrice,
    lineTotal: line.lineTotal,
    discountEligible: line.discountEligible,
    station: line.station,
  }));
  return {
    currency: "PHP",
    subtotal: order.subtotal,
    vatableSale: order.vatableSale,
    vatExemptSale: order.vatExemptSale,
    zeroRatedSale: order.zeroRatedSale,
    vatAmount: order.vatAmount,
    discount: order.discount,
    total: order.total,
    lines: priced,
  };
}

async function publishOrder(order: OrderView, type: string): Promise<void> {
  await publishOrderEvent({
    type,
    orderId: order.orderId,
    branchId: order.branchId,
    status: order.status,
    paymentStatus: order.paymentStatus,
    version: order.version,
  });
}

function view(order: OrderRow, lines: OrderLineRow[]): OrderView {
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    orderNumberDisplay: order.orderNumberDisplay,
    branchId: order.branchId,
    status: order.status as OrderView["status"],
    paymentStatus: order.paymentStatus as OrderView["paymentStatus"],
    orderType: order.orderType as OrderView["orderType"],
    source: order.source as OrderView["source"],
    tableId: order.tableId,
    businessDate: order.businessDate,
    pricing: pricingFor(order, lines),
    discount: order.discountType
      ? {
          type: order.discountType as DiscountGrant["type"],
          idNumber: order.discountIdNumber ?? "",
          name: order.discountName ?? "",
          covers: order.discountCovers ?? 1,
          diners: order.discountDiners ?? 1,
        }
      : null,
    payments: order.payments ?? [],
    notifications: order.notifications ?? [],
    customerPhoneMasked: order.customerPhone ? maskPhone(order.customerPhone) : null,
    smsConsent: order.smsConsent,
    payLaterAllowed: order.payLaterAllowed,
    cancelReason: order.cancelReason,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    version: order.version,
  };
}

async function loadOrder(orderId: string): Promise<{ order: OrderRow; lines: OrderLineRow[] }> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new NotFoundError("Order not found");
  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
  return { order, lines };
}

function nextNumber(tx: typeof db, day: string) {
  return tx
    .insert(counters)
    .values({ branchId: BRANCH_ID, businessDate: day, value: 1 })
    .onConflictDoUpdate({
      target: [counters.branchId, counters.businessDate],
      set: { value: sql`${counters.value} + 1` },
    })
    .returning({ value: counters.value });
}

function orderValues(
  input: CreateOrderInput,
  orderId: string,
  requestHash: string,
  idempotencyKey: string,
  pricing: ReturnType<typeof priceLines>,
  day: string,
  number: number,
  now: Date,
  correlationId: string,
): typeof orders.$inferInsert {
  return {
    id: orderId,
    orderNumber: number,
    orderNumberDisplay: String(number).padStart(3, "0"),
    branchId: BRANCH_ID,
    sessionId: input.sessionId,
    status: "placed",
    paymentStatus: "unpaid",
    orderType: input.orderType,
    source: input.source ?? "kiosk",
    tableId: input.tableId ?? null,
    businessDate: day,
    subtotal: pricing.subtotal,
    vatableSale: pricing.vatableSale,
    vatExemptSale: pricing.vatExemptSale,
    zeroRatedSale: pricing.zeroRatedSale,
    vatAmount: pricing.vatAmount,
    discount: pricing.discount,
    total: pricing.total,
    discountType: input.discount?.type ?? null,
    discountIdNumber: input.discount?.idNumber ?? null,
    discountName: input.discount?.name ?? null,
    discountCovers: input.discount?.covers ?? null,
    discountDiners: input.discount?.diners ?? null,
    payLaterAllowed: false,
    customerPhone: input.customerPhone ?? null,
    smsConsent: input.smsConsent ?? false,
    correlationId,
    requestHash,
    idempotencyKeyHash: hashValue(idempotencyKey),
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}

function lineValues(
  orderId: string,
  pricing: ReturnType<typeof priceLines>,
): Array<typeof orderLines.$inferInsert> {
  return pricing.lines.map((line) => ({
    id: newId("oline"),
    orderId,
    itemId: line.itemId,
    name: line.name,
    image: line.image,
    quantity: line.quantity,
    optionIds: line.optionIds,
    optionNames: line.optionNames,
    notes: line.notes,
    unitPrice: line.unitPrice,
    lineTotal: line.lineTotal,
    discountEligible: line.discountEligible,
    station: line.station,
  }));
}

export async function createOrder(
  input: CreateOrderInput,
  idempotencyKey: string,
  correlationId: string,
): Promise<{ order: OrderView; token: string; tokenExpiresAt: string }> {
  if (!idempotencyKey.trim()) throw new ValidationError("Idempotency-Key is required");
  const orderId = orderIdFor(BRANCH_ID, idempotencyKey);
  const requestHash = hashPayload({
    sessionId: input.sessionId,
    orderType: input.orderType,
    source: input.source ?? "kiosk",
    tableId: input.tableId ?? null,
    discount: input.discount ?? null,
  });
  const existing = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (existing[0]) {
    if (existing[0].requestHash !== requestHash) {
      throw new ConflictError("Idempotency key was reused with a different order");
    }
    const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
    const token = issueOrderToken(orderId);
    return { order: view(existing[0], lines), token: token.token, tokenExpiresAt: token.expiresAt.toISOString() };
  }

  const { cart, lines, menu } = await loadCartForOrder(input.sessionId);
  const pricing = priceLines(lines, menu, input.discount);
  const now = new Date();
  const day = businessDate(now);
  try {
    const [row] = await db.transaction(async (tx) => {
      const [counter] = await nextNumber(tx as unknown as typeof db, day);
      const [created] = await tx
        .insert(orders)
        .values(
          orderValues(input, orderId, requestHash, idempotencyKey, pricing, day, counter.value, now, correlationId),
        )
        .returning();
      const lineRows = await tx.insert(orderLines).values(lineValues(orderId, pricing)).returning();
      await tx.insert(orderEvents).values({
        id: newId("evt"),
        orderId,
        event: "order.placed",
        actorId: `session:${input.sessionId}`,
        actorRole: "customer",
        toStatus: "placed",
        occurredAt: now,
      });
      await tx.delete(carts).where(eq(carts.id, cart.id));
      return [{ order: created, lines: lineRows }] as const;
    });
    if (!row) throw new Error("order transaction returned no row");
    const token = issueOrderToken(orderId);
    const orderView = view(row.order, row.lines);
    await publishOrder(orderView, "order.placed");
    return { order: orderView, token: token.token, tokenExpiresAt: token.expiresAt.toISOString() };
  } catch (error) {
    const raced = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (raced[0] && raced[0].requestHash === requestHash) {
      const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
      const token = issueOrderToken(orderId);
      return { order: view(raced[0], lines), token: token.token, tokenExpiresAt: token.expiresAt.toISOString() };
    }
    throw error;
  }
}

export async function listOrders(statuses: OrderView["status"][]): Promise<OrderView[]> {
  const rows = await db
    .select()
    .from(orders)
    .where(inArray(orders.status, statuses))
    .orderBy(desc(orders.createdAt));
  if (rows.length === 0) return [];
  const lines = await db
    .select()
    .from(orderLines)
    .where(inArray(orderLines.orderId, rows.map((row) => row.id)));
  return rows.map((row) => view(row, lines.filter((line) => line.orderId === row.id)));
}

export async function listBoard(): Promise<BoardOrder[]> {
  const rows = await db
    .select({
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      orderNumberDisplay: orders.orderNumberDisplay,
      status: orders.status,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(inArray(orders.status, ["preparing", "ready"]))
    .orderBy(orders.createdAt);
  return rows.map((row) => ({
    ...row,
    status: row.status as BoardOrder["status"],
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function applyDiscount(
  orderId: string,
  discount: DiscountGrant,
  expectedVersion: number,
  role: Role,
): Promise<OrderView> {
  if (role !== "cashier" && role !== "manager") throw new ForbiddenError("cashier or manager only");
  const { order, lines } = await loadOrder(orderId);
  if (order.version !== expectedVersion) throw new ConflictError("Order changed; reload and retry");
  if (order.paymentStatus !== "unpaid") throw new ConflictError("Discount must be applied before payment");
  if (order.status === "cancelled") throw new ForbiddenError("Cannot discount a cancelled order");
  const current = view(order, lines);
  const pricing = pricePricedLines(current.pricing.lines, discount);
  const now = new Date();
  const [updated] = await db
    .update(orders)
    .set({
      subtotal: pricing.subtotal,
      vatableSale: pricing.vatableSale,
      vatExemptSale: pricing.vatExemptSale,
      zeroRatedSale: pricing.zeroRatedSale,
      vatAmount: pricing.vatAmount,
      discount: pricing.discount,
      total: pricing.total,
      discountType: discount.type,
      discountIdNumber: discount.idNumber,
      discountName: discount.name,
      discountCovers: discount.covers,
      discountDiners: discount.diners,
      version: order.version + 1,
      updatedAt: now,
    })
    .where(and(eq(orders.id, orderId), eq(orders.version, expectedVersion)))
    .returning();
  if (!updated) throw new ConflictError("Order changed; reload and retry");
  await db.insert(orderEvents).values({
    id: newId("evt"),
    orderId,
    event: "order.discount_applied",
    actorId: `${role}-pos`,
    actorRole: role,
    fromStatus: order.status,
    toStatus: updated.status,
    reason: `${discount.type} discount applied`,
    occurredAt: now,
  });
  const result = view(updated, lines);
  await publishOrder(result, "order.discount_applied");
  return result;
}

export async function recordPayment(
  orderId: string,
  tenders: PaymentTender[],
  expectedVersion: number,
  role: Role,
): Promise<OrderView> {
  const { order, lines } = await loadOrder(orderId);
  if (order.version !== expectedVersion) throw new ConflictError("Order changed; reload and retry");
  if (order.paymentStatus !== "unpaid") throw new ConflictError("Order is already paid");
  applyEvent(
    {
      status: order.status as OrderView["status"],
      paymentStatus: order.paymentStatus as OrderView["paymentStatus"],
      payLaterAllowed: order.payLaterAllowed,
      cancelReason: order.cancelReason,
    },
    "pay",
    role,
  );
  const payments = buildPayments(tenders, order.total);
  const now = new Date();
  const [updated] = await db
    .update(orders)
    .set({
      paymentStatus: "paid",
      payments: [...(order.payments ?? []), ...payments],
      version: order.version + 1,
      updatedAt: now,
    })
    .where(and(eq(orders.id, orderId), eq(orders.version, expectedVersion)))
    .returning();
  if (!updated) throw new ConflictError("Order changed; reload and retry");
  await db.insert(orderEvents).values({
    id: newId("evt"),
    orderId,
    event: "order.paid",
    actorId: `${role}-pos`,
    actorRole: role,
    fromStatus: order.status,
    toStatus: updated.status,
    reason: "counter payment",
    occurredAt: now,
  });
  const result = view(updated, lines);
  await publishOrder(result, "order.paid");
  return result;
}

export async function getOrderRecord(orderId: string): Promise<OrderView> {
  const { order, lines } = await loadOrder(orderId);
  return view(order, lines);
}

export async function getOrder(orderId: string, token: string): Promise<OrderView> {
  verifyOrderToken(token, orderId);
  const { order, lines } = await loadOrder(orderId);
  return view(order, lines);
}

function stateOf(order: OrderRow) {
  return {
    status: order.status as OrderView["status"],
    paymentStatus: order.paymentStatus as OrderView["paymentStatus"],
    payLaterAllowed: order.payLaterAllowed,
    cancelReason: order.cancelReason,
  };
}

function sameState(a: ReturnType<typeof stateOf>, b: ReturnType<typeof stateOf>): boolean {
  return (
    a.status === b.status &&
    a.paymentStatus === b.paymentStatus &&
    a.cancelReason === b.cancelReason
  );
}

export async function transitionOrder(
  orderId: string,
  event: OrderEvent,
  role: Role,
  expectedVersion: number,
  reason: string | null,
): Promise<OrderView> {
  const { order, lines } = await loadOrder(orderId);
  if (order.version !== expectedVersion) throw new ConflictError("Order changed; reload and retry");
  const state = stateOf(order);
  const next = applyEvent(state, event, role, reason);
  if (sameState(state, next)) return view(order, lines);
  const now = new Date();
  const notifications =
    next.status === "ready" &&
    state.status !== "ready" &&
    order.smsConsent &&
    order.customerPhone
      ? [
          ...(order.notifications ?? []),
          fakeSms(
            order.customerPhone,
            `Order #${order.orderNumberDisplay} is ready for pickup at Jollibee.`,
          ),
        ]
      : (order.notifications ?? []);
  const updated = await db
    .update(orders)
    .set({
      status: next.status,
      paymentStatus: next.paymentStatus,
      cancelReason: next.cancelReason,
      notifications,
      version: order.version + 1,
      updatedAt: now,
    })
    .where(and(eq(orders.id, orderId), eq(orders.version, expectedVersion)))
    .returning();
  if (updated.length === 0) throw new ConflictError("Order changed; reload and retry");
  await db.insert(orderEvents).values({
    id: newId("evt"),
    orderId,
    event: `order.${event}`,
    actorId: "staff",
    actorRole: role,
    fromStatus: order.status,
    toStatus: next.status,
    reason,
    occurredAt: now,
  });
  const result = view(updated[0], lines);
  await publishOrder(result, "order.status_changed");
  return result;
}
