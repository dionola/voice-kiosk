import { NextResponse } from "next/server";

import { sessionFromRequest } from "@/lib/server/session";

export async function GET(request: Request) {
  return NextResponse.json(await sessionFromRequest(request));
}
