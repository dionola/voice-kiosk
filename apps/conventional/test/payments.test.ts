import { describe, expect, it } from "vitest";

import { buildPayments } from "@/lib/domain/payments";
import { pricePricedLines } from "@/lib/domain/pricing";
import type { PricedLine } from "@kiosk/contracts";

const line: PricedLine = {
  lineId: "l1",
  itemId: "meal",
  name: "Meal",
  image: null,
  quantity: 1,
  optionIds: [],
  optionNames: [],
  notes: null,
  unitPrice: 112000,
  lineTotal: 112000,
  discountEligible: true,
  station: "counter",
};

describe("payments", () => {
  it("computes cash change and split tenders", () => {
    const payments = buildPayments(
      [
        { method: "cash", amount: 4000, tendered: 5000 },
        { method: "gcash", amount: 4500 },
      ],
      8500,
    );
    expect(payments[0].change).toBe(1000);
    expect(payments[1].change).toBe(0);
  });

  it("rejects wrong totals and e-wallet overpayment", () => {
    expect(() => buildPayments([], 100)).toThrow();
    expect(() => buildPayments([{ method: "cash", amount: 100 }], 200)).toThrow();
    expect(() =>
      buildPayments([{ method: "gcash", amount: 100, tendered: 200 }], 100),
    ).toThrow();
    expect(() =>
      buildPayments([{ method: "cash", amount: 100, tendered: 50 }], 100),
    ).toThrow();
  });
});

describe("reprice", () => {
  it("applies the senior discount to the VAT-exclusive amount", () => {
    const result = pricePricedLines([line], {
      type: "senior",
      idNumber: "SC-1",
      name: "Lola",
      covers: 1,
      diners: 1,
    });
    expect(result.total).toBe(80000);
    expect(result.discount).toBe(20000);
  });
});
