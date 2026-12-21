"use client";

import { AgentChat } from "@kiosk/agent";
import { createVoiceApi } from "@kiosk/voice";

import { agentApi } from "@/lib/client/agent-api";

const voice = createVoiceApi();

export default function ChatPage() {
  return <AgentChat api={agentApi} voice={voice} />;
}
