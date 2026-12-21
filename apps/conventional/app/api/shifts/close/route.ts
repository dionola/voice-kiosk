import { NextResponse } from "next/server";
import { resolveRole } from "@/lib/server/session";

import { errorResponse, parseBody } from "@/lib/api/http";
import { closeShiftSchema } from "@/lib/api/schemas";
import { closeShift } from "@/lib/api/shifts";
import { ForbiddenError } from "@/lib/domain/errors";

export async function POST(request: Request) {
  try {
    const role = await resolveRole(request);
    if (role !== "manager") throw new ForbiddenError("manager only");
    return NextResponse.json(await closeShift(await parseBody(request, closeShiftSchema)));
  } catch (error) {
    return errorResponse(error, request);
  }
}
