import { NextResponse } from "next/server";
import { resolveRole } from "@/lib/server/session";

import { errorResponse, parseBody } from "@/lib/api/http";
import { createMenuItem } from "@/lib/api/menu";
import { menuItemCreateSchema } from "@/lib/api/schemas";
import { ForbiddenError } from "@/lib/domain/errors";

export async function POST(request: Request) {
  try {
    const role = await resolveRole(request);
    if (role !== "manager") throw new ForbiddenError("manager only");
    const body = await parseBody(request, menuItemCreateSchema);
    return NextResponse.json(await createMenuItem(body), { status: 201 });
  } catch (error) {
    return errorResponse(error, request);
  }
}
