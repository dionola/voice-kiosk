/* eslint-disable complexity -- thin fetch adapter */
import type { AgentChatInput, AgentReply } from "@kiosk/contracts";
import type { AgentApi } from "@kiosk/agent";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

function errorMessage(body: { error?: { message?: string }; detail?: string } | null): string {
  const message = body?.error?.message ?? body?.detail;
  return message || "Assistant request failed";
}

export const agentApi: AgentApi = {
  async createSession() {
    const response = await fetch(`${BASE}/v1/sessions`, { method: "POST" });
    if (!response.ok) throw new Error("Could not start a session");
    return (await response.json()) as { sessionId: string };
  },
  async chat(input: AgentChatInput) {
    const response = await fetch(`${BASE}/v1/agent/chat`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(errorMessage(body));
    return body as AgentReply;
  },
};
