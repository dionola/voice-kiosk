/* eslint-disable complexity, max-params, max-lines-per-function -- first slice; tighten in phase 3 */
import type {
  AddLineInput,
  AgentChatInput,
  AgentReply,
  CartView,
  CreateOrderInput,
  Menu,
  OrderCreatedResponse,
  UpdateLineInput,
} from "@kiosk/contracts";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  let body: { error?: { message?: string } } | null = null;
  try {
    body = (await response.json()) as { error?: { message?: string } };
  } catch {
    body = null;
  }
  if (!response.ok) throw new Error(body?.error?.message ?? "Request failed");
  return body as T;
}

export const api = {
  getMenu: () => request<Menu>("/api/menu"),
  createSession: () => request<CartView>("/api/sessions", { method: "POST" }),
  getCart: (sessionId: string) => request<CartView>(`/api/sessions/${sessionId}/cart`),
  addLine: (sessionId: string, input: AddLineInput) =>
    request<CartView>(`/api/sessions/${sessionId}/cart/lines`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateLine: (sessionId: string, lineId: string, input: UpdateLineInput) =>
    request<CartView>(`/api/sessions/${sessionId}/cart/lines/${lineId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  removeLine: (sessionId: string, lineId: string) =>
    request<CartView>(`/api/sessions/${sessionId}/cart/lines/${lineId}`, { method: "DELETE" }),
  clearCart: (sessionId: string) =>
    request<CartView>(`/api/sessions/${sessionId}/cart`, { method: "DELETE" }),
  createOrder: (input: CreateOrderInput) =>
    request<OrderCreatedResponse>("/api/orders", {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(input),
    }),
  agentChat: (input: AgentChatInput) =>
    request<AgentReply>("/api/agent/chat", {
      method: "POST",
      body: JSON.stringify(input),
    }),
};
