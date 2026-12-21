"use client";

import { PosApp } from "@kiosk/pos";

import { posApi } from "@/lib/client/pos-api";
import { realtime } from "@/lib/client/realtime";

export default function PosPage() {
  return <PosApp api={posApi} realtime={realtime} />;
}
