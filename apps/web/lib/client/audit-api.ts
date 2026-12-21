import type { AuditEntry } from "@kiosk/contracts";
import type { AuditApi } from "@kiosk/audit";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export const auditApi: AuditApi = {
  async list(day) {
    const query = day ? `?date=${encodeURIComponent(day)}` : "";
    const response = await fetch(`${BASE}/v1/audit${query}`, {
      cache: "no-store",
      credentials: "include",
      headers: { "X-Actor-Role": "manager" },
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.detail ?? "Could not load the audit feed");
    return body as AuditEntry[];
  },
};
