import type { LoginInput, StaffSession } from "@kiosk/contracts";
import type { AuthApi } from "@kiosk/auth";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    credentials: "include",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.detail ?? "Request failed");
  return body as T;
}

export const authApi: AuthApi = {
  login: (input: LoginInput) =>
    request<StaffSession>("/v1/auth/login", { method: "POST", body: JSON.stringify(input) }),
  logout: async () => {
    await request<{ ok: boolean }>("/v1/auth/logout", { method: "POST" });
  },
  me: () => request<StaffSession | null>("/v1/auth/me"),
};
