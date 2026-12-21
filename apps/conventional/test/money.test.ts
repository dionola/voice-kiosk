import { describe, expect, it } from "vitest";

import { removeVat, roundHalfUp, seniorDiscount, splitProportion } from "@/lib/domain/money";

describe("money", () => {
  it("removes 12% VAT and computes the senior discount on the net", () => {
    const { net, vat } = removeVat(112000);
    expect(net).toBe(100000);
    expect(vat).toBe(12000);
    expect(seniorDiscount(net)).toBe(20000);
    expect(net - seniorDiscount(net)).toBe(80000);
  });

  it("rounds half up and splits a group bill", () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(splitProportion(112000, 1, 4)).toBe(28000);
    expect(() => splitProportion(100, 5, 4)).toThrow();
  });
});
