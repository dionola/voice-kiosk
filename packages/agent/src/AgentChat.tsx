"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { VoiceApi } from "@kiosk/voice";
import type { AgentReply } from "@kiosk/contracts";
import { Button, formatMoney } from "@kiosk/ui";

import type { AgentApi } from "./api";

interface Message {
  role: "user" | "agent";
  text: string;
}

const GREETING = "Kumusta! Tell me what you'd like to order — English, Tagalog, or Taglish.";
// The pre-built page has no microphone, so voice controls appear once the browser takes over.
const noChanges = () => () => undefined;
const useInBrowser = () =>
  useSyncExternalStore(
    noChanges,
    () => true,
    () => false,
  );

const QUICK_PROMPTS = ["1 chickenjoy", "2 yumburger", "jolly spaghetti", "ano nasa cart"];

export function AgentChat({ api, voice: browserVoice }: { api: AgentApi; voice?: VoiceApi }) {
  const inBrowser = useInBrowser();
  const voice = inBrowser ? browserVoice : undefined;
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([{ role: "agent", text: GREETING }]);
  const [latest, setLatest] = useState<AgentReply | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const stopListeningRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    api
      .createSession()
      .then((session) => setSessionId(session.sessionId))
      .catch((reason: Error) => setError(reason.message));
  }, [api]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = async (text: string, confirm = false) => {
    if (!sessionId || busy || text.trim().length === 0) return;
    setBusy(true);
    setError(null);
    setInput("");
    setMessages((current) => [...current, { role: "user", text }]);
    try {
      const reply = await api.chat({ sessionId, message: text, confirm });
      setLatest(reply);
      setMessages((current) => [...current, { role: "agent", text: reply.message }]);
      if (speakReplies && voice) voice.speak(reply.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The assistant could not reply");
    } finally {
      setBusy(false);
    }
  };

  const toggleListening = () => {
    if (!voice) return;
    if (listening) {
      stopListeningRef.current?.();
      stopListeningRef.current = null;
      setListening(false);
      return;
    }
    setError(null);
    setListening(true);
    stopListeningRef.current = voice.listen(
      (text) => {
        setListening(false);
        stopListeningRef.current = null;
        void send(text);
      },
      (message) => {
        setListening(false);
        stopListeningRef.current = null;
        setError(message);
      },
    );
  };

  const lines = latest?.cart.pricing.lines ?? [];
  const total = latest?.cart.pricing.total ?? 0;
  const order = latest?.order ?? null;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-3 p-3 lg:p-5">
      <header className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-neutral-200">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-red">Jollibee</p>
        <h1 className="text-3xl font-black tracking-tight">Order with the assistant</h1>
        <p className="text-sm text-neutral-500">
          Taglish OK. It only adds items from the live menu and never chooses prices.
        </p>
      </header>

      <div className="grid flex-1 gap-3 lg:grid-cols-[1.5fr_1fr]">
        <section className="flex min-h-[28rem] flex-col overflow-hidden rounded-3xl bg-white ring-1 ring-neutral-200">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((message, index) => (
              <div
                key={index}
                className={
                  message.role === "user"
                    ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-brand-red px-4 py-2 text-white"
                    : "mr-auto max-w-[85%] rounded-2xl rounded-bl-sm bg-neutral-100 px-4 py-2 text-neutral-900"
                }
              >
                {message.text}
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {latest?.clarification && latest.clarification.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-neutral-100 p-3">
              {latest.clarification.map((item) => (
                <Button key={item.id} variant="secondary" onClick={() => void send(item.name)}>
                  {item.name}
                </Button>
              ))}
            </div>
          )}

          {latest?.needsConfirmation && !order && (
            <div className="border-t border-neutral-100 p-3">
              <Button size="lg" className="w-full" disabled={busy} onClick={() => void send("checkout", true)}>
                Confirm and place order
              </Button>
            </div>
          )}

          {order && (
            <div className="border-t border-neutral-100 bg-green-50 p-3 text-sm text-green-900">
              Order #{order.orderNumberDisplay} placed.{" "}
              <a
                className="font-bold underline"
                href={`/status?order=${order.orderId}&token=${latest?.orderToken ?? ""}`}
              >
                Track it
              </a>
            </div>
          )}

          {error && (
            <p role="alert" className="border-t border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2 border-t border-neutral-100 p-3">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-200"
                onClick={() => void send(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>

          <form
            className="flex gap-2 border-t border-neutral-100 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void send(input);
            }}
          >
            {voice && (
              <Button
                type="button"
                variant={listening ? "danger" : "secondary"}
                aria-pressed={listening}
                disabled={!voice.supported || busy}
                onClick={toggleListening}
                title={voice.supported ? "Speak your order" : "Speech recognition unavailable"}
              >
                {listening ? "Listening…" : "Speak"}
              </Button>
            )}
            <input
              aria-label="Message the assistant"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="e.g. dalawang chickenjoy at isang spag"
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-neutral-300 px-3"
            />
            <Button type="submit" disabled={busy || !sessionId}>
              {busy ? "Sending…" : "Send"}
            </Button>
          </form>
          {voice && (
            <label className="flex items-center gap-2 px-3 pb-3 text-xs font-semibold text-neutral-500">
              <input
                type="checkbox"
                checked={speakReplies}
                onChange={(event) => setSpeakReplies(event.target.checked)}
                className="h-4 w-4"
              />
              Speak replies aloud
            </label>
          )}
        </section>

        <aside className="flex flex-col gap-3 rounded-3xl bg-white p-4 ring-1 ring-neutral-200">
          <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-500">Your cart</h2>
          {lines.length === 0 && <p className="text-sm text-neutral-500">Nothing yet.</p>}
          <ul className="space-y-2">
            {lines.map((line) => (
              <li key={line.lineId} className="flex justify-between gap-2 text-sm">
                <span>
                  {line.quantity} × {line.name}
                  {line.optionNames.length > 0 && (
                    <span className="block text-xs text-neutral-500">{line.optionNames.join(", ")}</span>
                  )}
                </span>
                <span className="tabular-nums">{formatMoney(line.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex justify-between border-t border-neutral-100 pt-3 text-lg font-black">
            <span>Total</span>
            <span className="tabular-nums">{formatMoney(total)}</span>
          </div>
        </aside>
      </div>
    </main>
  );
}
