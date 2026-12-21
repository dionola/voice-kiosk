"use client";

import { KdsApp } from "@kiosk/pos";

import { posApi } from "@/lib/client/pos-api";
import { realtime } from "@/lib/client/realtime";

export default function KitchenPage() {
  return <KdsApp api={posApi} realtime={realtime} />;
}
