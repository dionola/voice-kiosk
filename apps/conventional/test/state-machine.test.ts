import { describe, expect, it } from "vitest";

import { applyEvent, type OrderState } from "@/lib/domain/state-machine";

const base: OrderState = {
  status: "placed",
  paymentStatus: "unpaid",
  payLaterAllowed: false,
  cancelReason: null,
};

describe("order state machine", () => {
  it("requires payment before preparing", () => {
    expect(() => applyEvent(base, "start_preparing", "cashier")).toThrow();
    const paid = applyEvent(base, "pay", "cashier");
    expect(paid.paymentStatus).toBe("paid");
    expect(applyEvent(paid, "start_preparing", "cashier").status).toBe("preparing");
  });

  it("allows pay-later POS orders", () => {
    const state = { ...base, payLaterAllowed: true };
    expect(applyEvent(state, "start_preparing", "kitchen").status).toBe("preparing");
  });

  it("enforces roles and repeated no-ops", () => {
    const paid = { ...base, paymentStatus: "paid" as const };
    expect(() => applyEvent(paid, "mark_ready", "cashier")).toThrow();
    const ready = applyEvent({ ...paid, status: "preparing" }, "mark_ready", "kitchen");
    expect(ready.status).toBe("ready");
    expect(applyEvent(ready, "mark_ready", "kitchen")).toBe(ready);
  });

  it("serves and completes through the cashier", () => {
    const ready = { ...base, status: "ready" as const, paymentStatus: "paid" as const };
    const served = applyEvent(ready, "mark_served", "cashier");
    expect(served.status).toBe("served");
    expect(applyEvent(served, "complete", "cashier").status).toBe("completed");
    expect(() => applyEvent(served, "complete", "kitchen")).toThrow();
  });

  it("requires a manager to cancel from the kitchen and refuses invalid refunds/voids", () => {
    const preparing = { ...base, status: "preparing" as const };
    expect(() => applyEvent(preparing, "cancel", "cashier")).toThrow();
    expect(applyEvent(preparing, "cancel", "manager").status).toBe("cancelled");
    expect(() => applyEvent(base, "refund", "manager")).toThrow();
    expect(() => applyEvent(base, "start_preparing", "manager")).toThrow();
  });

  it("requires a manager to cancel a paid order and handles refunds/voids", () => {
    const paid = { ...base, paymentStatus: "paid" as const };
    expect(() => applyEvent(paid, "cancel", "cashier")).toThrow();
    const cancelled = applyEvent(paid, "cancel", "manager", "kitchen error");
    expect(cancelled.status).toBe("cancelled");
    expect(applyEvent(paid, "refund", "manager").paymentStatus).toBe("refunded");
    expect(applyEvent(base, "void", "manager").paymentStatus).toBe("voided");
    expect(() => applyEvent(paid, "void", "manager")).toThrow();
  });
});
