import type { CloseShiftInput, OpenShiftInput, Shift, ShiftSummary } from "@kiosk/contracts";
import type { ShiftsApi } from "@kiosk/shifts";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`${BASE}${path}`, { ...init, headers, cache: "no-store", credentials: "include" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.detail ?? "Request failed");
  return body as T;
}

export const shiftsApi: ShiftsApi = {
  getCurrent: () => request<Shift | null>("/v1/shifts/current"),
  getCurrentSummary: () =>
    request<ShiftSummary>("/v1/shifts/current/summary", { headers: { "X-Actor-Role": "manager" } }),
  open: (input: OpenShiftInput) =>
    request<Shift>("/v1/shifts/open", {
      method: "POST",
      headers: { "X-Actor-Role": "cashier" },
      body: JSON.stringify(input),
    }),
  close: (input: CloseShiftInput) =>
    request<Shift>("/v1/shifts/close", {
      method: "POST",
      headers: { "X-Actor-Role": "manager" },
      body: JSON.stringify(input),
    }),
  getSummary: (shiftId: string) =>
    request<ShiftSummary>(`/v1/shifts/${shiftId}/summary`, {
      headers: { "X-Actor-Role": "manager" },
    }),
};
