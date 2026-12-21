/* eslint-disable complexity -- thin fetch adapter */
import type { StaffCreateInput, StaffMember, StaffUpdateInput } from "@kiosk/contracts";
import type { StaffApi } from "@kiosk/staff";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  headers.set("X-Actor-Role", "manager");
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

export const staffApi: StaffApi = {
  list: () => request<StaffMember[]>("/v1/staff"),
  create: (input: StaffCreateInput) =>
    request<StaffMember>("/v1/staff", { method: "POST", body: JSON.stringify(input) }),
  update: (email: string, input: StaffUpdateInput) =>
    request<StaffMember>(`/v1/staff/${encodeURIComponent(email)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
};
