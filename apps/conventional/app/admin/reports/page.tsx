"use client";

import { ReportApp } from "@kiosk/reports";

import { reportsApi } from "@/lib/client/reports-api";

export default function ReportsPage() {
  return <ReportApp api={reportsApi} />;
}
