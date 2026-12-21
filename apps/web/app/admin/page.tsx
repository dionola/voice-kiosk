"use client";

import { AdminApp } from "@kiosk/admin";

import { adminApi } from "@/lib/client/admin-api";

export default function AdminPage() {
  return <AdminApp api={adminApi} />;
}
