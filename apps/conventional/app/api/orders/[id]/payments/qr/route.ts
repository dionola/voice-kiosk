import { NextResponse } from "next/server";

import { errorResponse } from "@/lib/api/http";
import { getOrderRecord } from "@/lib/api/orders";
import { createFakeQr } from "@/lib/payments/fake";
import { ConflictError, ForbiddenError } from "@/lib/domain/errors";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const order = await getOrderRecord(id);
    if (order.paymentStatus !== "unpaid") throw new ConflictError("Order is already paid");
    if (order.status === "cancelled") throw new ForbiddenError("Order is cancelled");
    return NextResponse.json(await createFakeQr(id, order.pricing.total));
  } catch (error) {
    return errorResponse(error, request);
  }
}
