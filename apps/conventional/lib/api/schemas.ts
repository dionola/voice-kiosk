import { z } from "zod";

export const addLineSchema = z.object({
  itemId: z.string().min(1),
  quantity: z.number().int().min(1).max(99),
  optionIds: z.array(z.string()).optional(),
  notes: z.string().max(200).nullable().optional(),
});

export const updateLineSchema = z.object({
  quantity: z.number().int().min(1).max(99).optional(),
  optionIds: z.array(z.string()).optional(),
  notes: z.string().max(200).nullable().optional(),
});

export const discountSchema = z
  .object({
    type: z.enum(["senior", "pwd"]),
    idNumber: z.string().min(1).max(80),
    name: z.string().min(1).max(120),
    covers: z.number().int().min(1).max(20).default(1),
    diners: z.number().int().min(1).max(50).default(1),
  })
  .refine((value) => value.covers <= value.diners, {
    message: "covers cannot exceed diners",
  });

export const createOrderSchema = z.object({
  sessionId: z.string().min(1),
  orderType: z.enum(["dine-in", "take-out"]),
  source: z.enum(["kiosk", "phone", "pos", "agent"]).default("kiosk"),
  tableId: z.string().max(40).nullable().optional(),
  discount: discountSchema.nullable().optional(),
  customerPhone: z.string().max(20).nullable().optional(),
  smsConsent: z.boolean().optional(),
});

export const transitionSchema = z.object({
  event: z.enum([
    "start_preparing",
    "mark_ready",
    "mark_served",
    "complete",
    "cancel",
    "pay",
    "refund",
    "void",
  ]),
  expectedVersion: z.number().int().min(1),
  reason: z.string().max(300).nullable().optional(),
});

export const roleSchema = z.enum(["cashier", "kitchen", "manager", "system"]);

export const scheduleSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)).max(7),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(0).max(1439),
});

export const menuItemPatchSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(600).nullable().optional(),
  price: z.number().int().min(0).optional(),
  image: z.string().max(500).nullable().optional(),
  available: z.boolean().optional(),
  archived: z.boolean().optional(),
  optionGroupIds: z.array(z.string()).optional(),
  schedule: scheduleSchema.nullable().optional(),
});

export const menuItemCreateSchema = z.object({
  categoryId: z.string().min(1).max(80),
  name: z.string().min(1).max(160),
  price: z.number().int().min(0),
  description: z.string().max(600).nullable().optional(),
  image: z.string().max(500).nullable().optional(),
  available: z.boolean().optional(),
  sequence: z.number().int().min(0).optional(),
  optionGroupIds: z.array(z.string()).optional(),
  schedule: scheduleSchema.nullable().optional(),
});

export const discountRequestSchema = z.object({
  discount: discountSchema,
  expectedVersion: z.number().int().min(1),
});

export const paymentTenderSchema = z.object({
  method: z.enum(["cash", "gcash", "maya", "other"]),
  amount: z.number().int().positive(),
  tendered: z.number().int().positive().nullable().optional(),
  reference: z.string().max(120).nullable().optional(),
});

export const recordPaymentSchema = z.object({
  tenders: z.array(paymentTenderSchema).min(1),
  expectedVersion: z.number().int().min(1),
});

export const agentChatSchema = z.object({
  sessionId: z.string().min(1),
  message: z.string().min(1).max(500),
  confirm: z.boolean().optional(),
  preview: z.boolean().optional(),
  orderId: z.string().max(120).nullable().optional(),
});

export const openShiftSchema = z.object({
  openingFloat: z.number().int().min(0),
  openedBy: z.string().min(1).max(80),
});

export const closeShiftSchema = z.object({
  countedCash: z.number().int().min(0),
  closedBy: z.string().min(1).max(80),
});

export const optionGroupPatchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  required: z.boolean().optional(),
  minSelect: z.number().int().min(0).optional(),
  maxSelect: z.number().int().min(1).optional(),
  defaultOptionId: z.string().nullable().optional(),
  options: z
    .array(
      z.object({
        id: z.string().max(80).optional(),
        name: z.string().min(1).max(120),
        priceDelta: z.number().int().min(0),
      }),
    )
    .optional(),
});

export const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(6).max(200),
});

export const staffCreateSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8).max(200),
  role: z.enum(["cashier", "kitchen", "manager"]),
});

export const staffUpdateSchema = z.object({
  role: z.enum(["cashier", "kitchen", "manager"]).optional(),
  password: z.string().min(8).max(200).optional(),
});
