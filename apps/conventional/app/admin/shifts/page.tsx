"use client";

import { ShiftsApp } from "@kiosk/shifts";

import { shiftsApi } from "@/lib/client/shifts-api";

export default function ShiftsPage() {
  return <ShiftsApp api={shiftsApi} />;
}
