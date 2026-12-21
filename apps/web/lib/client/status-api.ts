import type { OrderView } from "@kiosk/contracts";
import type { StatusApi } from "@kiosk/status";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export const statusApi: StatusApi = {
  async getOrder(orderId, token) {
    const response = await fetch(
      `${BASE}/v1/orders/${orderId}?token=${encodeURIComponent(token)}`,
      { cache: "no-store", credentials: "include" },
    );
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error?.message ?? "Could not load the order");
    return body as OrderView;
  },
};
