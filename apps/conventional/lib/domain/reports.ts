import type { DailyReport, ItemTotal, PaymentTotal } from "@kiosk/contracts";

export interface ReportLine {
  itemId: string;
  name: string;
  quantity: number;
  lineTotal: number;
}

export interface ReportOrder {
  status: string;
  paymentStatus: string;
  subtotal: number;
  discount: number;
  vatAmount: number;
  total: number;
  payments: { method: string; amount: number }[];
  lines: ReportLine[];
}

interface Totals {
  orders: number;
  cancelled: number;
  gross: number;
  discounts: number;
  vat: number;
  total: number;
  refunds: number;
}

function emptyTotals(): Totals {
  return { orders: 0, cancelled: 0, gross: 0, discounts: 0, vat: 0, total: 0, refunds: 0 };
}

function addOrder(totals: Totals, order: ReportOrder): void {
  totals.orders += 1;
  totals.gross += order.subtotal;
  totals.discounts += order.discount;
  totals.vat += order.vatAmount;
  totals.total += order.total;
  if (order.paymentStatus === "refunded") totals.refunds += order.total;
}

function addPayments(byMethod: Map<string, number>, order: ReportOrder): void {
  for (const payment of order.payments) {
    byMethod.set(payment.method, (byMethod.get(payment.method) ?? 0) + payment.amount);
  }
}

function addLine(byItem: Map<string, ItemTotal>, line: ReportLine): void {
  const current = byItem.get(line.itemId);
  byItem.set(line.itemId, {
    itemId: line.itemId,
    name: line.name,
    quantity: (current?.quantity ?? 0) + line.quantity,
    total: (current?.total ?? 0) + line.lineTotal,
  });
}

function itemTotals(byItem: Map<string, ItemTotal>): ItemTotal[] {
  return [...byItem.values()].sort((left, right) => right.quantity - left.quantity || left.name.localeCompare(right.name));
}

function paymentTotals(byMethod: Map<string, number>): PaymentTotal[] {
  return [...byMethod.entries()]
    .map(([method, amount]) => ({ method, amount }))
    .sort((left, right) => left.method.localeCompare(right.method));
}

export function buildDailyReport(businessDate: string, orders: ReportOrder[]): DailyReport {
  const totals = emptyTotals();
  const byMethod = new Map<string, number>();
  const byItem = new Map<string, ItemTotal>();
  for (const order of orders) {
    if (order.status === "cancelled") {
      totals.cancelled += 1;
      continue;
    }
    addOrder(totals, order);
    addPayments(byMethod, order);
    for (const line of order.lines) addLine(byItem, line);
  }
  return {
    businessDate,
    orderCount: totals.orders,
    cancelledCount: totals.cancelled,
    grossSales: totals.gross,
    discounts: totals.discounts,
    vat: totals.vat,
    total: totals.total,
    refunds: totals.refunds,
    payments: paymentTotals(byMethod),
    items: itemTotals(byItem),
  };
}
