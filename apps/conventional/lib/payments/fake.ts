import QRCode from "qrcode";
import type { QrPayment } from "@kiosk/contracts";

export async function createFakeQr(
  orderId: string,
  amount: number,
): Promise<QrPayment> {
  const intentId = `pi_${crypto.randomUUID().replaceAll("-", "")}`;
  const payload = `https://demo.paymongo.local/qr/${intentId}?order=${orderId}&amount=${amount}`;
  const qrImageUrl = await QRCode.toDataURL(payload, { margin: 1, width: 320 });
  return {
    intentId,
    provider: "fake",
    amount,
    qrImageUrl,
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  };
}
