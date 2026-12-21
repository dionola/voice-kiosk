import { NextResponse } from "next/server";

import { createSession } from "@/lib/api/cart";
import { errorResponse } from "@/lib/api/http";

export async function POST(request: Request) {
  try {
    return NextResponse.json(await createSession(), { status: 201 });
  } catch (error) {
    return errorResponse(error, request);
  }
}
