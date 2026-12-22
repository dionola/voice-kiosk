import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderView } from "@kiosk/contracts";

import { Receipt } from "../../../packages/receipt/src/Receipt";
import { OrderStatusApp } from "../../../packages/status/src/OrderStatusApp";

import { line, order, pricing } from "./fixtures";

const flush = () => act(async () => void (await Promise.resolve()));
const nextPoll = () => act(async () => void (await vi.advanceTimersByTimeAsync(3000)));

async function show(getOrder: () => Promise<OrderView>) {
  render(<OrderStatusApp api={{ getOrder }} orderId="o1" token="t" />);
  await flush();
}

describe("OrderStatusApp", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("moves along as the kitchen works", async () => {
    const getOrder = vi
      .fn()
      .mockResolvedValueOnce(order({ paymentStatus: "paid", status: "preparing", tableId: "4" }))
      .mockResolvedValue(order({ paymentStatus: "paid", status: "ready" }));
    await show(getOrder);
    expect(getOrder).toHaveBeenCalledWith("o1", "t");
    expect(screen.getByText("Dine in · Table 4")).toBeInTheDocument();
    expect(screen.getByText("3")).toHaveClass("bg-neutral-200");
    await nextPoll();
    expect(screen.getByText("3")).toHaveClass("bg-brand-red");
  });

  it("tells an unpaid customer to pay at the counter", async () => {
    await show(vi.fn().mockResolvedValue(order()));
    expect(screen.getByText(/Please pay at the counter/)).toBeInTheDocument();
  });

  it("shows a cancelled order with its reason, not a progress bar", async () => {
    await show(vi.fn().mockResolvedValue(order({ status: "cancelled", cancelReason: "sold out" })));
    expect(screen.getByText("This order was cancelled: sold out")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Order progress" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Please pay/)).not.toBeInTheDocument();
  });

  it("keeps the order on screen through a failed refresh, then recovers", async () => {
    const getOrder = vi.fn().mockResolvedValueOnce(order()).mockRejectedValueOnce(new Error("Network down")).mockResolvedValue(order());
    await show(getOrder);
    await nextPoll();
    expect(screen.getByRole("heading", { name: "Order #A-007" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Reconnecting");
    await nextPoll();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows the reason when the order cannot be opened at all", async () => {
    await show(vi.fn().mockRejectedValue(new Error("This link has expired")));
    expect(screen.getByText("This link has expired")).toBeInTheDocument();
  });
});

describe("Receipt", () => {
  it("prints the tax breakdown, discount, tenders and change", () => {
    const base = pricing([line({ optionNames: ["Regular Fries"], notes: "no ice" })]);
    render(
      <Receipt
        order={order({
          orderType: "take-out",
          paymentStatus: "paid",
          pricing: { ...base, vatExemptSale: 8214, vatAmount: 0, discount: 1643, total: 6571 },
          discount: { type: "senior", idNumber: "123", name: "Lola Remy", covers: 1, diners: 1 },
          payments: [
            { id: "p1", method: "cash", amount: 6571, tendered: 10000, change: 3429, reference: null, createdAt: "" },
          ],
        })}
      />,
    );
    expect(screen.getByText("OR-20261221-A-007")).toBeInTheDocument();
    expect(screen.getByText("TAKE OUT")).toBeInTheDocument();
    expect(screen.getByText("Senior/PWD discount").nextSibling).toHaveTextContent("−₱16.43");
    expect(screen.getByText("Change").nextSibling).toHaveTextContent("₱34.29");
    expect(screen.getByText("SENIOR ID: 123 · Lola Remy")).toBeInTheDocument();
  });
});
