import type { Menu, MenuItem } from "@kiosk/contracts";
import { describe, expect, it } from "vitest";

import { discountGrant, priceLines } from "@/lib/domain/pricing";

function item(id: string, price: number, eligible = true): MenuItem {
  return {
    id,
    categoryId: "test",
    name: id,
    description: null,
    price,
    image: null,
    available: true,
    sequence: 0,
    optionGroupIds: [],
    aliases: [],
    station: "counter",
    discountEligible: eligible,
  };
}

const menu: Menu = {
  version: "test",
  currency: "PHP",
  categories: [{ id: "test", name: "Test", image: null, sequence: 0 }],
  optionGroups: {},
  items: [item("meal", 112000), item("beer", 11200, false)],
};

const line = (itemId: string) => ({
  lineId: `line_${itemId}`,
  itemId,
  quantity: 1,
  optionIds: [],
  notes: null,
});

describe("pricing", () => {
  it("adds VAT for a normal sale", () => {
    const result = priceLines([line("meal")], menu);
    expect(result.total).toBe(112000);
    expect(result.vatAmount).toBe(12000);
    expect(result.vatableSale).toBe(100000);
  });

  it("gives the senior discount on the VAT-exclusive amount", () => {
    const result = priceLines([line("meal")], menu, {
      type: "senior",
      idNumber: "SC-1",
      name: "Lola",
      covers: 1,
      diners: 1,
    });
    expect(result.total).toBe(80000);
    expect(result.discount).toBe(20000);
    expect(result.vatAmount).toBe(0);
    expect(result.vatExemptSale).toBe(100000);
  });

  it("keeps ineligible items VATable and splits group shares", () => {
    const result = priceLines([line("meal"), line("beer")], menu, {
      type: "pwd",
      idNumber: "PWD-1",
      name: "Ana",
      covers: 1,
      diners: 2,
    });
    expect(result.subtotal).toBe(123200);
    expect(result.total).toBe(107200);
  });

  it("prices configured options and rejects unknown/unavailable items", () => {
    const withOptions: Menu = {
      ...menu,
      optionGroups: {
        drink: {
          id: "drink",
          name: "Drink",
          kind: "drink",
          required: false,
          minSelect: 0,
          maxSelect: 1,
          defaultOptionId: null,
          options: [{ id: "drink:coke", name: "Coke", priceDelta: 2000 }],
        },
      },
      items: [{ ...item("meal", 112000), optionGroupIds: ["drink"] }],
    };
    const priced = priceLines([{ ...line("meal"), optionIds: ["drink:coke"] }], withOptions);
    expect(priced.total).toBe(114000);
    expect(() =>
      priceLines([{ ...line("meal"), optionIds: ["nope"] }], withOptions),
    ).toThrow();
    expect(() =>
      priceLines([line("meal")], { ...menu, items: [{ ...item("meal", 100), available: false }] }),
    ).toThrow();
    expect(() =>
      priceLines([line("missing")], menu),
    ).toThrow();
  });

  it("validates discount grants", () => {
    expect(discountGrant({ type: "senior", idNumber: "1", name: "Lola" }).covers).toBe(1);
    expect(() =>
      discountGrant({ type: "senior", idNumber: "1", name: "Lola", covers: 3, diners: 2 }),
    ).toThrow();
  });

  it("rejects empty carts and non-eligible-only discounts", () => {
    expect(() => priceLines([], menu)).toThrow();
    expect(() =>
      priceLines([line("beer")], menu, {
        type: "senior",
        idNumber: "SC-1",
        name: "Lola",
        covers: 1,
        diners: 1,
      }),
    ).toThrow();
  });
});
