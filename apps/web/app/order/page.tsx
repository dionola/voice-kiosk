"use client";

import { useEffect, useState } from "react";
import { KioskApp } from "@kiosk/kiosk";

import { api } from "@/lib/client/api";

export default function PhoneOrderPage() {
  const [tableId, setTableId] = useState<string | undefined>(undefined);
  useEffect(() => {
    const table = new URLSearchParams(window.location.search).get("table");
    if (table) setTableId(table);
  }, []);
  return <KioskApp api={api} tableId={tableId} collectSms />;
}
