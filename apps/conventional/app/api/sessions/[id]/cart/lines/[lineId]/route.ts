import { NextResponse } from "next/server";

import { removeLine, updateLine } from "@/lib/api/cart";
import { errorResponse, parseBody } from "@/lib/api/http";
import { updateLineSchema } from "@/lib/api/schemas";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; lineId: string }> },
) {
  try {
    const { id, lineId } = await params;
    const body = await parseBody(request, updateLineSchema);
    return NextResponse.json(await updateLine(id, lineId, body));
  } catch (error) {
    return errorResponse(error, request);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; lineId: string }> },
) {
  try {
    const { id, lineId } = await params;
    return NextResponse.json(await removeLine(id, lineId));
  } catch (error) {
    return errorResponse(error, request);
  }
}
