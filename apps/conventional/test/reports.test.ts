import { describe, expect, it } from "vitest";

import { buildDailyReport, type ReportOrder } from "@/lib/domain/reports";

function order(overrides: Partial<ReportOrder> = {}): ReportOrder {
  return {
    status: "paid",
    paymentStatus: "paid",
    subtotal: 8500,
    discount: 0,
    vatAmount: 911,
    total: 8500,
    payments: [{ method: "cash", amount: 8500 }],
    lines: [{ itemId: "1-pc-chickenjoy", name: "1-pc. Chickenjoy", quantity: 1, lineTotal: 8500 }],
    ...overrides,
  };
}

describe("daily report", () => {
  it("sums sold orders and ignores cancelled ones", () => {
    const report = buildDailyReport("2026-12-04", [
      order(),
      order({ status: "cancelled", payments: [] }),
    ]);
    expect(report.orderCount).toBe(1);
    expect(report.cancelledCount).toBe(1);
    expect(report.grossSales).toBe(8500);
    expect(report.vat).toBe(911);
    expect(report.total).toBe(8500);
    expect(report.payments).toEqual([{ method: "cash", amount: 8500 }]);
    expect(report.items[0].quantity).toBe(1);
  });

  it("combines repeated items and counts refunds", () => {
    const report = buildDailyReport("2026-12-04", [
      order({ paymentStatus: "refunded", payments: [{ method: "maya", amount: 8500 }] }),
      order({ payments: [{ method: "gcash", amount: 4000 }, { method: "cash", amount: 4500 }] }),
    ]);
    expect(report.orderCount).toBe(2);
    expect(report.refunds).toBe(8500);
    expect(report.total).toBe(17000);
    expect(report.items[0]).toEqual({
      itemId: "1-pc-chickenjoy",
      name: "1-pc. Chickenjoy",
      quantity: 2,
      total: 17000,
    });
    expect(report.payments.map((payment) => payment.method)).toEqual(["cash", "gcash", "maya"]);
  });

  it("is all zero on an empty day", () => {
    const report = buildDailyReport("2026-12-05", []);
    expect(report.orderCount).toBe(0);
    expect(report.payments).toEqual([]);
    expect(report.items).toEqual([]);
  });
});
