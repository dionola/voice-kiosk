import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CartView } from "@kiosk/contracts";

import { CartPanel } from "../../../packages/kiosk/src/CartPanel";
import { OrderConfirmation } from "../../../packages/kiosk/src/OrderConfirmation";

import { line, order, pricing } from "./fixtures";

function cart(lines = [line()]): CartView {
  return {
    sessionId: "s1",
    branchId: "demo",
    version: 1,
    expiresAt: "2026-12-21T12:00:00Z",
    pricing: pricing(lines),
  };
}

function setup(view: CartView, busy = false) {
  const handlers = {
    onOrderType: vi.fn(),
    onQuantity: vi.fn(),
    onRemove: vi.fn(),
    onClear: vi.fn(),
    onCheckout: vi.fn(),
  };
  render(<CartPanel cart={view} orderType="dine-in" busy={busy} {...handlers} />);
  return handlers;
}

describe("CartPanel", () => {
  it("shows server-priced line totals and the cart total in pesos", () => {
    setup(cart([line(), line({ lineId: "l2", name: "Palabok", quantity: 1, lineTotal: 11500 })]));
    expect(screen.getByText("₱92.00")).toBeInTheDocument();
    expect(screen.getByText("₱115.00")).toBeInTheDocument();
    const total = screen.getByText("Total").parentElement as HTMLElement;
    expect(within(total).getByText("₱207.00")).toBeInTheDocument();
  });

  it("shows options and notes under the line name", () => {
    setup(cart([line({ optionNames: ["Large", "Spicy"], notes: "no onions" })]));
    expect(screen.getByText("Large, Spicy")).toBeInTheDocument();
    expect(screen.getByText("“no onions”")).toBeInTheDocument();
  });

  it("disables checkout and hides Clear for an empty cart", () => {
    setup(cart([]));
    expect(screen.getByText("Tap a menu item to start your order.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Place order" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Clear" })).not.toBeInTheDocument();
  });

  it("disables checkout and says so while an order is being placed", () => {
    setup(cart(), true);
    expect(screen.getByRole("button", { name: "Placing order…" })).toBeDisabled();
  });

  it("reports remove, clear, checkout and order type changes", () => {
    const handlers = setup(cart());
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Place order" }));
    fireEvent.click(screen.getByRole("radio", { name: "Take out" }));
    expect(handlers.onRemove).toHaveBeenCalledWith("l1");
    expect(handlers.onClear).toHaveBeenCalled();
    expect(handlers.onCheckout).toHaveBeenCalled();
    expect(handlers.onOrderType).toHaveBeenCalledWith("take-out");
  });

  it("collects an optional SMS number and consent, and changes quantity and closes", () => {
    const sms = { phone: "", consent: false, onPhone: vi.fn(), onConsent: vi.fn() };
    const onQuantity = vi.fn();
    const onClose = vi.fn();
    render(
      <CartPanel
        cart={cart()}
        orderType="take-out"
        busy={false}
        onOrderType={vi.fn()}
        onQuantity={onQuantity}
        onRemove={vi.fn()}
        onClear={vi.fn()}
        onCheckout={vi.fn()}
        onClose={onClose}
        sms={sms}
      />,
    );
    fireEvent.change(screen.getByLabelText("Mobile number for SMS updates"), { target: { value: "+639171234567" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Close cart" }));
    expect(sms.onPhone).toHaveBeenCalledWith("+639171234567");
    expect(sms.onConsent).toHaveBeenCalledWith(true);
    expect(onClose).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Increase/i }));
    expect(onQuantity).toHaveBeenCalledWith("l1", 3);
  });

  it("marks the active order type", () => {
    setup(cart());
    expect(screen.getByRole("radio", { name: "Dine in" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Take out" })).toHaveAttribute("aria-checked", "false");
  });
});

describe("OrderConfirmation", () => {
  it("shows the queue number, total and a tokenised tracking link", () => {
    render(
      <OrderConfirmation
        created={{ order: order({ orderType: "take-out" }), token: "a b/c" } as never}
        onNewOrder={() => undefined}
      />,
    );
    expect(screen.getByText("A-007")).toBeInTheDocument();
    expect(screen.getByText(/Take out/)).toHaveTextContent("₱92.00");
    expect(screen.getByRole("link", { name: "Track this order" })).toHaveAttribute(
      "href",
      "/status?order=o1&token=a%20b%2Fc",
    );
  });

  it("tells unpaid customers to pay at the counter and paid ones to watch the board", () => {
    const { rerender } = render(
      <OrderConfirmation created={{ order: order(), token: "t" } as never} onNewOrder={() => undefined} />,
    );
    expect(screen.getByText(/pay at the counter/i)).toBeInTheDocument();
    rerender(
      <OrderConfirmation
        created={{ order: order({ paymentStatus: "paid", tableId: "12" }), token: "t" } as never}
        onNewOrder={() => undefined}
      />,
    );
    expect(screen.getByText(/Watch the board/)).toBeInTheDocument();
    expect(screen.getByText(/Table 12/)).toBeInTheDocument();
  });

  it("starts another order", () => {
    const onNewOrder = vi.fn();
    render(<OrderConfirmation created={{ order: order(), token: "t" } as never} onNewOrder={onNewOrder} />);
    fireEvent.click(screen.getByRole("button", { name: "Start another order" }));
    expect(onNewOrder).toHaveBeenCalled();
  });
});
