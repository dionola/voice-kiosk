import type { AgentChatInput, AgentReply } from "@kiosk/contracts";
import type { AgentApi } from "@kiosk/agent";

export const agentApi: AgentApi = {
  async createSession() {
    const response = await fetch("/api/sessions", { method: "POST" });
    if (!response.ok) throw new Error("Could not start a session");
    return (await response.json()) as { sessionId: string };
  },
  async chat(input: AgentChatInput) {
    const response = await fetch("/api/agent/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error?.message ?? "Assistant request failed");
    return body as AgentReply;
  },
};
