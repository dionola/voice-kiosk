import { NextResponse } from "next/server";

import { addLine } from "@/lib/api/cart";
import { errorResponse, parseBody } from "@/lib/api/http";
import { addLineSchema } from "@/lib/api/schemas";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await parseBody(request, addLineSchema);
    return NextResponse.json(await addLine(id, body));
  } catch (error) {
    return errorResponse(error, request);
  }
}
