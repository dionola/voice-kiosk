import type { DiscountGrant, OrderEvent, PaymentTender, Role } from "@kiosk/contracts";

export type QueuedMutation =
  | {
      id: string;
      kind: "transition";
      orderId: string;
      event: OrderEvent;
      expectedVersion: number;
      role: Role;
      reason: string | null;
    }
  | {
      id: string;
      kind: "payment";
      orderId: string;
      tenders: PaymentTender[];
      expectedVersion: number;
      role: Role;
    }
  | {
      id: string;
      kind: "discount";
      orderId: string;
      discount: DiscountGrant;
      expectedVersion: number;
      role: Role;
    };

const STORAGE_KEY = "kiosk-pos-offline-queue";

export function loadQueue(): QueuedMutation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as QueuedMutation[]) : [];
  } catch {
    return [];
  }
}

export function saveQueue(queue: QueuedMutation[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
}

export function newMutationId(): string {
  return `q_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}
