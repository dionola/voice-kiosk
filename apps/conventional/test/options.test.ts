import type { MenuItem, OptionGroup } from "@kiosk/contracts";
import { describe, expect, it } from "vitest";

import { resolveOptions } from "@/lib/domain/options";

const groups: Record<string, OptionGroup> = {
  chicken: {
    id: "chicken",
    name: "Chicken",
    kind: "chicken",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    defaultOptionId: "chicken:regular",
    options: [
      { id: "chicken:regular", name: "Regular", priceDelta: 0 },
      { id: "chicken:spicy", name: "Spicy", priceDelta: 0 },
    ],
  },
  drink: {
    id: "drink",
    name: "Drink",
    kind: "drink",
    required: false,
    minSelect: 0,
    maxSelect: 1,
    defaultOptionId: null,
    options: [
      { id: "drink:coke", name: "Coke", priceDelta: 2000 },
      { id: "drink:sprite", name: "Sprite", priceDelta: 2000 },
    ],
  },
};

const item: MenuItem = {
  id: "meal",
  categoryId: "test",
  name: "Meal",
  description: null,
  price: 8500,
  image: null,
  available: true,
  sequence: 0,
  optionGroupIds: ["chicken", "drink"],
  aliases: [],
  station: "fry",
  discountEligible: true,
};

describe("options", () => {
  it("applies the required default", () => {
    expect(resolveOptions(item, groups, []).map((option) => option.id)).toEqual(["chicken:regular"]);
  });

  it("accepts a requested option in group order", () => {
    expect(
      resolveOptions(item, groups, ["drink:coke", "chicken:spicy"]).map((option) => option.id),
    ).toEqual(["chicken:spicy", "drink:coke"]);
  });

  it("rejects unknown options and too many selections", () => {
    expect(() => resolveOptions(item, groups, ["nope"])).toThrow();
    expect(() =>
      resolveOptions(item, groups, ["chicken:regular", "drink:coke", "drink:sprite"]),
    ).toThrow();
  });

  it("rejects a required group with no default", () => {
    const required = { ...groups.chicken, defaultOptionId: null };
    expect(() => resolveOptions(item, { ...groups, chicken: required }, [])).toThrow();
  });

  it("rejects an item pointing at a missing group", () => {
    expect(() =>
      resolveOptions({ ...item, optionGroupIds: ["missing"] }, groups, []),
    ).toThrow();
  });
});
