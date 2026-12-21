import type { DiscountGrant, Menu, PriceBreakdown, PricedLine } from "@kiosk/contracts";

import { ValidationError } from "./errors";
import { removeVat, roundHalfUp, seniorDiscount, splitProportion } from "./money";
import { resolveOptions } from "./options";

export interface ChoiceLine {
  lineId: string;
  itemId: string;
  quantity: number;
  optionIds: string[];
  notes: string | null;
}

function priceLine(line: ChoiceLine, menu: Menu): PricedLine {
  const item = menu.items.find((candidate) => candidate.id === line.itemId);
  if (!item) throw new ValidationError("Menu item does not exist", { itemId: line.itemId });
  if (!item.available) throw new ValidationError("Menu item is unavailable", { itemId: item.id });
  const chosen = resolveOptions(item, menu.optionGroups, line.optionIds);
  const unitPrice = item.price + chosen.reduce((sum, option) => sum + option.priceDelta, 0);
  return {
    lineId: line.lineId,
    itemId: item.id,
    name: item.name,
    image: item.image,
    quantity: line.quantity,
    optionIds: chosen.map((option) => option.id),
    optionNames: chosen.map((option) => option.name),
    notes: line.notes,
    unitPrice,
    lineTotal: unitPrice * line.quantity,
    discountEligible: item.discountEligible,
    station: item.station,
  };
}

function standard(lines: PricedLine[], subtotal: number): PriceBreakdown {
  const { net, vat } = removeVat(subtotal);
  return {
    currency: "PHP",
    subtotal,
    vatableSale: net,
    vatExemptSale: 0,
    zeroRatedSale: 0,
    vatAmount: vat,
    discount: 0,
    total: subtotal,
    lines,
  };
}

function discounted(
  lines: PricedLine[],
  subtotal: number,
  discount: DiscountGrant,
): PriceBreakdown {
  const eligible = lines
    .filter((line) => line.discountEligible)
    .reduce((sum, line) => sum + line.lineTotal, 0);
  if (eligible === 0) throw new ValidationError("No discount-eligible items in the cart");
  const eligibleGross = splitProportion(eligible, discount.covers, discount.diners);
  const otherGross = subtotal - eligibleGross;
  const eligibleNet = removeVat(eligibleGross).net;
  const other = removeVat(otherGross);
  const discountAmount = seniorDiscount(eligibleNet);
  return {
    currency: "PHP",
    subtotal,
    vatableSale: other.net,
    vatExemptSale: eligibleNet,
    zeroRatedSale: 0,
    vatAmount: other.vat,
    discount: discountAmount,
    total: eligibleNet - discountAmount + otherGross,
    lines,
  };
}

export function priceLines(
  lines: ChoiceLine[],
  menu: Menu,
  discount?: DiscountGrant | null,
): PriceBreakdown {
  if (lines.length === 0) throw new ValidationError("Cart is empty");
  const priced = lines.map((line) => priceLine(line, menu));
  const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0);
  return discount ? discounted(priced, subtotal, discount) : standard(priced, subtotal);
}

export function pricePricedLines(
  lines: PricedLine[],
  discount?: DiscountGrant | null,
): PriceBreakdown {
  if (lines.length === 0) throw new ValidationError("Order has no lines");
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  return discount ? discounted(lines, subtotal, discount) : standard(lines, subtotal);
}

export function discountGrant(input: {
  type: "senior" | "pwd";
  idNumber: string;
  name: string;
  covers?: number;
  diners?: number;
}): DiscountGrant {
  const covers = input.covers ?? 1;
  const diners = input.diners ?? 1;
  if (covers > diners) throw new ValidationError("covers cannot exceed diners");
  return { ...input, covers, diners };
}

export { roundHalfUp };
