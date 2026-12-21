import type {
  DiscountGrant,
  OrderEvent,
  OrderView,
  PaymentTender,
  QrPayment,
  Role,
} from "@kiosk/contracts";

export interface PosApi {
  listOrders(role: Role): Promise<OrderView[]>;
  transition(
    orderId: string,
    event: OrderEvent,
    expectedVersion: number,
    role: Role,
    reason?: string | null,
  ): Promise<OrderView>;
  applyDiscount(
    orderId: string,
    discount: DiscountGrant,
    expectedVersion: number,
    role: Role,
  ): Promise<OrderView>;
  recordPayment(
    orderId: string,
    tenders: PaymentTender[],
    expectedVersion: number,
    role: Role,
  ): Promise<OrderView>;
  createQrPayment(orderId: string, role: Role, origin?: string): Promise<QrPayment>;
  simulateQrPayment(orderId: string, intentId: string, role: Role): Promise<OrderView>;
  /** Asks the server to confirm a hosted checkout (Stripe/PayMongo) with the provider. */
  verifyPayment?(orderId: string, role: Role): Promise<OrderView>;
}
