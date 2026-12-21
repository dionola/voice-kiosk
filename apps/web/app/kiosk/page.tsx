"use client";

import { KioskApp } from "@kiosk/kiosk";

import { api } from "@/lib/client/api";

export default function KioskPage() {
  return <KioskApp api={api} />;
}
