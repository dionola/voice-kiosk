import { NextResponse } from "next/server";

import { agentChat } from "@/lib/api/agent";
import { errorResponse, parseBody } from "@/lib/api/http";
import { agentChatSchema } from "@/lib/api/schemas";

export async function POST(request: Request) {
  try {
    return NextResponse.json(await agentChat(await parseBody(request, agentChatSchema)));
  } catch (error) {
    return errorResponse(error, request);
  }
}
