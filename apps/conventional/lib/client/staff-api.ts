/* eslint-disable complexity -- thin fetch adapter */
import type { StaffCreateInput, StaffMember, StaffUpdateInput } from "@kiosk/contracts";
import type { StaffApi } from "@kiosk/staff";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  headers.set("X-Actor-Role", "manager");
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error?.message ?? "Request failed");
  return body as T;
}

export const staffApi: StaffApi = {
  list: () => request<StaffMember[]>("/api/staff"),
  create: (input: StaffCreateInput) =>
    request<StaffMember>("/api/staff", { method: "POST", body: JSON.stringify(input) }),
  update: (email: string, input: StaffUpdateInput) =>
    request<StaffMember>(`/api/staff/${encodeURIComponent(email)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
};
