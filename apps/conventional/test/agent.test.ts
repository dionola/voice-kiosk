import { describe, expect, it } from "vitest";
import type { Menu, MenuItem } from "@kiosk/contracts";

import { normalizeQuantity, plan, searchMenu } from "@/lib/domain/agent";

function item(id: string, name: string, extra: Partial<MenuItem> = {}): MenuItem {
  return {
    id,
    categoryId: "chickenjoy",
    name,
    description: null,
    price: 8500,
    image: null,
    available: true,
    sequence: 0,
    optionGroupIds: [],
    aliases: [name.toLowerCase()],
    station: "counter",
    discountEligible: true,
    ...extra,
  };
}

const menu: Menu = {
  version: "test",
  currency: "PHP",
  categories: [{ id: "chickenjoy", name: "Chickenjoy", image: null, sequence: 0 }],
  optionGroups: {},
  items: [
    item("yumburger", "Yumburger"),
    item("1-pc-chickenjoy", "1-pc. Chickenjoy", { aliases: ["chickenjoy", "1 pc chickenjoy"] }),
    item("2-pc-chickenjoy", "2-pc. Chickenjoy", { aliases: ["chickenjoy", "2 pc chickenjoy"] }),
    item("jolly-spaghetti", "Jolly Spaghetti", { aliases: ["spag", "spaghetti"] }),
  ],
};

describe("agent planner", () => {
  it("normalises Taglish numbers and extracts notes", () => {
    expect(normalizeQuantity("dalawang yumburger")).toBe("2 yumburger");
    const [add] = plan("2 yumburger walang sibuyas", menu);
    expect(add).toMatchObject({ kind: "add", itemId: "yumburger", quantity: 2, notes: "no onions" });
  });

  it("adds multiple items in one utterance", () => {
    const actions = plan("2 yumburger tapos jolly spaghetti", menu);
    expect(actions.map((action) => action.kind)).toEqual(["add", "add"]);
    expect(actions[1]).toMatchObject({ itemId: "jolly-spaghetti" });
  });

  it("accepts exact item names that contain a quantity", () => {
    expect(plan("1-pc. Chickenjoy", menu)[0]).toMatchObject({
      kind: "add",
      itemId: "1-pc-chickenjoy",
      quantity: 1,
    });
    expect(plan("2 1-pc chickenjoy", menu)[0]).toMatchObject({ quantity: 2 });
  });

  it("asks instead of guessing between variants", () => {
    const [action] = plan("chickenjoy", menu);
    expect(action.kind).toBe("clarify");
    if (action.kind === "clarify") expect(action.options.length).toBeGreaterThan(1);
  });

  it("handles unknown items, remove, cart, checkout and status", () => {
    expect(plan("sushi", menu)[0].kind).toBe("unknown");
    expect(plan("tanggalin ang yumburger", menu)[0]).toMatchObject({ kind: "remove" });
    expect(plan("ano nasa cart", menu)[0].kind).toBe("cart");
    expect(plan("checkout", menu)[0]).toMatchObject({ kind: "checkout", orderType: "dine-in" });
    expect(plan("take out checkout", menu)[0]).toMatchObject({ kind: "checkout", orderType: "take-out" });
    expect(plan("status ng order", menu)[0].kind).toBe("status");
  });

  it("searches by alias", () => {
    expect(searchMenu(menu, "spag")[0].id).toBe("jolly-spaghetti");
  });
});
