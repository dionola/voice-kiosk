import { NextResponse } from "next/server";

import { getCart, clearCart } from "@/lib/api/cart";
import { errorResponse } from "@/lib/api/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    return NextResponse.json(await getCart(id));
  } catch (error) {
    return errorResponse(error, request);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    return NextResponse.json(await clearCart(id));
  } catch (error) {
    return errorResponse(error, request);
  }
}
