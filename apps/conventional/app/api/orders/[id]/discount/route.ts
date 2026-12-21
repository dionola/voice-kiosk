import { NextResponse } from "next/server";
import { resolveRole } from "@/lib/server/session";

import { errorResponse, parseBody } from "@/lib/api/http";
import { applyDiscount } from "@/lib/api/orders";
import { discountRequestSchema } from "@/lib/api/schemas";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const role = await resolveRole(request);
    const { id } = await params;
    const body = await parseBody(request, discountRequestSchema);
    return NextResponse.json(await applyDiscount(id, body.discount, body.expectedVersion, role));
  } catch (error) {
    return errorResponse(error, request);
  }
}
