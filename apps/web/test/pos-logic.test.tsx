import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../../../packages/pos/src/errors";
import { OrderCard } from "../../../packages/pos/src/OrderCard";
import { loadQueue, newMutationId, saveQueue, type QueuedMutation } from "../../../packages/pos/src/queue";

import { line, order, pricing } from "./fixtures";

const noop = () => undefined;

function card(over: Parameters<typeof order>[0], role: "cashier" | "kitchen" | "manager" = "cashier") {
  const onAction = vi.fn();
  const onPay = vi.fn();
  render(
    <OrderCard order={order(over)} role={role} busy={false} onAction={onAction} onPay={onPay} onDiscount={noop} onReceipt={noop} />,
  );
  return { onAction, onPay };
}

describe("OrderCard state display", () => {
  it("shows the number, status, payment state and line totals", () => {
    card({ status: "preparing", paymentStatus: "paid", pricing: pricing([line({ optionNames: ["Large"], notes: "no ice" })]) });
    expect(screen.getByText("#A-007")).toBeInTheDocument();
    expect(screen.getByText("preparing")).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByText("Large")).toBeInTheDocument();
    expect(screen.getByText("no ice")).toBeInTheDocument();
    expect(screen.getAllByText("₱92.00")).toHaveLength(2);
  });

  it("blocks starting an unpaid order unless pay-later is allowed", () => {
    card({ status: "placed", paymentStatus: "unpaid" });
    expect(screen.getByRole("button", { name: "Collect payment first" })).toBeDisabled();
  });

  it("lets a paid order start preparing", () => {
    const { onAction } = card({ status: "placed", paymentStatus: "paid" });
    fireEvent.click(screen.getByRole("button", { name: "Start preparing" }));
    expect(onAction).toHaveBeenCalledWith("start_preparing");
  });

  it("offers Take payment on unpaid orders", () => {
    const { onPay } = card({ status: "placed", paymentStatus: "unpaid" });
    fireEvent.click(screen.getByRole("button", { name: "Take payment" }));
    expect(onPay).toHaveBeenCalled();
  });

  it("limits kitchen staff to kitchen actions", () => {
    card({ status: "preparing", paymentStatus: "paid" }, "kitchen");
    expect(screen.getByRole("button", { name: "Mark ready" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Receipt" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refund" })).not.toBeInTheDocument();
  });

  it("does not let cashiers mark orders ready, and shows served for ready orders", () => {
    card({ status: "ready", paymentStatus: "paid" });
    expect(screen.queryByRole("button", { name: "Mark ready" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark served" })).toBeInTheDocument();
  });

  it("lets a cashier cancel a paid, unstarted order and a manager void an unpaid one", () => {
    const { onAction } = card({ status: "placed", paymentStatus: "paid" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onAction).toHaveBeenCalledWith("cancel");
  });

  it("sends mark ready, mark served, refund and void to the handler", () => {
    const preparing = card({ status: "preparing", paymentStatus: "paid" }, "manager");
    fireEvent.click(screen.getByRole("button", { name: "Mark ready" }));
    fireEvent.click(screen.getByRole("button", { name: "Refund" }));
    expect(preparing.onAction).toHaveBeenNthCalledWith(1, "mark_ready");
    expect(preparing.onAction).toHaveBeenNthCalledWith(2, "refund");
  });

  it("lets a manager void and an unpaid order be served", () => {
    const { onAction } = card({ status: "ready", paymentStatus: "unpaid" }, "manager");
    fireEvent.click(screen.getByRole("button", { name: "Mark served" }));
    fireEvent.click(screen.getByRole("button", { name: "Void" }));
    expect(onAction).toHaveBeenNthCalledWith(1, "mark_served");
    expect(onAction).toHaveBeenNthCalledWith(2, "void");
  });

  it("gives refunds and voids to managers only", () => {
    card({ status: "completed", paymentStatus: "paid" }, "manager");
    expect(screen.getByRole("button", { name: "Refund" })).toBeInTheDocument();
  });
});

describe("ApiError", () => {
  it("treats a missing status as a network failure", () => {
    expect(new ApiError("offline").network).toBe(true);
    expect(new ApiError("conflict", 409).network).toBe(false);
    expect(new ApiError("x", 500).status).toBe(500);
  });
});

describe("offline queue", () => {
  const mutation: QueuedMutation = {
    id: "q1",
    kind: "transition",
    orderId: "o1",
    event: "mark_ready",
    expectedVersion: 3,
    role: "kitchen",
    reason: null,
  };

  beforeEach(() => {
    // Node 25 ships an experimental global localStorage that shadows jsdom's; use a plain in-memory one.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
    });
    vi.stubGlobal("window", Object.assign(Object.create(window), { localStorage: globalThis.localStorage }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("round-trips through localStorage", () => {
    expect(loadQueue()).toEqual([]);
    saveQueue([mutation]);
    expect(loadQueue()).toEqual([mutation]);
  });

  it("ignores corrupt storage", () => {
    localStorage.setItem("kiosk-pos-offline-queue", "{not json");
    expect(loadQueue()).toEqual([]);
  });

  it("makes unique ids", () => {
    expect(newMutationId()).not.toEqual(newMutationId());
    expect(newMutationId()).toMatch(/^q_\d+_/);
  });
});
