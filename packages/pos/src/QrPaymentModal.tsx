"use client";

import { useEffect, useState } from "react";
import type { OrderView, QrPayment, Role } from "@kiosk/contracts";
import { Button, formatMoney } from "@kiosk/ui";

import type { PosApi } from "./api";

export function QrPaymentModal({
  api,
  order,
  role,
  onClose,
  onPaid,
}: {
  api: PosApi;
  order: OrderView;
  role: Role;
  onClose: () => void;
  onPaid: (order: OrderView) => void;
}) {
  const [qr, setQr] = useState<QrPayment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .createQrPayment(order.orderId, role, window.location.origin)
      .then((next) => active && setQr(next))
      .catch((reason: Error) => active && setError(reason.message));
    return () => {
      active = false;
    };
  }, [api, order.orderId, role]);

  // The customer pays on their own phone; watch the order until it flips to paid.
  useEffect(() => {
    if (!qr) return undefined;
    const verify = qr.provider !== "fake" ? api.verifyPayment : undefined;
    const timer = setInterval(() => {
      const check = verify ? verify(order.orderId, role).then((view) => [view]) : api.listOrders(role);
      check
        .then((orders) => {
          const current = orders.find((candidate) => candidate.orderId === order.orderId);
          if (current && current.paymentStatus === "paid") onPaid(current);
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [api, qr, role, order.orderId, onPaid]);

  const simulate = async () => {
    if (!qr) return;
    setBusy(true);
    setError(null);
    try {
      onPaid(await api.simulateQrPayment(order.orderId, qr.intentId, role));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "QR payment failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-5 text-center shadow-2xl">
        <div className="flex items-start justify-between text-left">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-red">GCash / Maya QR</p>
            <h2 className="text-2xl font-black">Order #{order.orderNumberDisplay}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close QR" className="text-2xl text-neutral-400">
            ×
          </button>
        </div>
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
        {qr ? (
          <>
            <img src={qr.qrImageUrl} alt="Scan to pay with GCash or Maya" className="mx-auto w-64 rounded-2xl border p-2" />
            <p className="text-3xl font-black">{formatMoney(qr.amount)}</p>
            {qr.provider === "fake" ? (
              <>
                <p className="text-xs text-neutral-500">
                  Scan with a phone camera. The pay page opens and this screen updates when it is paid.
                  This is the built-in demo provider; no real money moves.
                </p>
                <Button size="lg" className="w-full" disabled={busy} onClick={() => void simulate()}>
                  {busy ? "Confirming…" : "Mark as paid (demo, no phone)"}
                </Button>
              </>
            ) : (
              <>
                <p className="text-xs text-neutral-500">
                  Scan to open the {qr.provider === "stripe" ? "Stripe" : "PayMongo"} checkout (GCash, Maya or card).
                  This screen updates once the provider confirms the payment.
                </p>
                {qr.checkoutUrl && (
                  <a
                    href={qr.checkoutUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-2xl bg-brand-red p-4 text-lg font-black text-white"
                  >
                    Open checkout on this device
                  </a>
                )}
              </>
            )}
          </>
        ) : (
          !error && <p className="py-10 text-neutral-500">Creating QR…</p>
        )}
      </div>
    </div>
  );
}
