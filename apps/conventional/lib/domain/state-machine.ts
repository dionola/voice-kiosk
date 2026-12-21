import type {
  OrderEvent,
  OrderStatus,
  PaymentStatus,
  Role,
} from "@kiosk/contracts";

import { ForbiddenError } from "./errors";

export interface OrderState {
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  payLaterAllowed: boolean;
  cancelReason: string | null;
}

const ALLOWED: Record<OrderEvent, Role[]> = {
  start_preparing: ["cashier", "kitchen", "manager"],
  mark_ready: ["kitchen", "manager"],
  mark_served: ["cashier", "manager"],
  complete: ["cashier", "manager", "system"],
  cancel: ["cashier", "manager"],
  pay: ["cashier", "manager", "system"],
  refund: ["manager", "system"],
  void: ["manager"],
};

const REPEAT: Record<OrderEvent, OrderStatus | PaymentStatus> = {
  start_preparing: "preparing",
  mark_ready: "ready",
  mark_served: "served",
  complete: "completed",
  cancel: "cancelled",
  pay: "paid",
  refund: "refunded",
  void: "voided",
};

function requireRole(event: OrderEvent, role: Role): void {
  if (!ALLOWED[event].includes(role)) {
    throw new ForbiddenError(`${role} cannot perform ${event}`, { event, role });
  }
}

function requireStatus(state: OrderState, event: OrderEvent, allowed: OrderStatus[]): void {
  if (!allowed.includes(state.status)) {
    throw new ForbiddenError(`cannot ${event} from ${state.status}`, { event, status: state.status });
  }
}

function repeat(state: OrderState, event: OrderEvent): boolean {
  const target = REPEAT[event];
  return (["placed", "preparing", "ready", "served", "completed", "cancelled"] as string[]).includes(
    target,
  )
    ? state.status === target
    : state.paymentStatus === target;
}

function startPreparing(state: OrderState): OrderState {
  requireStatus(state, "start_preparing", ["placed"]);
  if (state.paymentStatus !== "paid" && !state.payLaterAllowed) {
    throw new ForbiddenError("order must be paid before preparation");
  }
  return { ...state, status: "preparing" };
}

function cancel(state: OrderState, role: Role, reason: string | null): OrderState {
  requireStatus(state, "cancel", ["placed", "preparing", "ready"]);
  const needsManager = state.paymentStatus === "paid" || state.status !== "placed";
  if (needsManager && role !== "manager") {
    throw new ForbiddenError("manager approval is required to cancel");
  }
  return { ...state, status: "cancelled", cancelReason: reason };
}

function pay(state: OrderState): OrderState {
  if (state.status === "cancelled") throw new ForbiddenError("cannot pay a cancelled order");
  return { ...state, paymentStatus: "paid" };
}

function refund(state: OrderState): OrderState {
  if (state.paymentStatus !== "paid") {
    throw new ForbiddenError("only a paid order can be refunded");
  }
  return { ...state, paymentStatus: "refunded" };
}

function voidOrder(state: OrderState): OrderState {
  if (state.paymentStatus !== "unpaid") {
    throw new ForbiddenError("only an unpaid order can be voided");
  }
  return { ...state, paymentStatus: "voided", status: "cancelled" };
}

const HANDLERS: Record<OrderEvent, (state: OrderState, role: Role, reason: string | null) => OrderState> = {
  start_preparing: (state) => startPreparing(state),
  mark_ready: (state) => {
    requireStatus(state, "mark_ready", ["preparing"]);
    return { ...state, status: "ready" };
  },
  mark_served: (state) => {
    requireStatus(state, "mark_served", ["ready"]);
    return { ...state, status: "served" };
  },
  complete: (state) => {
    requireStatus(state, "complete", ["served"]);
    return { ...state, status: "completed" };
  },
  cancel: (state, role, reason) => cancel(state, role, reason),
  pay: (state) => pay(state),
  refund: (state) => refund(state),
  void: (state) => voidOrder(state),
};

export function applyEvent(
  state: OrderState,
  event: OrderEvent,
  role: Role,
  reason: string | null = null,
): OrderState {
  requireRole(event, role);
  if (repeat(state, event)) return state;
  return HANDLERS[event](state, role, reason);
}
