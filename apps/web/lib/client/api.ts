/* eslint-disable complexity -- thin fetch adapter */
import type {
  AddLineInput,
  AgentChatInput,
  AgentReply,
  CartView,
  CreateOrderInput,
  Menu,
  OrderCreatedResponse,
  SessionResponse,
  UpdateLineInput,
} from "@kiosk/contracts";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error?.message ?? "Request failed");
  return body as T;
}

export const api = {
  getMenu: () => request<Menu>("/v1/menu"),
  async createSession(): Promise<CartView> {
    const session = await request<SessionResponse>("/v1/sessions", { method: "POST" });
    return request<CartView>(`/v1/sessions/${session.sessionId}/cart`);
  },
  addLine: (sessionId: string, input: AddLineInput) =>
    request<CartView>(`/v1/sessions/${sessionId}/cart/lines`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateLine: (sessionId: string, lineId: string, input: UpdateLineInput) =>
    request<CartView>(`/v1/sessions/${sessionId}/cart/lines/${lineId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  removeLine: (sessionId: string, lineId: string) =>
    request<CartView>(`/v1/sessions/${sessionId}/cart/lines/${lineId}`, { method: "DELETE" }),
  clearCart: (sessionId: string) =>
    request<CartView>(`/v1/sessions/${sessionId}/cart`, { method: "DELETE" }),
  createOrder: (input: CreateOrderInput) =>
    request<OrderCreatedResponse>("/v1/orders", {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ ...input, source: input.source ?? "kiosk" }),
    }),
  agentChat: (input: AgentChatInput) =>
    request<AgentReply>("/v1/agent/chat", {
      method: "POST",
      body: JSON.stringify(input),
    }),
};
