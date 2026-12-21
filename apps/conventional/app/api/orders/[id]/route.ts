import { NextResponse } from "next/server";

import { errorResponse } from "@/lib/api/http";
import { getOrder } from "@/lib/api/orders";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const token = new URL(request.url).searchParams.get("token");
    if (!token) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "token is required",
            details: null,
            requestId: request.headers.get("x-request-id") ?? "unknown",
          },
        },
        { status: 422 },
      );
    }
    return NextResponse.json(await getOrder(id, token));
  } catch (error) {
    return errorResponse(error, request);
  }
}
