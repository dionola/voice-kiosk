import type { OrderView } from "@kiosk/contracts";
import type { StatusApi } from "@kiosk/status";

export const statusApi: StatusApi = {
  async getOrder(orderId, token) {
    const response = await fetch(`/api/orders/${orderId}?token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error?.message ?? "Could not load the order");
    return body as OrderView;
  },
};
