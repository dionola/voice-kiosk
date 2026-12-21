import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardOrder } from "@kiosk/contracts";

import { BoardApp } from "../../../packages/board/src/BoardApp";

function board(orderNumberDisplay: string, status: BoardOrder["status"]): BoardOrder {
  return { orderId: orderNumberDisplay, orderNumber: 1, orderNumberDisplay, status, updatedAt: "" };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("BoardApp polling", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("splits orders into Preparing and Ready columns", async () => {
    const api = { listBoard: vi.fn().mockResolvedValue([board("A-001", "preparing"), board("A-002", "ready")]) };
    render(<BoardApp api={api} />);
    await flush();
    const preparing = screen.getByRole("heading", { name: "Preparing" }).closest("section") as HTMLElement;
    const ready = screen.getByRole("heading", { name: "Ready to serve" }).closest("section") as HTMLElement;
    expect(preparing).toHaveTextContent("#A-001");
    expect(preparing).not.toHaveTextContent("#A-002");
    expect(ready).toHaveTextContent("#A-002");
  });

  it("shows the waiting message when there are no orders", async () => {
    render(<BoardApp api={{ listBoard: vi.fn().mockResolvedValue([]) }} />);
    await flush();
    expect(screen.getAllByText("Waiting for orders…")).toHaveLength(2);
  });

  it("polls every two seconds and picks up status changes", async () => {
    const listBoard = vi
      .fn()
      .mockResolvedValueOnce([board("A-001", "preparing")])
      .mockResolvedValue([board("A-001", "ready")]);
    render(<BoardApp api={{ listBoard }} />);
    await flush();
    expect(listBoard).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(listBoard).toHaveBeenCalledTimes(2);
    const ready = screen.getByRole("heading", { name: "Ready to serve" }).closest("section") as HTMLElement;
    expect(ready).toHaveTextContent("#A-001");
  });

  it("shows Reconnecting when a poll fails and recovers on the next one", async () => {
    const listBoard = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue([board("A-003", "ready")]);
    render(<BoardApp api={{ listBoard }} />);
    await flush();
    expect(screen.getByText("Reconnecting")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByText("#A-003")).toBeInTheDocument();
  });

  it("stops polling on unmount", async () => {
    const listBoard = vi.fn().mockResolvedValue([]);
    const { unmount } = render(<BoardApp api={{ listBoard }} />);
    await flush();
    unmount();
    await vi.advanceTimersByTimeAsync(10000);
    expect(listBoard).toHaveBeenCalledTimes(1);
  });

  it("refreshes on realtime events instead of polling when a realtime source is given", async () => {
    const listBoard = vi.fn().mockResolvedValue([]);
    let push: () => void = () => undefined;
    const unsubscribe = vi.fn();
    const realtime = {
      subscribe: vi.fn((handler: () => void) => {
        push = handler;
        return unsubscribe;
      }),
    };
    const { unmount } = render(<BoardApp api={{ listBoard }} realtime={realtime as never} />);
    await flush();
    await vi.advanceTimersByTimeAsync(6000);
    expect(listBoard).toHaveBeenCalledTimes(1);
    await act(async () => push());
    expect(listBoard).toHaveBeenCalledTimes(2);
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
