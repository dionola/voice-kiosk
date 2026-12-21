"use client";

import { useEffect, useState } from "react";
import { OrderStatusApp } from "@kiosk/status";

import { statusApi } from "@/lib/client/status-api";

export default function StatusPage() {
  const [params, setParams] = useState<{ order: string; token: string } | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const order = query.get("order");
    const token = query.get("token");
    if (!order || !token) setMissing(true);
    else setParams({ order, token });
  }, []);
  if (missing) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6 text-center text-neutral-500">
        This order link is incomplete. Scan the QR code again or ask staff.
      </main>
    );
  }
  if (!params) return null;
  return <OrderStatusApp api={statusApi} orderId={params.order} token={params.token} />;
}
