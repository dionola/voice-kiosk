"use client";

import { LoginApp } from "@kiosk/auth";

import { authApi } from "@/lib/client/auth-api";

export default function LoginPage() {
  return <LoginApp api={authApi} />;
}
