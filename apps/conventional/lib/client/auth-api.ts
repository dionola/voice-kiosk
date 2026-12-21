/* eslint-disable complexity -- thin fetch adapter */
import type { LoginInput, StaffSession } from "@kiosk/contracts";
import type { AuthApi } from "@kiosk/auth";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error?.message ?? "Request failed");
  return body as T;
}

export const authApi: AuthApi = {
  login: (input: LoginInput) =>
    request<StaffSession>("/api/auth/login", { method: "POST", body: JSON.stringify(input) }),
  logout: async () => {
    await request<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
  },
  me: () => request<StaffSession | null>("/api/auth/me"),
};
