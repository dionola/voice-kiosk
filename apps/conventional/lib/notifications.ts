import type { NotificationView } from "@kiosk/contracts";

import { newId } from "./domain/ids";

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 4 ? `••••${digits.slice(-4)}` : "••••";
}

export function fakeSms(phone: string, message: string): NotificationView {
  return {
    id: newId("sms"),
    channel: "sms",
    toMasked: maskPhone(phone),
    status: "sent",
    provider: "fake",
    message,
    sentAt: new Date().toISOString(),
  };
}
