import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, parseBody } from "@/lib/api/http";
import { getOrderRecord, recordPayment } from "@/lib/api/orders";

const schema = z.object({ intentId: z.string().min(1) });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (process.env.PAYMENTS_FAKE === "false") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { id } = await params;
    const body = await parseBody(request, schema);
    const order = await getOrderRecord(id);
    const paid = await recordPayment(
      id,
      [{ method: "gcash", amount: order.pricing.total, reference: body.intentId }],
      order.version,
      "system",
    );
    return NextResponse.json(paid);
  } catch (error) {
    return errorResponse(error, request);
  }
}
