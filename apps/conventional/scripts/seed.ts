import { readFileSync } from "node:fs";
import { join } from "node:path";

import { hashPassword } from "../lib/auth";
import { normalizeMenu, type RawMenu } from "../lib/domain/catalog";
import { db } from "../lib/db";
import {
  cartLineOptions,
  cartLines,
  carts,
  categories,
  itemOptionGroups,
  menuItems,
  menuMeta,
  optionGroups,
  options,
  staffUsers,
} from "../lib/db/schema";

async function main() {
  const raw = JSON.parse(
    readFileSync(join(process.cwd(), "data/menu.json"), "utf8"),
  ) as RawMenu;
  const menu = normalizeMenu(raw);
  await db.transaction(async (tx) => {
    await tx.delete(cartLineOptions);
    await tx.delete(cartLines);
    await tx.delete(carts);
    await tx.delete(itemOptionGroups);
    await tx.delete(options);
    await tx.delete(optionGroups);
    await tx.delete(menuItems);
    await tx.delete(categories);
    await tx.delete(menuMeta);
    await tx.delete(staffUsers);
    await tx.insert(menuMeta).values({ id: "demo", version: menu.version, currency: menu.currency });
    await tx.insert(categories).values(menu.categories);
    await tx.insert(menuItems).values(
      menu.items.map((item) => ({
        ...item,
        aliases: item.aliases ?? [],
      })),
    );
    await tx.insert(optionGroups).values(
      Object.values(menu.optionGroups).map((group) => ({
        id: group.id,
        name: group.name,
        kind: group.kind,
        required: group.required,
        minSelect: group.minSelect,
        maxSelect: group.maxSelect,
        defaultOptionId: group.defaultOptionId,
      })),
    );
    await tx.insert(options).values(
      Object.values(menu.optionGroups).flatMap((group) =>
        group.options.map((option) => ({
          id: option.id,
          groupId: group.id,
          name: option.name,
          priceDelta: option.priceDelta,
        })),
      ),
    );
    await tx.insert(itemOptionGroups).values(
      menu.items.flatMap((item) =>
        item.optionGroupIds.map((groupId, sequence) => ({
          itemId: item.id,
          groupId,
          sequence,
        })),
      ),
    );
    await tx.insert(staffUsers).values([
      {
        id: "staff_manager",
        email: "manager@jollibee.test",
        passwordHash: hashPassword("manager123"),
        role: "manager",
        branchId: "demo",
      },
      {
        id: "staff_cashier",
        email: "cashier@jollibee.test",
        passwordHash: hashPassword("cashier123"),
        role: "cashier",
        branchId: "demo",
      },
    ]);
  });
  console.log(`seeded ${menu.items.length} items and 2 staff accounts`);
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
