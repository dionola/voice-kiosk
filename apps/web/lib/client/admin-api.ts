/* eslint-disable complexity -- thin fetch adapter */
import type {
  Menu,
  MenuItem,
  MenuItemCreateInput,
  MenuItemUpdateResult,
  OptionGroup,
  OptionGroupPatch,
} from "@kiosk/contracts";
import type { AdminApi } from "@kiosk/admin";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`${BASE}${path}`, { ...init, headers, credentials: "include" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error?.message ?? "Request failed");
  return body as T;
}

export const adminApi: AdminApi = {
  getMenu: () => request<Menu>("/v1/menu"),
  setAvailability: (itemId, available) =>
    request<MenuItemUpdateResult>(`/v1/menu/items/${itemId}`, {
      method: "PATCH",
      headers: { "X-Actor-Role": "manager" },
      body: JSON.stringify({ available }),
    }),
  updateItem: (itemId, patch) =>
    request<MenuItemUpdateResult>(`/v1/menu/items/${itemId}`, {
      method: "PATCH",
      headers: { "X-Actor-Role": "manager" },
      body: JSON.stringify(patch),
    }),
  createItem: (input: MenuItemCreateInput) =>
    request<MenuItem>(`/v1/menu/items`, {
      method: "POST",
      headers: { "X-Actor-Role": "manager" },
      body: JSON.stringify(input),
    }),
  archiveItem: (itemId: string) =>
    request<MenuItemUpdateResult>(`/v1/menu/items/${itemId}`, {
      method: "DELETE",
      headers: { "X-Actor-Role": "manager" },
    }),
  updateOptionGroup: (groupId: string, patch: OptionGroupPatch) =>
    request<OptionGroup>(`/v1/menu/option-groups/${groupId}`, {
      method: "PATCH",
      headers: { "X-Actor-Role": "manager" },
      body: JSON.stringify(patch),
    }),
};
