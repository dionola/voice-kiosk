export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

export function removeVat(gross: number): { net: number; vat: number } {
  const net = roundHalfUp((gross * 25) / 28);
  return { net, vat: gross - net };
}

export function seniorDiscount(net: number): number {
  return roundHalfUp(net / 5);
}

export function splitProportion(amount: number, covers: number, diners: number): number {
  if (covers < 1 || diners < 1 || covers > diners) {
    throw new Error("invalid covers/diners");
  }
  return roundHalfUp((amount * covers) / diners);
}

export function formatMoney(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(centavos / 100);
}
