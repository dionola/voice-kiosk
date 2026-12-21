import type { Menu, MenuItem } from "@kiosk/contracts";

export interface RawMenu {
  version: string;
  currency: "PHP";
  categories: Menu["categories"];
  optionGroups: Menu["optionGroups"];
  items: Array<Omit<MenuItem, "aliases" | "station" | "discountEligible">>;
}

const STATION_RULES: Array<[string[], string]> = [
  [["juice", "coke", "sprite", "coffee", "tea", "water", "float"], "drinks"],
  [["chickenjoy", "fries", "nugget", "bucket"], "fry"],
  [["burger", "steak", "hotdog", "sandwich"], "grill"],
  [["spaghetti", "palabok", "pasta", "noodle"], "pasta"],
  [["sundae", "pie", "ice cream"], "dessert"],
];

function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stationFor(name: string, categoryName: string): string {
  const haystack = `${name} ${categoryName}`.toLowerCase();
  return STATION_RULES.find(([words]) => words.some((word) => haystack.includes(word)))?.[1] ?? "counter";
}

function discountEligible(name: string, categoryName: string): boolean {
  return !/(kiddie|kids|beer|wine)/i.test(`${name} ${categoryName}`);
}

function aliasesFor(name: string): string[] {
  const base = normalize(name);
  const aliases = new Set([base]);
  const fragments: Record<string, string[]> = {
    chickenjoy: ["chickenjoy", "chicken joy"],
    spaghetti: ["spag", "spaghetti"],
    yumburger: ["yum", "yum burger"],
    hotdog: ["hotdog", "hot dog"],
    palabok: ["palabok", "pancit palabok"],
    burger: ["burger"],
    fries: ["fries"],
    sundae: ["sundae"],
    pie: ["pie"],
    coke: ["coke", "coca cola"],
    sprite: ["sprite"],
    juice: ["juice"],
  };
  for (const [fragment, extra] of Object.entries(fragments)) {
    if (base.includes(fragment)) extra.forEach((alias) => aliases.add(alias));
  }
  return [...aliases].sort();
}

export function normalizeMenu(raw: RawMenu): Menu {
  const categoryNames = new Map(raw.categories.map((category) => [category.id, category.name]));
  const optionGroups = Object.fromEntries(
    Object.entries(raw.optionGroups).map(([groupId, group]) => [
      groupId,
      {
        ...group,
        defaultOptionId: group.defaultOptionId
          ? `${groupId}:${group.defaultOptionId}`
          : null,
        options: group.options.map((option) => ({
          ...option,
          id: `${groupId}:${option.id}`,
        })),
      },
    ]),
  );
  return {
    ...raw,
    optionGroups,
    items: raw.items.map((item) => {
      const categoryName = categoryNames.get(item.categoryId) ?? "";
      return {
        ...item,
        aliases: aliasesFor(item.name),
        station: stationFor(item.name, categoryName),
        discountEligible: discountEligible(item.name, categoryName),
      };
    }),
  };
}
