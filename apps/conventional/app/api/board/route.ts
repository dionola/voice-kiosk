import { NextResponse } from "next/server";

import { errorResponse } from "@/lib/api/http";
import { listBoard } from "@/lib/api/orders";

export async function GET(request: Request) {
  try {
    return NextResponse.json(await listBoard());
  } catch (error) {
    return errorResponse(error, request);
  }
}
