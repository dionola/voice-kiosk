import type { AuditEntry } from "@kiosk/contracts";

export interface AuditApi {
  list(day?: string): Promise<AuditEntry[]>;
}
