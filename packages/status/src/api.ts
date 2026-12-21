import type { OrderView } from "@kiosk/contracts";

export interface StatusApi {
  getOrder(orderId: string, token: string): Promise<OrderView>;
}
