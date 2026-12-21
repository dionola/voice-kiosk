import type { DailyReport } from "@kiosk/contracts";

const pesos = (cents: number) => (cents / 100).toFixed(2);

function escape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function toCsv(report: DailyReport): string {
  const summary = [
    ["business_date", report.businessDate],
    ["orders", String(report.orderCount)],
    ["cancelled", String(report.cancelledCount)],
    ["gross_sales", pesos(report.grossSales)],
    ["discounts", pesos(report.discounts)],
    ["vat", pesos(report.vat)],
    ["total", pesos(report.total)],
    ["refunds", pesos(report.refunds)],
  ];
  const payments = [
    ["payment_method", "amount"],
    ...report.payments.map((payment) => [payment.method, pesos(payment.amount)]),
  ];
  const items = [
    ["item_id", "item_name", "quantity", "total"],
    ...report.items.map((item) => [item.itemId, item.name, String(item.quantity), pesos(item.total)]),
  ];
  return [summary, payments, items]
    .map((section) => section.map((row) => row.map(escape).join(",")).join("\n"))
    .join("\n\n");
}
