/* eslint-disable complexity -- thin fetch adapter */
import type { CloseShiftInput, OpenShiftInput, Shift, ShiftSummary } from "@kiosk/contracts";
import type { ShiftsApi } from "@kiosk/shifts";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error?.message ?? "Request failed");
  return body as T;
}

export const shiftsApi: ShiftsApi = {
  getCurrent: () => request<Shift | null>("/api/shifts"),
  getCurrentSummary: () =>
    request<ShiftSummary>("/api/shifts/current/summary", { headers: { "X-Actor-Role": "manager" } }),
  open: (input: OpenShiftInput) =>
    request<Shift>("/api/shifts", {
      method: "POST",
      headers: { "X-Actor-Role": "cashier" },
      body: JSON.stringify(input),
    }),
  close: (input: CloseShiftInput) =>
    request<Shift>("/api/shifts/close", {
      method: "POST",
      headers: { "X-Actor-Role": "manager" },
      body: JSON.stringify(input),
    }),
  getSummary: (shiftId: string) =>
    request<ShiftSummary>(`/api/shifts/${shiftId}/summary`, {
      headers: { "X-Actor-Role": "manager" },
    }),
};
