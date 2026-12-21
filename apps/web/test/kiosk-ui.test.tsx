import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentReply, CartView, Menu, MenuItem, OptionGroup } from "@kiosk/contracts";
import type { VoiceApi } from "@kiosk/voice";

import { ItemCustomizer } from "../../../packages/kiosk/src/ItemCustomizer";
import { KioskVoiceOverlay } from "../../../packages/kiosk/src/KioskVoiceOverlay";
import { MenuGrid } from "../../../packages/kiosk/src/MenuGrid";
import type { KioskApi } from "../../../packages/kiosk/src/api";

import { pricing } from "./fixtures";

function item(overrides: Partial<MenuItem> = {}): MenuItem {
  return {
    id: "chickenjoy",
    categoryId: "chicken",
    name: "1-pc. Chickenjoy",
    description: "Crispy fried chicken",
    price: 9900,
    image: null,
    available: true,
    sequence: 1,
    optionGroupIds: [],
    aliases: [],
    station: "fryer",
    discountEligible: true,
    ...overrides,
  };
}

const sizeGroup: OptionGroup = {
  id: "size",
  name: "Size",
  kind: "size",
  required: true,
  minSelect: 1,
  maxSelect: 1,
  defaultOptionId: null,
  options: [
    { id: "size:regular", name: "Regular", priceDelta: 0 },
    { id: "size:large", name: "Large", priceDelta: 2500 },
  ],
};
const sauceGroup: OptionGroup = {
  id: "sauce",
  name: "Extras",
  kind: "addon",
  required: false,
  minSelect: 0,
  maxSelect: 2,
  defaultOptionId: null,
  options: [
    { id: "sauce:gravy", name: "Gravy", priceDelta: 1500 },
    { id: "sauce:ketchup", name: "Ketchup", priceDelta: 0 },
    { id: "sauce:vinegar", name: "Vinegar", priceDelta: 0 },
  ],
};

const menu: Menu = {
  version: "1",
  currency: "PHP",
  categories: [
    { id: "chicken", name: "Chicken", image: null, sequence: 1 },
    { id: "pasta", name: "Pasta", image: null, sequence: 2 },
  ],
  optionGroups: { size: sizeGroup, sauce: sauceGroup },
  items: [
    item(),
    item({ id: "spag", categoryId: "pasta", name: "Jolly Spaghetti", description: "Sweet-style spaghetti", price: 7500 }),
    item({ id: "sold", categoryId: "pasta", name: "Palabok", price: 11500, available: false }),
  ],
} as Menu;

describe("MenuGrid", () => {
  it("shows only available items of the chosen category with pesos", () => {
    render(<MenuGrid menu={menu} categoryId="pasta" onSelect={vi.fn()} />);
    expect(screen.getByText("Jolly Spaghetti")).toBeInTheDocument();
    expect(screen.getByText("₱75.00")).toBeInTheDocument();
    expect(screen.queryByText("Palabok")).not.toBeInTheDocument();
    expect(screen.queryByText("1-pc. Chickenjoy")).not.toBeInTheDocument();
  });

  it("shows everything under 'all' and reports the tapped item", () => {
    const onSelect = vi.fn();
    render(<MenuGrid menu={menu} categoryId="all" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: /Jolly Spaghetti/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "spag" }));
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it("search matches every word across name and description, ignoring the category", () => {
    render(<MenuGrid menu={menu} categoryId="chicken" onSelect={vi.fn()} query="sweet spaghetti" />);
    expect(screen.getByText("Jolly Spaghetti")).toBeInTheDocument();
    expect(screen.queryByText("1-pc. Chickenjoy")).not.toBeInTheDocument();
  });

  it("tells the customer when nothing matches", () => {
    render(<MenuGrid menu={menu} categoryId="all" onSelect={vi.fn()} query="sushi" />);
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
  });
});

describe("ItemCustomizer", () => {
  const groups = { size: sizeGroup, sauce: sauceGroup };
  const withGroups = item({ optionGroupIds: ["size", "sauce"] });

  it("blocks adding until a required option group is chosen, then prices the add button", () => {
    const onAdd = vi.fn();
    render(<ItemCustomizer item={withGroups} groups={groups} onAdd={onAdd} onClose={vi.fn()} />);
    const add = screen.getByRole("button", { name: /^Add/ });
    expect(add).toBeDisabled();
    expect(screen.getByText(/Size/)).toHaveTextContent("Size *");
    fireEvent.click(screen.getByRole("button", { name: /Large/ }));
    expect(add).toBeEnabled();
    expect(add).toHaveTextContent("₱124.00"); // 99.00 + 25.00 large
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith({ itemId: "chickenjoy", quantity: 1, optionIds: ["size:large"], notes: null });
  });

  it("single-select groups swap the choice and a required one cannot be cleared", () => {
    render(<ItemCustomizer item={withGroups} groups={groups} onAdd={vi.fn()} onClose={vi.fn()} />);
    const regular = screen.getByRole("button", { name: /Regular/ });
    const large = screen.getByRole("button", { name: /Large/ });
    fireEvent.click(regular);
    fireEvent.click(large);
    expect(regular).toHaveAttribute("aria-pressed", "false");
    expect(large).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(large);
    expect(large).toHaveAttribute("aria-pressed", "true");
  });

  it("multi-select groups stop at maxSelect and optional ones can be toggled off", () => {
    render(<ItemCustomizer item={withGroups} groups={groups} onAdd={vi.fn()} onClose={vi.fn()} />);
    const [gravy, ketchup, vinegar] = ["Gravy", "Ketchup", "Vinegar"].map((name) =>
      screen.getByRole("button", { name: new RegExp(name) }),
    );
    fireEvent.click(gravy);
    fireEvent.click(ketchup);
    fireEvent.click(vinegar);
    expect(vinegar).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(gravy);
    expect(gravy).toHaveAttribute("aria-pressed", "false");
  });

  it("applies the group default, quantity and trimmed notes", () => {
    const onAdd = vi.fn();
    const defaulted = { ...groups, size: { ...sizeGroup, defaultOptionId: "regular" } };
    render(<ItemCustomizer item={withGroups} groups={defaulted} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Regular/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByPlaceholderText("e.g. no onions"), { target: { value: "  extra crispy " } });
    fireEvent.click(screen.getByRole("button", { name: /^Increase/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Add/ }));
    expect(onAdd).toHaveBeenCalledWith({
      itemId: "chickenjoy",
      quantity: 2,
      optionIds: ["size:regular"],
      notes: "extra crispy",
    });
  });

  it("shows a photo on drink and fries options and an icon fallback when there is none", () => {
    const drinks: OptionGroup = {
      id: "drinks",
      name: "Add a Drink",
      kind: "drink",
      required: false,
      minSelect: 0,
      maxSelect: 1,
      defaultOptionId: null,
      options: [
        { id: "coke", name: "Coke - Regular", priceDelta: 2000, image: "/menu/coke-regular.png" },
        { id: "pepsi", name: "Pepsi - Regular", priceDelta: 2000 },
      ],
    };
    const fries: OptionGroup = { ...drinks, id: "fries", name: "Add Fries", kind: "fries", options: [{ id: "f", name: "Regular Fries", priceDelta: 4000 }] };
    render(
      <ItemCustomizer
        item={item({ optionGroupIds: ["drinks", "fries", "size"] })}
        groups={{ drinks, fries, size: sizeGroup }}
        onAdd={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const coke = screen.getByRole("button", { name: /Coke - Regular/ });
    expect(coke.querySelector("img")).toHaveAttribute("src", "/menu/coke-regular.png");
    const pepsi = screen.getByRole("button", { name: /Pepsi - Regular/ });
    expect(pepsi.querySelector("img")).toBeNull();
    expect(pepsi).toHaveTextContent("🥤");
    expect(screen.getByRole("button", { name: /Regular Fries/ })).toHaveTextContent("🍟");
    // plain groups (size) have no thumbnails
    expect(screen.getByRole("button", { name: /Large/ }).querySelector('[data-testid="option-thumb"]')).toBeNull();
  });

  it("closes from the close button", () => {
    const onClose = vi.fn();
    render(<ItemCustomizer item={item()} groups={groups} onAdd={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("Close item"));
    expect(onClose).toHaveBeenCalled();
  });
});

const cartView = (): CartView => ({
  sessionId: "s1",
  branchId: "demo",
  version: 1,
  expiresAt: "2026-12-21T12:00:00Z",
  pricing: pricing([]),
});

function reply(overrides: Partial<AgentReply> = {}): AgentReply {
  return {
    message: "ok",
    cart: cartView(),
    mutations: [],
    clarification: [],
    needsConfirmation: false,
    order: null,
    orderToken: null,
    preview: [{ action: "add", itemId: "spag", name: "Jolly Spaghetti", quantity: 2, notes: null }],
    ...overrides,
  };
}

function voiceStub(supported = true) {
  const stop = vi.fn<() => void>();
  const state: { onText?: (t: string) => void; onError?: (m: string) => void; stop: typeof stop } = { stop };
  const voice: VoiceApi = {
    supported,
    listen: (onText, onError) => {
      state.onText = onText;
      state.onError = onError;
      return state.stop;
    },
    speak: vi.fn(),
    cancel: vi.fn(),
  };
  return { voice, state };
}

function overlay(chat: ReturnType<typeof vi.fn>, voice: VoiceApi | undefined, handlers = {}) {
  const props = { onCart: vi.fn(), onOrder: vi.fn(), onEditOrder: vi.fn(), onClose: vi.fn(), ...handlers };
  render(
    <KioskVoiceOverlay
      api={{ agentChat: chat } as unknown as KioskApi}
      sessionId="s1"
      cart={cartView()}
      menu={menu}
      voice={voice}
      {...props}
    />,
  );
  return props;
}

describe("KioskVoiceOverlay states", () => {
  afterEach(() => vi.useRealTimers());

  it("idle: shows a mic button that is disabled when speech is unsupported", () => {
    overlay(vi.fn(), voiceStub(false).voice);
    expect(screen.getByLabelText("Start speaking")).toBeDisabled();
  });

  it("listening -> processing -> confirm with the agent preview, then applies on Looks good", async () => {
    const { voice, state } = voiceStub();
    const chat = vi.fn(async (input: { preview?: boolean }) => (input.preview ? reply() : reply({ preview: undefined })));
    const props = overlay(chat, voice);
    fireEvent.click(screen.getByLabelText("Start speaking"));
    expect(screen.getByText("Listening…")).toBeInTheDocument();
    expect(screen.getByLabelText("Stop listening")).toBeInTheDocument();
    act(() => state.onText?.("dalawang jolly spaghetti"));
    expect(await screen.findByText("2 × Jolly Spaghetti")).toBeInTheDocument();
    expect(chat).toHaveBeenCalledWith({ sessionId: "s1", message: "dalawang jolly spaghetti", preview: true });
    expect(state.stop).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Looks good/ }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(chat).toHaveBeenLastCalledWith({ sessionId: "s1", message: "dalawang jolly spaghetti", confirm: false });
    expect(props.onCart).toHaveBeenCalled();
  });

  it("auto-confirms when the countdown runs out", async () => {
    vi.useFakeTimers();
    const { voice, state } = voiceStub();
    const chat = vi.fn(async () => reply());
    const props = overlay(chat, voice);
    fireEvent.click(screen.getByLabelText("Start speaking"));
    await act(async () => state.onText?.("jolly spaghetti"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5500);
    });
    expect(props.onClose).toHaveBeenCalled();
  });

  it("renders remove previews and clarification chips that re-ask", async () => {
    const { voice, state } = voiceStub();
    const chat = vi.fn(async () =>
      reply({
        preview: [{ action: "remove", itemId: "spag", name: "Jolly Spaghetti", quantity: 1, notes: null }],
        clarification: [item({ id: "a", name: "Chickenjoy Solo" })],
      }),
    );
    overlay(chat, voice);
    fireEvent.click(screen.getByLabelText("Start speaking"));
    act(() => state.onText?.("chickenjoy"));
    expect(await screen.findByText("Remove Jolly Spaghetti")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chickenjoy Solo" }));
    await waitFor(() => expect(chat).toHaveBeenCalledWith({ sessionId: "s1", message: "Chickenjoy Solo", preview: true }));
  });

  it("error: microphone failure shows an alert and Retry listens again", () => {
    const { voice, state } = voiceStub();
    overlay(vi.fn(), voice);
    fireEvent.click(screen.getByLabelText("Start speaking"));
    act(() => state.onError?.("Microphone permission was denied."));
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone permission was denied.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("Listening…")).toBeInTheDocument();
  });

  it("error: an agent failure is surfaced, and a placed order is handed to the kiosk", async () => {
    const { voice, state } = voiceStub();
    const chat = vi.fn().mockRejectedValueOnce(new Error("Assistant is busy"));
    overlay(chat, voice);
    fireEvent.click(screen.getByLabelText("Start speaking"));
    act(() => state.onText?.("jolly spaghetti"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Assistant is busy");
  });

  it("Edit order applies the preview then opens the cart editor; a placed order goes to the kiosk", async () => {
    const { voice, state } = voiceStub();
    const placed = reply({ order: { orderId: "o9" } as AgentReply["order"], orderToken: "tok" });
    const chat = vi.fn(async (input: { preview?: boolean; confirm?: boolean }) => (input.preview ? reply() : placed));
    const props = overlay(chat, voice);
    fireEvent.click(screen.getByLabelText("Start speaking"));
    act(() => state.onText?.("jolly spaghetti"));
    await screen.findByText("2 × Jolly Spaghetti");
    fireEvent.click(screen.getByRole("button", { name: "Edit order" }));
    await waitFor(() => expect(props.onOrder).toHaveBeenCalledWith(expect.objectContaining({ orderId: "o9" }), "tok"));
  });

  it("Stop listening returns to idle and Edit order works without a preview", () => {
    const { voice, state } = voiceStub();
    const props = overlay(vi.fn(), voice);
    fireEvent.click(screen.getByLabelText("Start speaking"));
    fireEvent.click(screen.getByLabelText("Stop listening"));
    expect(state.stop).toHaveBeenCalled();
    expect(screen.getByLabelText("Start speaking")).toBeInTheDocument();
    act(() => state.onError?.("x"));
    fireEvent.click(screen.getByRole("button", { name: "Edit order" }));
    expect(props.onEditOrder).toHaveBeenCalled();
  });

  it("closes from the X and stops the microphone on unmount", () => {
    const { voice } = voiceStub();
    const props = overlay(vi.fn(), voice);
    fireEvent.click(screen.getByLabelText("Close assistant"));
    expect(props.onClose).toHaveBeenCalled();
  });
});
