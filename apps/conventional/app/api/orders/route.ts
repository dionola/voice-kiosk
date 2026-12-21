import { NextResponse } from "next/server";
import { resolveRole } from "@/lib/server/session";

import { errorResponse, parseBody, requestId } from "@/lib/api/http";
import { createOrder, listOrders } from "@/lib/api/orders";
import { createOrderSchema } from "@/lib/api/schemas";

export async function GET(request: Request) {
  try {
    await resolveRole(request);
    const raw = new URL(request.url).searchParams.get("status");
    const requested = raw ? raw.split(",") : ["placed", "preparing", "ready"];
    const allowed = ["placed", "preparing", "ready", "served", "completed", "cancelled"];
    const statuses = requested.filter((status) => allowed.includes(status));
    return NextResponse.json(await listOrders(statuses as Parameters<typeof listOrders>[0]));
  } catch (error) {
    return errorResponse(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const key = request.headers.get("idempotency-key");
    if (!key) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Idempotency-Key is required",
            details: null,
            requestId: requestId(request),
          },
        },
        { status: 422 },
      );
    }
    const body = await parseBody(request, createOrderSchema);
    return NextResponse.json(await createOrder(body, key, requestId(request)), { status: 201 });
  } catch (error) {
    return errorResponse(error, request);
  }
}
