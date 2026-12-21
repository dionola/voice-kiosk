import type { AgentChatInput, AgentReply } from "@kiosk/contracts";

export interface AgentApi {
  createSession(): Promise<{ sessionId: string }>;
  chat(input: AgentChatInput): Promise<AgentReply>;
}
