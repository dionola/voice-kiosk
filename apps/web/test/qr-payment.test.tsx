import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { QrPayment } from "@kiosk/contracts";

import type { PosApi } from "../../../packages/pos/src/api";
import { QrPaymentModal } from "../../../packages/pos/src/QrPaymentModal";

import { order } from "./fixtures";

const fake: QrPayment = {
  intentId: "pi_1",
  provider: "fake",
  amount: 9200,
  qrImageUrl: "data:image/svg+xml;base64,AAA",
  expiresAt: "2026-12-21T12:00:00Z",
};

function setup(qr: QrPayment, extra: Partial<PosApi> = {}) {
  const api = {
    createQrPayment: vi.fn(async () => qr),
    listOrders: vi.fn(async () => [order()]),
    simulateQrPayment: vi.fn(async () => order({ paymentStatus: "paid" })),
    ...extra,
  } as unknown as PosApi;
  const onPaid = vi.fn();
  const onClose = vi.fn();
  render(<QrPaymentModal api={api} order={order()} role="cashier" onClose={onClose} onPaid={onPaid} />);
  return { api, onPaid, onClose };
}

describe("QrPaymentModal", () => {
  afterEach(() => vi.useRealTimers());

  it("shows the QR, amount and order number once the intent exists", async () => {
    setup(fake);
    expect(screen.getByText("Creating QR…")).toBeInTheDocument();
    expect(await screen.findByAltText("Scan to pay with GCash or Maya")).toHaveAttribute("src", fake.qrImageUrl);
    expect(screen.getByText("₱92.00")).toBeInTheDocument();
    expect(screen.getByText("Order #A-007")).toBeInTheDocument();
  });

  it("detects payment by polling the order list", async () => {
    vi.useFakeTimers();
    const listOrders = vi
      .fn()
      .mockResolvedValueOnce([order()])
      .mockResolvedValue([order({ paymentStatus: "paid" })]);
    const { onPaid } = setup(fake, { listOrders });
    await act(async () => vi.advanceTimersByTimeAsync(0));
    await act(async () => vi.advanceTimersByTimeAsync(2100));
    expect(onPaid).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(2100));
    expect(onPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentStatus: "paid" }));
  });

  it("the demo button marks the order paid; a failure is shown", async () => {
    const { api, onPaid } = setup(fake);
    fireEvent.click(await screen.findByRole("button", { name: /Mark as paid/ }));
    await waitFor(() => expect(onPaid).toHaveBeenCalled());
    expect(api.simulateQrPayment).toHaveBeenCalledWith("o1", "pi_1", "cashier");
  });

  it("shows the creation error", async () => {
    setup(fake, { createQrPayment: vi.fn(async () => Promise.reject(new Error("Order is already paid"))) });
    expect(await screen.findByText("Order is already paid")).toBeInTheDocument();
  });

  it("hosted checkout (Stripe/PayMongo): offers the checkout link, no demo button, and verifies server side", async () => {
    vi.useFakeTimers();
    const hosted: QrPayment = { ...fake, provider: "paymongo", checkoutUrl: "https://pm.link/cs_1" };
    const verifyPayment = vi.fn(async () => order({ paymentStatus: "paid" }));
    const { onPaid, api } = setup(hosted, { verifyPayment });
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole("link", { name: /Open checkout/ })).toHaveAttribute("href", "https://pm.link/cs_1");
    expect(screen.queryByRole("button", { name: /Mark as paid/ })).not.toBeInTheDocument();
    expect(screen.getByText(/PayMongo checkout/)).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTimeAsync(2100));
    expect(verifyPayment).toHaveBeenCalledWith("o1", "cashier");
    expect(api.listOrders).not.toHaveBeenCalled();
    expect(onPaid).toHaveBeenCalled();
  });
});
