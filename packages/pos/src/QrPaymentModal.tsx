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
      .createQrPayment(order.orderId, role)
      .then((next) => active && setQr(next))
      .catch((reason: Error) => active && setError(reason.message));
    return () => {
      active = false;
    };
  }, [api, order.orderId, role]);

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
            <p className="text-xs text-neutral-500">
              Demo QR. In production this is PayMongo QR Ph; payment.paid arrives by webhook.
            </p>
            <Button size="lg" className="w-full" disabled={busy} onClick={() => void simulate()}>
              {busy ? "Confirming…" : "Simulate payment (demo)"}
            </Button>
          </>
        ) : (
          !error && <p className="py-10 text-neutral-500">Creating QR…</p>
        )}
      </div>
    </div>
  );
}
