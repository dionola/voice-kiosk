/* eslint-disable complexity -- thin fetch adapter */
import type { AuditEntry } from "@kiosk/contracts";
import type { AuditApi } from "@kiosk/audit";

export const auditApi: AuditApi = {
  async list(day) {
    const query = day ? `?date=${encodeURIComponent(day)}` : "";
    const response = await fetch(`/api/audit${query}`, {
      cache: "no-store",
      headers: { "X-Actor-Role": "manager" },
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error?.message ?? "Could not load the audit feed");
    return body as AuditEntry[];
  },
};
