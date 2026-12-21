import { describe, expect, it } from "vitest";

import { normalizeMenu, type RawMenu } from "@/lib/domain/catalog";

const raw: RawMenu = {
  version: "test",
  currency: "PHP",
  categories: [{ id: "chicken", name: "Chickenjoy", image: null, sequence: 0 }],
  optionGroups: {
    "chicken-type": {
      id: "chicken-type",
      name: "Chicken Type",
      kind: "chicken",
      required: true,
      minSelect: 1,
      maxSelect: 1,
      defaultOptionId: "regular",
      options: [{ id: "regular", name: "Regular", priceDelta: 0 }],
    },
  },
  items: [
    {
      id: "1-pc",
      categoryId: "chicken",
      name: "1-pc. Chickenjoy",
      description: null,
      price: 8500,
      image: null,
      available: true,
      sequence: 0,
      optionGroupIds: ["chicken-type"],
    },
  ],
};

describe("menu normalization", () => {
  it("adds aliases, station, discount eligibility and namespaced option ids", () => {
    const menu = normalizeMenu(raw);
    expect(menu.items[0].station).toBe("fry");
    expect(menu.items[0].aliases).toContain("chickenjoy");
    expect(menu.items[0].discountEligible).toBe(true);
    expect(menu.optionGroups["chicken-type"].options[0].id).toBe("chicken-type:regular");
  });
});
