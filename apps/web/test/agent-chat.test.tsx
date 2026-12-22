import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AgentReply } from "@kiosk/contracts";
import type { VoiceApi } from "@kiosk/voice";

import { AgentChat } from "../../../packages/agent/src/AgentChat";

import { line, order, pricing } from "./fixtures";

const cart = (lines = [line()]) => ({
  sessionId: "s1",
  branchId: "demo",
  version: 1,
  expiresAt: "",
  pricing: pricing(lines),
});

function reply(over: Partial<AgentReply> = {}): AgentReply {
  return {
    message: "Added 2 Yumburger.",
    cart: cart(),
    mutations: [],
    clarification: [],
    needsConfirmation: false,
    order: null,
    orderToken: null,
    ...over,
  };
}

function setup(chat = vi.fn().mockResolvedValue(reply()), voice?: VoiceApi) {
  const api = { createSession: vi.fn().mockResolvedValue({ sessionId: "s1" }), chat };
  render(<AgentChat api={api} voice={voice} />);
  return { api, chat };
}

const ready = () => waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());

async function say(text: string) {
  await ready();
  fireEvent.change(screen.getByLabelText("Message the assistant"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

function fakeVoice() {
  let hear: (text: string) => void = () => undefined;
  let fail: (message: string) => void = () => undefined;
  const stop = vi.fn();
  const voice = {
    supported: true,
    listen: vi.fn((onText: (text: string) => void, onError: (message: string) => void) => {
      hear = onText;
      fail = onError;
      return stop;
    }),
    speak: vi.fn(),
  } as unknown as VoiceApi;
  return { voice, stop, hear: (text: string) => hear(text), fail: (message: string) => fail(message) };
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

describe("AgentChat", () => {
  it("cannot send before the session exists", () => {
    const api = { createSession: () => new Promise<{ sessionId: string }>(() => undefined), chat: vi.fn() };
    render(<AgentChat api={api} />);
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("sends the message, shows the reply and the priced cart", async () => {
    const { chat } = setup();
    await say("2 yumburger");
    expect(await screen.findByText("Added 2 Yumburger.")).toBeInTheDocument();
    expect(chat).toHaveBeenCalledWith({ sessionId: "s1", message: "2 yumburger", confirm: false });
    expect(screen.getByText("2 × Yumburger")).toBeInTheDocument();
    expect(screen.getAllByText("₱92.00")).toHaveLength(2);
    expect(screen.getByLabelText("Message the assistant")).toHaveValue("");
  });

  it("ignores blank messages", async () => {
    const { chat } = setup();
    await say("   ");
    expect(chat).not.toHaveBeenCalled();
  });

  it("offers choices when the order is unclear, and sends the one picked", async () => {
    const choices = [{ id: "a", name: "1-pc. Chickenjoy" }, { id: "b", name: "2-pc. Chickenjoy" }];
    const { chat } = setup(
      vi.fn().mockResolvedValue(reply({ message: "Which one?", clarification: choices as AgentReply["clarification"] })),
    );
    await say("chickenjoy");
    fireEvent.click(await screen.findByRole("button", { name: "2-pc. Chickenjoy" }));
    await waitFor(() =>
      expect(chat).toHaveBeenLastCalledWith({ sessionId: "s1", message: "2-pc. Chickenjoy", confirm: false }),
    );
  });

  it("places the order only after the confirm button, then links to tracking", async () => {
    const chat = vi
      .fn()
      .mockResolvedValueOnce(reply({ message: "Ready to order?", needsConfirmation: true }))
      .mockResolvedValueOnce(reply({ message: "Placed!", order: order(), orderToken: "tok" }));
    setup(chat);
    await say("checkout");
    expect(chat).toHaveBeenCalledWith(expect.objectContaining({ confirm: false }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm and place order" }));
    expect(await screen.findByRole("link", { name: "Track it" })).toHaveAttribute("href", "/status?order=o1&token=tok");
    expect(chat).toHaveBeenLastCalledWith({ sessionId: "s1", message: "checkout", confirm: true });
    expect(screen.queryByRole("button", { name: "Confirm and place order" })).not.toBeInTheDocument();
  });

  it("shows why a message failed and lets the customer try again", async () => {
    setup(vi.fn().mockRejectedValueOnce(new Error("Too many requests")).mockResolvedValueOnce(reply()));
    await say("palabok");
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests");
    await say("palabok");
    expect(await screen.findByText("Added 2 Yumburger.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports a session that could not start", async () => {
    const api = { createSession: vi.fn().mockRejectedValue(new Error("Offline")), chat: vi.fn() };
    render(<AgentChat api={api} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Offline");
  });
});

describe("AgentChat voice", () => {
  it("sends what it heard and reads the reply aloud when asked to", async () => {
    const mic = fakeVoice();
    const { chat } = setup(undefined, mic.voice);
    await ready();
    fireEvent.click(screen.getByLabelText("Speak replies aloud"));
    fireEvent.click(screen.getByRole("button", { name: "Speak" }));
    expect(screen.getByRole("button", { name: "Listening…" })).toHaveAttribute("aria-pressed", "true");
    act(() => mic.hear("dalawang yumburger"));
    await waitFor(() => expect(mic.voice.speak).toHaveBeenCalledWith("Added 2 Yumburger."));
    expect(chat).toHaveBeenCalledWith(expect.objectContaining({ message: "dalawang yumburger" }));
  });

  it("stops listening on a second press and reports microphone errors", async () => {
    const mic = fakeVoice();
    setup(undefined, mic.voice);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Speak" }));
    fireEvent.click(screen.getByRole("button", { name: "Listening…" }));
    expect(mic.stop).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Speak" }));
    act(() => mic.fail("Microphone blocked"));
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone blocked");
    expect(screen.getByRole("button", { name: "Speak" })).toBeInTheDocument();
  });

  it("takes over the pre-built page, which has no microphone, without a mismatch", async () => {
    const api = { createSession: vi.fn().mockResolvedValue({ sessionId: "s1" }), chat: vi.fn() };
    const host = document.createElement("div");
    host.innerHTML = renderToString(<AgentChat api={api} />);
    document.body.append(host);
    const mismatch = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, <AgentChat api={api} voice={fakeVoice().voice} />, { onRecoverableError: mismatch });
    });
    expect(mismatch).not.toHaveBeenCalled();
    expect(host).toHaveTextContent("Speak replies aloud");
    act(() => root?.unmount());
    host.remove();
  });
});
