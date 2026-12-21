import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DailyReport, Menu, MenuItem } from "@kiosk/contracts";

import { AdminApp } from "../../../packages/admin/src/AdminApp";
import type { AdminApi } from "../../../packages/admin/src/api";
import { ReportApp } from "../../../packages/reports/src/ReportApp";
import { toCsv } from "../../../packages/reports/src/csv";

const report: DailyReport = {
  businessDate: "2026-12-21",
  orderCount: 12,
  cancelledCount: 2,
  grossSales: 250000,
  discounts: 12000,
  vat: 25500,
  total: 238000,
  refunds: 9900,
  payments: [
    { method: "gcash", amount: 128000 },
    { method: "cash", amount: 110000 },
  ],
  items: [
    { itemId: "yumburger", name: "Yumburger", quantity: 10, total: 46000 },
    { itemId: "palabok", name: "Palabok", quantity: 3, total: 34500 },
  ],
};

describe("ReportApp", () => {
  it("renders the day's totals, payment split and items sold from the server report", async () => {
    const getDaily = vi.fn(async () => report);
    render(<ReportApp api={{ getDaily }} />);
    expect(await screen.findByText("Daily sales report")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("₱2,500.00")).toBeInTheDocument());
    const stat = (label: string) => screen.getByText(label).parentElement as HTMLElement;
    expect(within(stat("Orders")).getByText("12")).toBeInTheDocument();
    expect(within(stat("Net total")).getByText("₱2,380.00")).toBeInTheDocument();
    expect(within(stat("Refunds")).getByText("₱99.00")).toBeInTheDocument();
    expect(screen.getByText("gcash").nextSibling).toHaveTextContent("₱1,280.00");
    expect(screen.getByText("Yumburger").parentElement).toHaveTextContent("10");
    expect(screen.getByText(/2 cancelled orders excluded/)).toBeInTheDocument();
  });

  it("reloads for the picked date and shows load errors", async () => {
    const getDaily = vi.fn().mockResolvedValueOnce(report).mockRejectedValueOnce(new Error("Manager sign-in required"));
    render(<ReportApp api={{ getDaily }} />);
    await screen.findByText("Daily sales report");
    fireEvent.change(screen.getByLabelText("Business date"), { target: { value: "2026-12-20" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Manager sign-in required");
    expect(getDaily).toHaveBeenLastCalledWith("2026-12-20");
  });

  it("shows empty states for a day without sales", async () => {
    const empty = { ...report, orderCount: 0, cancelledCount: 0, payments: [], items: [] };
    render(<ReportApp api={{ getDaily: async () => empty }} />);
    expect(await screen.findByText("No payments recorded.")).toBeInTheDocument();
    expect(screen.getByText(/Nothing sold on 2026-12-21/)).toBeInTheDocument();
  });

  it("exports the shown report as a CSV download", async () => {
    const createObjectURL = vi.fn(() => "blob:csv");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    render(<ReportApp api={{ getDaily: async () => report }} />);
    await screen.findByText("₱2,500.00");
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:csv");
    click.mockRestore();
  });

  it("builds a CSV containing the totals and items", () => {
    const csv = toCsv(report);
    expect(csv).toContain("Yumburger");
    expect(csv).toContain("2026-12-21");
  });
});

function menuItem(id: string, name: string, available = true): MenuItem {
  return {
    id,
    categoryId: "c",
    name,
    description: null,
    price: 5000,
    image: null,
    available,
    sequence: 1,
    optionGroupIds: [],
    aliases: [],
    station: "grill",
    discountEligible: true,
  };
}

describe("AdminApp", () => {
  const menu = {
    version: "1",
    currency: "PHP",
    categories: [{ id: "c", name: "Mains", sequence: 1 }],
    optionGroups: {},
    items: [menuItem("a", "Yumburger"), menuItem("b", "Palabok", false)],
  } as unknown as Menu;

  const api = (): AdminApi =>
    ({
      getMenu: vi.fn(async () => menu),
      setAvailability: vi.fn(async (id: string, available: boolean) => ({ ...menuItem(id, id), available })),
    }) as unknown as AdminApi;

  it("lists items with the sold-out count and filters by search", async () => {
    render(<AdminApp api={api()} />);
    expect(await screen.findByText("Menu availability")).toBeInTheDocument();
    expect(screen.getByText(/2 items · 1 sold out/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search menu"), { target: { value: "pala" } });
    expect(screen.queryByText("Yumburger")).not.toBeInTheDocument();
    expect(screen.getByText("Palabok")).toBeInTheDocument();
  });

  it("toggles availability through the API and updates the count", async () => {
    const mock = api();
    render(<AdminApp api={mock} />);
    await screen.findByText("Menu availability");
    const row = screen.getByText("Palabok").closest("tr") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Sold out" }));
    await waitFor(() => expect(mock.setAvailability).toHaveBeenCalledWith("b", true));
    await waitFor(() => expect(screen.getByText(/0 sold out/)).toBeInTheDocument());
  });

  it("archives an item after confirmation and removes the row", async () => {
    const mock = { ...api(), archiveItem: vi.fn(async () => menuItem("a", "Yumburger")) } as unknown as AdminApi;
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<AdminApp api={mock} />);
    await screen.findByText("Menu availability");
    const row = () => screen.getByText("Yumburger").closest("tr") as HTMLElement;
    fireEvent.click(within(row()).getByRole("button", { name: "Archive" }));
    expect(mock.archiveItem).not.toHaveBeenCalled();
    fireEvent.click(within(row()).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(mock.archiveItem).toHaveBeenCalledWith("a"));
    await waitFor(() => expect(screen.queryByText("Yumburger")).not.toBeInTheDocument());
    confirm.mockRestore();
  });

  it("opens the item editor and the modifier-group editor, and shows save errors", async () => {
    const mock = {
      ...api(),
      updateItem: vi.fn(async () => Promise.reject(new Error("Price must be positive"))),
    } as unknown as AdminApi;
    render(<AdminApp api={mock} />);
    await screen.findByText("Menu availability");
    fireEvent.click(within(screen.getByText("Yumburger").closest("tr") as HTMLElement).getByRole("button", { name: "Edit" }));
    expect(screen.getByText("Edit Yumburger")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    expect(await screen.findByText("Price must be positive")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Close edit"));
    expect(screen.queryByText("Edit Yumburger")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(screen.getByText("New item")).toBeInTheDocument();
  });

  it("creates a new item and appends it to the list", async () => {
    const created = { ...menuItem("n", "Peach Mango Pie"), price: 6500 };
    const mock = { ...api(), createItem: vi.fn(async () => created) } as unknown as AdminApi;
    render(<AdminApp api={mock} />);
    await screen.findByText("Menu availability");
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(screen.getByRole("button", { name: "Create item" })).toBeDisabled();
    fireEvent.change(screen.getByDisplayValue("0.00"), { target: { value: "65.00" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Peach Mango Pie" } });
    fireEvent.click(screen.getByRole("button", { name: "Create item" }));
    await waitFor(() =>
      expect(mock.createItem).toHaveBeenCalledWith(expect.objectContaining({ name: "Peach Mango Pie", price: 6500 })),
    );
    expect(await screen.findByText("Peach Mango Pie")).toBeInTheDocument();
  });

  it("edits a modifier group and reports availability errors", async () => {
    const group = { id: "size", name: "Size", kind: "size", required: true, minSelect: 1, maxSelect: 1, defaultOptionId: null, options: [{ id: "size:r", name: "Regular", priceDelta: 0 }] };
    const withGroup = { ...menu, optionGroups: { size: group } } as unknown as Menu;
    const mock = {
      ...api(),
      getMenu: vi.fn(async () => withGroup),
      updateOptionGroup: vi.fn(async () => ({ ...group, name: "Cup size" })),
      setAvailability: vi.fn(async () => Promise.reject(new Error("Conflict"))),
    } as unknown as AdminApi;
    render(<AdminApp api={mock} />);
    await screen.findByText("Menu availability");
    fireEvent.click(screen.getByRole("button", { name: "Available" }));
    expect(await screen.findByText("Conflict")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit modifiers" }));
    fireEvent.click(screen.getByRole("button", { name: "Save modifier group" }));
    await waitFor(() => expect(mock.updateOptionGroup).toHaveBeenCalledWith("size", expect.anything()));
    expect(await screen.findByText("Cup size")).toBeInTheDocument();
  });

  it("shows the API error when the menu cannot load", async () => {
    render(<AdminApp api={{ getMenu: async () => Promise.reject(new Error("Manager sign-in required")) } as unknown as AdminApi} />);
    expect(await screen.findByText("Manager sign-in required")).toBeInTheDocument();
  });
});
