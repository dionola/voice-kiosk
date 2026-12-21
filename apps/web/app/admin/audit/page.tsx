"use client";

import { AuditApp } from "@kiosk/audit";

import { auditApi } from "@/lib/client/audit-api";

export default function AuditPage() {
  return <AuditApp api={auditApi} />;
}
