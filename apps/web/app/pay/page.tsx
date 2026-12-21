/* eslint-disable complexity -- single-screen demo page */
"use client";

import { useEffect, useState } from "react";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

type Phase = "ready" | "paying" | "paid" | "error";

export default function PayPage() {
  const [info, setInfo] = useState<{ order: string; intent: string; amount: number; number: string } | null>(null);
  const [phase, setPhase] = useState<Phase>("ready");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const order = query.get("order");
    const intent = query.get("intent");
    if (order && intent) {
      setInfo({ order, intent, amount: Number(query.get("amount") ?? 0), number: query.get("n") ?? "" });
    } else {
      setPhase("error");
      setMessage("This payment link is incomplete. Scan the QR code again.");
    }
  }, []);

  const pay = async () => {
    if (!info) return;
    setPhase("paying");
    try {
      const response = await fetch(`${BASE}/v1/orders/${info.order}/payments/qr/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intentId: info.intent }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message ?? "Payment failed");
      setPhase("paid");
    } catch (error) {
      setPhase("error");
      setMessage(error instanceof Error ? error.message : "Payment failed");
    }
  };

  const pesos = `₱${(info ? info.amount / 100 : 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 p-6 text-center">
      <p className="text-sm font-bold text-brand-red">Jollibee (demo) · QR payment</p>
      {phase === "paid" ? (
        <>
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-green-500 text-5xl text-white">✓</div>
          <h1 className="text-3xl font-black">Paid {pesos}</h1>
          <p className="text-neutral-600">Order #{info?.number} goes to the kitchen now. You can close this page.</p>
        </>
      ) : (
        <>
          <h1 className="text-5xl font-black">{pesos}</h1>
          {info?.number && <p className="text-xl text-neutral-600">Order #{info.number}</p>}
          {phase === "error" && <p role="alert" className="rounded-xl bg-red-50 p-3 font-semibold text-red-800">{message}</p>}
          {info && (
            <button
              type="button"
              onClick={() => void pay()}
              disabled={phase === "paying"}
              className="min-h-16 w-full rounded-2xl bg-brand-red text-xl font-black text-white disabled:opacity-60"
            >
              {phase === "paying" ? "Paying…" : `Pay ${pesos}`}
            </button>
          )}
          <p className="text-xs text-neutral-500">Demo payment. No real money moves.</p>
        </>
      )}
    </main>
  );
}
