import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditEntry, Shift, ShiftSummary, StaffMember } from "@kiosk/contracts";

import { AuditApp } from "../../../packages/audit/src/AuditApp";
import { LoginApp } from "../../../packages/auth/src/LoginApp";
import type { PosApi } from "../../../packages/pos/src/api";
import { KdsApp } from "../../../packages/pos/src/KdsApp";
import { ShiftsApp } from "../../../packages/shifts/src/ShiftsApp";
import { StaffApp } from "../../../packages/staff/src/StaffApp";

import { line, order, pricing } from "./fixtures";

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000 - 1000).toISOString();

describe("KdsApp", () => {
  const burger = order({ orderId: "k1", orderNumberDisplay: "101", status: "preparing", createdAt: minutesAgo(16), version: 3 });
  const mixed = order({
    orderId: "k2",
    orderNumberDisplay: "102",
    status: "preparing",
    createdAt: minutesAgo(11),
    pricing: pricing([line({ lineId: "a" }), line({ lineId: "b", name: "Jolly Spaghetti", station: "pasta", notes: "no cheese" })]),
  });
  const kitchen = (over: Partial<PosApi> = {}) =>
    ({
      listOrders: vi.fn().mockResolvedValue([burger, mixed, order({ orderNumberDisplay: "103" })]),
      transition: vi.fn().mockResolvedValue({ ...burger, status: "ready" }),
      ...over,
    }) as unknown as PosApi;

  it("shows only orders being prepared, with how long they have waited", async () => {
    render(<KdsApp api={kitchen()} />);
    expect(await screen.findByText("#101")).toBeInTheDocument();
    expect(screen.queryByText("#103")).not.toBeInTheDocument();
    expect(screen.getByText("16 min")).toHaveClass("bg-red-600");
    expect(screen.getByText("11 min")).toHaveClass("bg-amber-400");
  });

  it("narrows to one station, hiding the other stations' lines", async () => {
    render(<KdsApp api={kitchen()} />);
    await screen.findByText("#101");
    fireEvent.click(screen.getByRole("button", { name: "pasta" }));
    expect(screen.queryByText("#101")).not.toBeInTheDocument();
    expect(screen.getByText("2× Jolly Spaghetti")).toBeInTheDocument();
    expect(screen.getByText("no cheese")).toBeInTheDocument();
    expect(screen.queryByText("2× Yumburger")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drinks" }));
    expect(screen.getByText("No preparing orders for this station.")).toBeInTheDocument();
  });

  it("takes an order off the screen once it is ready", async () => {
    const api = kitchen();
    render(<KdsApp api={api} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Bump to ready" }))[0]);
    await waitFor(() => expect(screen.queryByText("#101")).not.toBeInTheDocument());
    expect(api.transition).toHaveBeenCalledWith("k1", "mark_ready", 3, "kitchen");
  });

  it("keeps the order and says why when the bump is refused", async () => {
    render(<KdsApp api={kitchen({ transition: vi.fn().mockRejectedValue(new Error("Already cancelled")) })} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Bump to ready" }))[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("Already cancelled");
    expect(screen.getByText("#101")).toBeInTheDocument();
  });
});

describe("LoginApp", () => {
  const manager = { staffId: "1", email: "manager@jollibee.test", role: "manager" as const, branchId: "demo" };
  const auth = (over = {}) => ({
    me: vi.fn().mockResolvedValue(null),
    login: vi.fn().mockResolvedValue(manager),
    logout: vi.fn().mockResolvedValue(undefined),
    ...over,
  });

  it("signs a manager in and out", async () => {
    const api = auth();
    render(<LoginApp api={api} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign in" })));
    expect(screen.getByRole("link", { name: "Open manager" })).toHaveAttribute("href", "/admin");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    expect(api.logout).toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("does not offer the manager screen to a cashier", async () => {
    render(<LoginApp api={auth({ me: vi.fn().mockResolvedValue({ ...manager, role: "cashier" }) })} />);
    expect(await screen.findByRole("link", { name: "Open POS" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open manager" })).not.toBeInTheDocument();
  });

  it("fills in the demo account named in the link", () => {
    window.history.replaceState(null, "", "/login?demo=cashier");
    render(<LoginApp api={auth()} />);
    expect(screen.getByLabelText("Email")).toHaveValue("cashier@jollibee.test");
  });

  it("shows a refused sign-in", async () => {
    render(<LoginApp api={auth({ login: vi.fn().mockRejectedValue(new Error("Wrong email or password")) })} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password");
  });
});

describe("ShiftsApp", () => {
  const shift: Shift = {
    id: "s1", branchId: "demo", openedAt: "2026-12-21T01:00:00Z", openedBy: "manager", openingFloat: 100000,
    closedAt: null, closedBy: null, countedCash: null, expectedCash: null, variance: null, status: "open",
  };
  const summary: ShiftSummary = { shift, orderCount: 3, grossSales: 50000, cashSales: 30000, digitalSales: 20000 };

  it("opens with the float in centavos and shows the X reading", async () => {
    const api = {
      getCurrent: vi.fn().mockResolvedValue(null), getCurrentSummary: vi.fn().mockResolvedValue(summary),
      open: vi.fn().mockResolvedValue(shift), close: vi.fn(), getSummary: vi.fn(),
    };
    render(<ShiftsApp api={api} />);
    fireEvent.change(await screen.findByLabelText("Opening float (PHP)"), { target: { value: "1000.10" } });
    fireEvent.click(screen.getByRole("button", { name: "Open shift" }));
    expect(await screen.findByText("₱500.00")).toBeInTheDocument();
    expect(api.open).toHaveBeenCalledWith({ openingFloat: 100010, openedBy: "manager" });
  });

  it("closes with a cash count and shows a shortage", async () => {
    const closed = { ...shift, status: "closed", closedAt: "2026-12-21T10:00:00Z", expectedCash: 130000, countedCash: 129000, variance: -1000 } as Shift;
    const api = {
      getCurrent: vi.fn().mockResolvedValue(shift), getCurrentSummary: vi.fn().mockResolvedValue(summary),
      open: vi.fn(), close: vi.fn().mockResolvedValue(closed), getSummary: vi.fn().mockResolvedValue(summary),
    };
    render(<ShiftsApp api={api} />);
    fireEvent.change(await screen.findByLabelText("Counted cash (PHP)"), { target: { value: "1290" } });
    fireEvent.click(screen.getByRole("button", { name: /Close shift/ }));
    expect(await screen.findByText("Shift closed")).toBeInTheDocument();
    expect(api.close).toHaveBeenCalledWith({ countedCash: 129000, closedBy: "manager" });
    expect(screen.getByText("Variance").nextSibling).toHaveClass("text-red-700");
  });

  it("says why the shift could not load", async () => {
    const api = { getCurrent: vi.fn().mockRejectedValue(new Error("Sign in as a manager")) } as never;
    render(<ShiftsApp api={api} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in as a manager");
  });
});

describe("StaffApp", () => {
  const ana: StaffMember = { staffId: "1", email: "ana@jollibee.test", role: "cashier", branchId: "demo" };
  const staff = (over = {}) => ({
    list: vi.fn().mockResolvedValue([ana]),
    create: vi.fn().mockResolvedValue({ ...ana, staffId: "2", email: "ben@jollibee.test" }),
    update: vi.fn().mockResolvedValue({ ...ana, role: "kitchen" }),
    ...over,
  });

  it("creates an account once the email and password are usable", async () => {
    const api = staff();
    render(<StaffApp api={api} />);
    await screen.findByText("ana@jollibee.test");
    const create = screen.getByRole("button", { name: "Create account" });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ben@jollibee.test" } });
    fireEvent.change(screen.getByLabelText("Temporary password"), { target: { value: "short" } });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Temporary password"), { target: { value: "long enough" } });
    fireEvent.click(create);
    expect(await screen.findByText("ben@jollibee.test")).toBeInTheDocument();
    expect(api.create).toHaveBeenCalledWith({ email: "ben@jollibee.test", password: "long enough", role: "cashier" });
  });

  it("changes a role", async () => {
    const api = staff();
    render(<StaffApp api={api} />);
    const role = await screen.findByLabelText("Role for ana@jollibee.test");
    fireEvent.change(role, { target: { value: "kitchen" } });
    await waitFor(() => expect(role).toHaveValue("kitchen"));
    expect(api.update).toHaveBeenCalledWith("ana@jollibee.test", { role: "kitchen" });
  });

  it("refuses a short new password, then accepts a longer one", async () => {
    vi.spyOn(window, "prompt").mockReturnValueOnce("short").mockReturnValueOnce("long enough");
    const api = staff();
    render(<StaffApp api={api} />);
    const reset = await screen.findByRole("button", { name: "Reset password" });
    fireEvent.click(reset);
    expect(screen.getByRole("status")).toHaveTextContent("at least 8 characters");
    expect(api.update).not.toHaveBeenCalled();
    fireEvent.click(reset);
    expect(await screen.findByText("Password reset for ana@jollibee.test")).toBeInTheDocument();
  });
});

describe("AuditApp", () => {
  const entry: AuditEntry = {
    id: "1", orderId: "o1", orderNumberDisplay: "009", event: "cancel", actorId: "ana", actorRole: "manager",
    fromStatus: "placed", toStatus: "cancelled", reason: "customer left", occurredAt: "2026-12-21T04:00:00Z",
  };

  it("shows who changed an order and why, and reloads for another day", async () => {
    const list = vi.fn().mockResolvedValueOnce([entry]).mockResolvedValue([]);
    render(<AuditApp api={{ list }} />);
    expect(await screen.findByText("#009")).toBeInTheDocument();
    expect(screen.getByText("customer left")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Audit date"), { target: { value: "2026-12-01" } });
    expect(await screen.findByText("No audit entries on 2026-12-01.")).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith("2026-12-01");
  });

  it("reports a refused request", async () => {
    render(<AuditApp api={{ list: vi.fn().mockRejectedValue(new Error("Managers only")) }} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Managers only");
  });
});

describe("when the server gives no reason", () => {
  const broken = () => vi.fn().mockRejectedValue("?");
  const member = { staffId: "1", email: "ana@jollibee.test", role: "cashier" as const, branchId: "demo" };

  it.each([
    ["the audit log", <AuditApp key="a" api={{ list: broken() }} />, "Could not load the audit feed"],
    ["shifts", <ShiftsApp key="s" api={{ getCurrent: broken() } as never} />, "Could not load the shift"],
    ["staff", <StaffApp key="t" api={{ list: broken() } as never} />, "Could not load staff"],
    ["the kitchen", <KdsApp key="k" api={{ listOrders: broken() } as never} />, "Could not load the queue"],
  ])("%s still explains what failed", async (_name, screenUnderTest, message) => {
    render(screenUnderTest);
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("explains failed staff changes and leaves the role as it was", async () => {
    vi.spyOn(window, "prompt").mockReturnValue("long enough");
    render(<StaffApp api={{ list: vi.fn().mockResolvedValue([member]), create: broken(), update: broken() }} />);
    const role = await screen.findByLabelText("Role for ana@jollibee.test");
    fireEvent.change(role, { target: { value: "manager" } });
    expect(await screen.findByText("Could not change the role")).toBeInTheDocument();
    expect(role).toHaveValue("cashier");
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("Could not reset the password")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "kitchen" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "b@c.test" } });
    fireEvent.change(screen.getByLabelText("Temporary password"), { target: { value: "long enough" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Could not create the account")).toBeInTheDocument();
  });

  it("explains a shift that would not open or close", async () => {
    const shift = { id: "s1", openedAt: "2026-12-21T01:00:00Z", openedBy: "manager", openingFloat: 0 };
    const api = { getCurrent: vi.fn().mockResolvedValue(null), open: broken(), close: broken() } as never;
    const { unmount } = render(<ShiftsApp api={api} />);
    fireEvent.click(screen.getByRole("button", { name: "Open shift" }));
    expect(await screen.findByText("Could not open the shift")).toBeInTheDocument();
    unmount();
    const open = { getCurrent: vi.fn().mockResolvedValue(shift), getCurrentSummary: vi.fn().mockResolvedValue(null), close: broken() } as never;
    render(<ShiftsApp api={open} />);
    fireEvent.click(await screen.findByRole("button", { name: /Close shift/ }));
    expect(await screen.findByText("Could not close the shift")).toBeInTheDocument();
  });

  it("explains a bump that failed", async () => {
    const waiting = order({ status: "preparing" });
    render(<KdsApp api={{ listOrders: vi.fn().mockResolvedValue([waiting]), transition: broken() } as never} />);
    fireEvent.click(await screen.findByRole("button", { name: "Bump to ready" }));
    expect(await screen.findByText("Could not bump the order")).toBeInTheDocument();
  });
});
