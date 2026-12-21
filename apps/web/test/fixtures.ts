import type { OrderView, PriceBreakdown, PricedLine } from "@kiosk/contracts";

export function line(overrides: Partial<PricedLine> = {}): PricedLine {
  return {
    lineId: "l1",
    itemId: "yumburger",
    name: "Yumburger",
    image: null,
    quantity: 2,
    optionIds: [],
    optionNames: [],
    notes: null,
    unitPrice: 4600,
    lineTotal: 9200,
    discountEligible: true,
    station: "grill",
    ...overrides,
  };
}

export function pricing(lines: PricedLine[]): PriceBreakdown {
  const subtotal = lines.reduce((sum, item) => sum + item.lineTotal, 0);
  return {
    currency: "PHP",
    subtotal,
    vatableSale: subtotal,
    vatExemptSale: 0,
    zeroRatedSale: 0,
    vatAmount: 0,
    discount: 0,
    total: subtotal,
    lines,
  };
}

export function order(overrides: Partial<OrderView> = {}): OrderView {
  return {
    orderId: "o1",
    orderNumber: 7,
    orderNumberDisplay: "A-007",
    branchId: "demo",
    status: "placed",
    paymentStatus: "unpaid",
    orderType: "dine-in",
    source: "kiosk",
    tableId: null,
    businessDate: "2026-12-21",
    pricing: pricing([line()]),
    discount: null,
    payments: [],
    notifications: [],
    customerPhoneMasked: null,
    smsConsent: false,
    payLaterAllowed: false,
    cancelReason: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
    ...overrides,
  } as OrderView;
}
