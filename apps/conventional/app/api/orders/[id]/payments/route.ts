import { NextResponse } from "next/server";
import { resolveRole } from "@/lib/server/session";

import { errorResponse, parseBody } from "@/lib/api/http";
import { recordPayment } from "@/lib/api/orders";
import { recordPaymentSchema } from "@/lib/api/schemas";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const role = await resolveRole(request);
    const { id } = await params;
    const body = await parseBody(request, recordPaymentSchema);
    return NextResponse.json(await recordPayment(id, body.tenders, body.expectedVersion, role));
  } catch (error) {
    return errorResponse(error, request);
  }
}
