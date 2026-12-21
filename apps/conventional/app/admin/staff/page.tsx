"use client";

import { StaffApp } from "@kiosk/staff";

import { staffApi } from "@/lib/client/staff-api";

export default function StaffPage() {
  return <StaffApp api={staffApi} />;
}
