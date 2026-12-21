import type { PaymentTender, PaymentView } from "@kiosk/contracts";

import { ValidationError } from "./errors";
import { newId } from "./ids";

function validateTender(tender: PaymentTender): number {
  const tendered = tender.tendered ?? tender.amount;
  if (tender.method !== "cash" && tendered !== tender.amount) {
    throw new ValidationError("E-wallet tenders cannot overpay");
  }
  if (tendered < tender.amount) {
    throw new ValidationError("Tendered amount is below the applied amount");
  }
  return tendered;
}

function paymentFor(tender: PaymentTender): PaymentView {
  const tendered = validateTender(tender);
  return {
    id: newId("pay"),
    method: tender.method,
    amount: tender.amount,
    tendered,
    change: tendered - tender.amount,
    reference: tender.reference ?? null,
    createdAt: new Date().toISOString(),
  };
}

export function buildPayments(tenders: PaymentTender[], total: number): PaymentView[] {
  if (tenders.length === 0) throw new ValidationError("At least one tender is required");
  const applied = tenders.reduce((sum, tender) => sum + tender.amount, 0);
  if (applied !== total) {
    throw new ValidationError("Tender total must equal the order total");
  }
  return tenders.map(paymentFor);
}
