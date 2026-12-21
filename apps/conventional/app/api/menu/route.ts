import { NextResponse } from "next/server";

import { loadMenu } from "@/lib/api/menu";
import { errorResponse } from "@/lib/api/http";

export async function GET(request: Request) {
  try {
    return NextResponse.json(await loadMenu());
  } catch (error) {
    return errorResponse(error, request);
  }
}
