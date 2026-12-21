"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentReply, CartView, Menu, OrderView } from "@kiosk/contracts";
import { Button, LoadingImage } from "@kiosk/ui";
import type { VoiceApi } from "@kiosk/voice";

import type { KioskApi } from "./api";

type Phase = "idle" | "listening" | "thinking" | "confirm" | "error";
const COUNTDOWN_SECONDS = 5;

export function KioskVoiceOverlay({
  api,
  sessionId,
  cart,
  menu,
  voice,
  onCart,
  onOrder,
  onEditOrder,
  onClose,
}: {
  api: KioskApi;
  sessionId: string;
  cart: CartView;
  menu: Menu;
  voice?: VoiceApi;
  onCart: (cart: CartView) => void;
  onOrder: (order: OrderView, token: string | null) => void;
  onEditOrder: () => void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState<AgentReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const stopRef = useRef<(() => void) | null>(null);

  const preview = useCallback(
    async (message: string) => {
      if (!message.trim()) return;
      stopRef.current?.();
      stopRef.current = null;
      setTranscript(message);
      setPhase("thinking");
      setError(null);
      try {
        const result = await api.agentChat({ sessionId, message, preview: true });
        setReply(result);
        setCountdown(COUNTDOWN_SECONDS);
        setPhase("confirm");
      } catch (reason) {
        setPhase("error");
        setError(reason instanceof Error ? reason.message : "The assistant could not reply");
      }
    },
    [api, sessionId],
  );

  const apply = useCallback(
    async (message: string, confirm = false, then: "close" | "edit" = "close") => {
      if (!message.trim()) return;
      setPhase("thinking");
      setError(null);
      try {
        const result = await api.agentChat({ sessionId, message, confirm });
        onCart(result.cart);
        if (result.order) {
          onOrder(result.order, result.orderToken);
          return;
        }
        if (then === "edit") onEditOrder();
        else onClose();
      } catch (reason) {
        setPhase("error");
        setError(reason instanceof Error ? reason.message : "The assistant could not reply");
      }
    },
    [api, sessionId, onCart, onOrder, onClose, onEditOrder],
  );

  const startListening = useCallback(() => {
    if (!voice?.supported) {
      setPhase("idle");
      return;
    }
    stopRef.current?.();
    setError(null);
    setTranscript("");
    setReply(null);
    setPhase("listening");
    stopRef.current = voice.listen(
      (final) => void preview(final),
      (message) => {
        setPhase("error");
        setError(message);
      },
    );
  }, [voice, preview]);

  useEffect(() => {
    return () => {
      stopRef.current?.();
      voice?.cancel();
    };
  }, [voice]);

  const canConfirm = phase === "confirm" && (reply?.preview?.length ?? 0) > 0;

  useEffect(() => {
    if (!canConfirm) return;
    let remaining = COUNTDOWN_SECONDS;
    const timer = setInterval(() => {
      remaining -= 0.1;
      setCountdown(Math.max(0, remaining));
      if (remaining <= 0) {
        clearInterval(timer);
        void apply(transcript);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [canConfirm, transcript, apply]);

  const stopListening = () => {
    stopRef.current?.();
    stopRef.current = null;
    setPhase("idle");
  };

  const imageFor = (itemId: string): string | null =>
    menu.items.find((item) => item.id === itemId)?.image ?? null;

  const items = reply?.preview ?? [];
  const ring = 2 * Math.PI * 14;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/95 px-6 text-white">
      <button
        type="button"
        onClick={onClose}
        aria-label="Close assistant"
        className="absolute right-6 top-6 flex h-16 w-16 items-center justify-center rounded-full bg-white/10 text-4xl leading-none text-white transition hover:bg-white/20"
      >
        ×
      </button>

      <div className="flex w-full max-w-4xl flex-col items-center gap-10">
        {phase !== "confirm" && (
          <button
            type="button"
            onClick={phase === "listening" ? stopListening : startListening}
            aria-label={phase === "listening" ? "Stop listening" : "Start speaking"}
            disabled={!voice?.supported || phase === "thinking"}
            className="relative flex h-64 w-64 items-center justify-center rounded-full bg-brand-yellow text-red-700 shadow-2xl transition hover:scale-105 disabled:opacity-60"
          >
            {phase === "listening" && (
              <span className="absolute inset-0 animate-ping rounded-full bg-brand-yellow/40" />
            )}
            <svg viewBox="0 0 24 24" className="relative h-32 w-32" fill="currentColor" aria-hidden="true">
              <path d="M12 15a3.5 3.5 0 0 0 3.5-3.5V5a3.5 3.5 0 1 0-7 0v6.5A3.5 3.5 0 0 0 12 15Z" />
              <path d="M18 11a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.91V20H8a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2h-3v-3.09A6 6 0 0 0 18 11Z" />
            </svg>
          </button>
        )}

        {phase === "listening" && <p className="text-3xl font-black text-white/80">Listening…</p>}
        {phase === "thinking" && <p className="text-3xl font-black text-white/80">Adding to your order…</p>}

        {phase === "confirm" && (
          <>
            <ul className="grid w-full gap-8 sm:grid-cols-2">
              {items.map((item, index) => (
                <li key={`${item.itemId}-${index}`} className="flex flex-col items-center text-center">
                  <div className="h-40 w-40 shrink-0 overflow-hidden rounded-3xl bg-white/10">
                    <LoadingImage
                      src={imageFor(item.itemId)}
                      alt={item.name}
                      className="h-full w-full object-cover"
                      fallback={<span className="flex h-full items-center justify-center text-6xl">🍗</span>}
                    />
                  </div>
                  <div>
                    <p className="text-4xl font-black leading-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
                      {item.action === "remove"
                        ? `Remove ${item.name}`
                        : `${item.quantity} × ${item.name}`}
                    </p>
                    {item.action !== "remove" && (item.options?.length || item.notes) ? (
                      <p className="mt-1 text-2xl font-bold text-brand-yellow">
                        {[...(item.options ?? []), ...(item.notes ? [item.notes] : [])].join(" · ")}
                      </p>
                    ) : null}
                    <p className="mt-1 text-lg font-semibold text-white/50">
                      {item.action === "remove"
                        ? "Remove from cart"
                        : item.action === "change"
                          ? "Update in cart"
                          : "Add to cart"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            {reply?.clarification && reply.clarification.length > 0 && (
              <div className="flex flex-wrap justify-center gap-2">
                {reply.clarification.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void preview(item.name)}
                    className="rounded-full bg-white/15 px-6 py-3 text-lg font-bold text-white hover:bg-white/25"
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {phase === "error" && (
          <p role="alert" className="max-w-sm rounded-2xl bg-red-500/20 px-4 py-3 text-center text-sm font-semibold text-red-100">
            {error ?? "Voice failed. Try again."}
          </p>
        )}

        {(phase === "confirm" || phase === "error") && (
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Button
              size="lg"
              disabled={!canConfirm}
              onClick={() => void apply(transcript)}
              className="min-h-16 gap-3 px-8 text-lg"
            >
              {canConfirm && (
                <span className="relative flex h-10 w-10 items-center justify-center">
                  <svg viewBox="0 0 32 32" className="absolute h-10 w-10 -rotate-90">
                    <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                    <circle
                      cx="16"
                      cy="16"
                      r="14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeDasharray={ring}
                      strokeDashoffset={ring * (1 - countdown / COUNTDOWN_SECONDS)}
                    />
                  </svg>
                  <span className="text-xs font-black tabular-nums">{Math.ceil(countdown)}</span>
                </span>
              )}
              Looks good
            </Button>
            <Button
              size="lg"
              variant="secondary"
              className="min-h-16 px-8 text-lg"
              onClick={() => {
                if (canConfirm) void apply(transcript, false, "edit");
                else onEditOrder();
              }}
            >
              Edit order
            </Button>
            <Button size="lg" variant="secondary" className="min-h-16 px-8 text-lg" onClick={startListening}>
              Retry
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
