import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderView } from "@kiosk/contracts";

import type { PosApi } from "../../../packages/pos/src/api";
import { ApiError } from "../../../packages/pos/src/errors";
import { PosApp } from "../../../packages/pos/src/PosApp";
import { loadQueue, saveQueue, type QueuedMutation } from "../../../packages/pos/src/queue";

import { order } from "./fixtures";

const paid = order({ orderId: "o1", orderNumberDisplay: "001", paymentStatus: "paid" });
const unpaid = order({ orderId: "o2", orderNumberDisplay: "002" });
const offline = () => Promise.reject(new ApiError("Network down"));

function api(orders: OrderView[], over: Partial<PosApi> = {}): PosApi {
  return {
    listOrders: vi.fn().mockResolvedValue(orders),
    transition: vi.fn(async (id, event) => ({ ...paid, orderId: id, status: event === "start_preparing" ? "preparing" : "cancelled" })),
    applyDiscount: vi.fn().mockResolvedValue(unpaid),
    recordPayment: vi.fn().mockResolvedValue({ ...unpaid, paymentStatus: "paid" }),
    createQrPayment: vi.fn(),
    simulateQrPayment: vi.fn(),
    ...over,
  } as PosApi;
}

const queued = (id: string): QueuedMutation => ({
  id,
  kind: "transition",
  orderId: id,
  event: "start_preparing",
  expectedVersion: 1,
  role: "cashier",
  reason: null,
});

const setOnline = (value: boolean) => vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(value);

// Newer Node versions ship a localStorage that shadows jsdom's and does nothing without a file.
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PosApp queue", () => {
  it("counts orders by status and filters to one", async () => {
    render(<PosApp api={api([paid, { ...unpaid, status: "ready" }])} />);
    expect(await screen.findByText("#001")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ready 1" }));
    expect(screen.queryByText("#001")).not.toBeInTheDocument();
    expect(screen.getByText("#002")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preparing 0" }));
    expect(screen.getByText(/No orders in this view/)).toBeInTheDocument();
  });

  it("asks again as the chosen role", async () => {
    const pos = api([paid]);
    render(<PosApp api={pos} />);
    await screen.findByText("#001");
    fireEvent.change(screen.getByLabelText("Acting as"), { target: { value: "manager" } });
    await waitFor(() => expect(pos.listOrders).toHaveBeenLastCalledWith("manager"));
  });

  it("sends the version it read, so a stale screen cannot overwrite", async () => {
    const pos = api([{ ...paid, version: 4 }]);
    render(<PosApp api={pos} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start preparing" }));
    await waitFor(() => expect(pos.transition).toHaveBeenCalledWith("o1", "start_preparing", 4, "cashier", null));
    expect(await screen.findByText("preparing")).toBeInTheDocument();
  });

  it("shows a server refusal and does not queue it", async () => {
    const pos = api([paid], { transition: vi.fn().mockRejectedValue(new ApiError("Order changed elsewhere", 409)) });
    render(<PosApp api={pos} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start preparing" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Order changed elsewhere");
    expect(loadQueue()).toHaveLength(0);
  });

  it("hides cancel from a cashier on an unpaid order, and asks a manager for a reason", async () => {
    const prompt = vi.spyOn(window, "prompt").mockReturnValueOnce("").mockReturnValueOnce("customer left");
    const pos = api([unpaid]);
    render(<PosApp api={pos} />);
    await screen.findByText("#002");
    expect(screen.queryByRole("button", { name: /cancel/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Acting as"), { target: { value: "manager" } });
    const cancel = await screen.findByRole("button", { name: /cancel/i });
    fireEvent.click(cancel);
    expect(prompt).toHaveBeenCalled();
    expect(pos.transition).not.toHaveBeenCalled();
    fireEvent.click(cancel);
    await waitFor(() => expect(pos.transition).toHaveBeenCalledWith("o2", "cancel", 1, "manager", "customer left"));
  });

  it("takes a cash payment and shows the receipt", async () => {
    const pos = api([unpaid]);
    render(<PosApp api={pos} />);
    fireEvent.click(await screen.findByRole("button", { name: "Take payment" }));
    fireEvent.click(screen.getByRole("button", { name: /confirm payment/i }));
    await waitFor(() =>
      expect(pos.recordPayment).toHaveBeenCalledWith("o2", [expect.objectContaining({ method: "cash", amount: 9200 })], 1, "cashier"),
    );
    expect(await screen.findByText("OR-20261221-002")).toBeInTheDocument();
  });

  it("applies a senior discount with the ID that was typed", async () => {
    const pos = api([unpaid]);
    render(<PosApp api={pos} />);
    fireEvent.click(await screen.findByRole("button", { name: /discount|senior/i }));
    const apply = screen.getByRole("button", { name: "Apply discount" });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText("ID number"), { target: { value: " 123 " } });
    fireEvent.change(screen.getByLabelText("Name on ID"), { target: { value: "Lola Remy" } });
    fireEvent.change(screen.getByLabelText("Covers"), { target: { value: "3" } });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Diners"), { target: { value: "4" } });
    fireEvent.click(apply);
    await waitFor(() =>
      expect(pos.applyDiscount).toHaveBeenCalledWith(
        "o2",
        { type: "senior", idNumber: "123", name: "Lola Remy", covers: 3, diners: 4 },
        1,
        "cashier",
      ),
    );
  });
});

describe("PosApp refusals", () => {
  it.each([
    ["a payment", "recordPayment", "Payment failed"],
    ["a discount", "applyDiscount", "Could not apply discount"],
  ] as const)("keeps the window open when %s is refused", async (_what, method, fallback) => {
    const pos = api([unpaid], { [method]: vi.fn().mockRejectedValueOnce(new Error("Refused")).mockRejectedValue("?") });
    render(<PosApp api={pos} />);
    const paying = method === "recordPayment";
    fireEvent.click(await screen.findByRole("button", { name: paying ? "Take payment" : /discount|senior/i }));
    if (!paying) {
      fireEvent.change(screen.getByLabelText("ID number"), { target: { value: "1" } });
      fireEvent.change(screen.getByLabelText("Name on ID"), { target: { value: "Remy" } });
      fireEvent.change(screen.getByLabelText("Type"), { target: { value: "pwd" } });
    }
    const submit = screen.getByRole("button", { name: paying ? /confirm payment/i : "Apply discount" });
    fireEvent.click(submit);
    expect(await screen.findByText("Refused")).toBeInTheDocument();
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    expect(await screen.findByText(fallback)).toBeInTheDocument();
    expect(loadQueue()).toHaveLength(0);
  });

  it("queues a discount given offline", async () => {
    setOnline(false);
    render(<PosApp api={api([unpaid], { applyDiscount: vi.fn(offline) })} />);
    fireEvent.click(await screen.findByRole("button", { name: /discount|senior/i }));
    fireEvent.change(screen.getByLabelText("ID number"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Name on ID"), { target: { value: "Remy" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply discount" }));
    await waitFor(() => expect(loadQueue()).toMatchObject([{ kind: "discount", discount: { idNumber: "1" } }]));
  });

  it("replays payments and discounts with the role that made them", async () => {
    const base = { orderId: "o2", expectedVersion: 2, role: "manager" as const };
    const discount = { type: "senior" as const, idNumber: "1", name: "Remy", covers: 1, diners: 1 };
    saveQueue([
      { ...base, id: "p", kind: "payment", tenders: [] },
      { ...base, id: "d", kind: "discount", discount },
    ]);
    const pos = api([]);
    render(<PosApp api={pos} />);
    await waitFor(() => expect(loadQueue()).toHaveLength(0));
    expect(pos.recordPayment).toHaveBeenCalledWith("o2", [], 2, "manager");
    expect(pos.applyDiscount).toHaveBeenCalledWith("o2", discount, 2, "manager");
  });

  it("follows live updates instead of polling when they are available", async () => {
    let changed: () => void = () => undefined;
    const stop = vi.fn();
    const pos = api([paid]);
    const realtime = { subscribe: (notify: () => void) => ((changed = notify), stop) };
    const { unmount } = render(<PosApp api={pos} realtime={realtime} />);
    await screen.findByText("#001");
    act(() => changed());
    await waitFor(() => expect(pos.listOrders).toHaveBeenCalledTimes(2));
    unmount();
    expect(stop).toHaveBeenCalled();
  });
});

describe("PosApp without a connection", () => {
  it("saves the action, shows its effect, and sends it when back online", async () => {
    setOnline(false);
    const transition = vi.fn().mockImplementationOnce(offline).mockResolvedValue({ ...paid, status: "preparing" });
    render(<PosApp api={api([paid], { transition })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start preparing" }));
    expect(await screen.findByText(/Saved offline/)).toBeInTheDocument();
    expect(screen.getByText("preparing")).toBeInTheDocument();
    expect(loadQueue()).toMatchObject([{ kind: "transition", orderId: "o1", event: "start_preparing", expectedVersion: 1 }]);

    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(loadQueue()).toHaveLength(0));
    expect(transition).toHaveBeenCalledTimes(2);
  });

  it("queues a payment taken offline", async () => {
    setOnline(false);
    render(<PosApp api={api([unpaid], { recordPayment: vi.fn(offline) })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Take payment" }));
    fireEvent.click(screen.getByRole("button", { name: /confirm payment/i }));
    await waitFor(() => expect(loadQueue()).toMatchObject([{ kind: "payment", orderId: "o2" }]));
    expect(screen.getByText("Paid")).toBeInTheDocument();
  });

  it("lists actions the server refused and carries on with the rest", async () => {
    saveQueue([queued("a"), queued("b")]);
    const transition = vi.fn().mockRejectedValueOnce(new ApiError("Version conflict", 409)).mockResolvedValue(paid);
    render(<PosApp api={api([], { transition })} />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("transition · a: Version conflict")).toBeInTheDocument();
    expect(transition).toHaveBeenCalledTimes(2);
    expect(loadQueue()).toHaveLength(0);
  });

  it("keeps everything if the connection drops again", async () => {
    saveQueue([queued("a"), queued("b")]);
    const transition = vi.fn(offline);
    render(<PosApp api={api([], { transition })} />);
    expect(await screen.findByRole("button", { name: "Retry now" })).toBeInTheDocument();
    expect(loadQueue()).toHaveLength(2);
    transition.mockResolvedValue(paid as never);
    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    await waitFor(() => expect(loadQueue()).toHaveLength(0));
  });

  it("finishes syncing when the role changes part way, and keeps actions queued meanwhile", async () => {
    saveQueue([queued("a"), queued("b")]);
    let release: () => void = () => undefined;
    const transition = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(paid); }))
      .mockResolvedValue(paid);
    render(<PosApp api={api([], { transition })} />);
    await waitFor(() => expect(transition).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Acting as"), { target: { value: "manager" } });
    saveQueue([...loadQueue(), queued("late")]);
    await act(async () => release());
    await waitFor(() => expect(transition).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(loadQueue().map((item) => item.id)).toEqual(["late"]));
    fireEvent.click(await screen.findByRole("button", { name: "Retry now" }));
    await waitFor(() => expect(loadQueue()).toHaveLength(0));
  });
});
