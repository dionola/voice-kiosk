import { sql } from "drizzle-orm";
import type { AvailabilitySchedule, PaymentView } from "@kiosk/contracts";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const menuMeta = pgTable("menu_meta", {
  id: text("id").primaryKey(),
  version: text("version").notNull(),
  currency: text("currency").notNull().default("PHP"),
});

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  image: text("image"),
  sequence: integer("sequence").notNull().default(0),
});

export const menuItems = pgTable(
  "menu_items",
  {
    id: text("id").primaryKey(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    name: text("name").notNull(),
    description: text("description"),
    price: integer("price").notNull(),
    image: text("image"),
    available: boolean("available").notNull().default(true),
    archived: boolean("archived").notNull().default(false),
    sequence: integer("sequence").notNull().default(0),
    station: text("station").notNull().default("counter"),
    discountEligible: boolean("discount_eligible").notNull().default(true),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    schedule: jsonb("schedule").$type<AvailabilitySchedule | null>(),
  },
  (table) => ({ category: index("menu_items_category_idx").on(table.categoryId) }),
);

export const optionGroups = pgTable("option_groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("option"),
  required: boolean("required").notNull().default(false),
  minSelect: integer("min_select").notNull().default(0),
  maxSelect: integer("max_select").notNull().default(1),
  defaultOptionId: text("default_option_id"),
});

export const options = pgTable(
  "options",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => optionGroups.id),
    name: text("name").notNull(),
    priceDelta: integer("price_delta").notNull().default(0),
  },
  (table) => ({ group: index("options_group_idx").on(table.groupId) }),
);

export const itemOptionGroups = pgTable(
  "item_option_groups",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => optionGroups.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull().default(0),
  },
  (table) => ({ pk: primaryKey({ columns: [table.itemId, table.groupId] }) }),
);

export const carts = pgTable("carts", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const cartLines = pgTable(
  "cart_lines",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => menuItems.id),
    quantity: integer("quantity").notNull(),
    notes: text("notes"),
  },
  (table) => ({ cart: index("cart_lines_cart_idx").on(table.cartId) }),
);

export const cartLineOptions = pgTable(
  "cart_line_options",
  {
    lineId: text("line_id")
      .notNull()
      .references(() => cartLines.id, { onDelete: "cascade" }),
    optionId: text("option_id")
      .notNull()
      .references(() => options.id),
  },
  (table) => ({ pk: primaryKey({ columns: [table.lineId, table.optionId] }) }),
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    orderNumber: integer("order_number").notNull(),
    orderNumberDisplay: text("order_number_display").notNull(),
    branchId: text("branch_id").notNull(),
    sessionId: text("session_id").notNull(),
    status: text("status").notNull().default("placed"),
    paymentStatus: text("payment_status").notNull().default("unpaid"),
    orderType: text("order_type").notNull(),
    source: text("source").notNull(),
    tableId: text("table_id"),
    businessDate: text("business_date").notNull(),
    subtotal: integer("subtotal").notNull(),
    vatableSale: integer("vatable_sale").notNull(),
    vatExemptSale: integer("vat_exempt_sale").notNull(),
    zeroRatedSale: integer("zero_rated_sale").notNull().default(0),
    vatAmount: integer("vat_amount").notNull(),
    discount: integer("discount").notNull().default(0),
    total: integer("total").notNull(),
    discountType: text("discount_type"),
    discountIdNumber: text("discount_id_number"),
    discountName: text("discount_name"),
    discountCovers: integer("discount_covers"),
    discountDiners: integer("discount_diners"),
    payments: jsonb("payments").$type<PaymentView[]>().notNull().default([]),
    notifications: jsonb("notifications").$type<import("@kiosk/contracts").NotificationView[]>().notNull().default([]),
    customerPhone: text("customer_phone"),
    smsConsent: boolean("sms_consent").notNull().default(false),
    payLaterAllowed: boolean("pay_later_allowed").notNull().default(false),
    cancelReason: text("cancel_reason"),
    correlationId: text("correlation_id").notNull(),
    requestHash: text("request_hash").notNull(),
    idempotencyKeyHash: text("idempotency_key_hash").notNull(),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    status: index("orders_status_idx").on(table.branchId, table.status),
    day: index("orders_day_idx").on(table.branchId, table.businessDate),
    number: uniqueIndex("orders_number_idx").on(table.branchId, table.businessDate, table.orderNumber),
  }),
);

export const orderLines = pgTable(
  "order_lines",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    name: text("name").notNull(),
    image: text("image"),
    quantity: integer("quantity").notNull(),
    optionIds: jsonb("option_ids").$type<string[]>().notNull().default([]),
    optionNames: jsonb("option_names").$type<string[]>().notNull().default([]),
    notes: text("notes"),
    unitPrice: integer("unit_price").notNull(),
    lineTotal: integer("line_total").notNull(),
    discountEligible: boolean("discount_eligible").notNull().default(true),
    station: text("station").notNull(),
  },
  (table) => ({ order: index("order_lines_order_idx").on(table.orderId) }),
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    actorId: text("actor_id").notNull(),
    actorRole: text("actor_role").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    reason: text("reason"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  },
  (table) => ({ order: index("order_events_order_idx").on(table.orderId) }),
);

export const counters = pgTable(
  "counters",
  {
    branchId: text("branch_id").notNull(),
    businessDate: text("business_date").notNull(),
    value: integer("value").notNull().default(0),
  },
  (table) => ({ pk: primaryKey({ columns: [table.branchId, table.businessDate] }) }),
);

export const shifts = pgTable(
  "shifts",
  {
    id: text("id").primaryKey(),
    branchId: text("branch_id").notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
    openedBy: text("opened_by").notNull(),
    openingFloat: integer("opening_float").notNull().default(0),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by"),
    countedCash: integer("counted_cash"),
    expectedCash: integer("expected_cash"),
    variance: integer("variance"),
    status: text("status").notNull().default("open"),
  },
  (table) => ({ branch: index("shifts_branch_status_idx").on(table.branchId, table.status) }),
);

export const staffUsers = pgTable("staff_users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(),
  branchId: text("branch_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});
