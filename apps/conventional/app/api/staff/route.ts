import { NextResponse } from "next/server";

import { errorResponse, parseBody } from "@/lib/api/http";
import { createStaff, listStaff } from "@/lib/api/staff";
import { staffCreateSchema } from "@/lib/api/schemas";
import { ForbiddenError } from "@/lib/domain/errors";
import { resolveRole } from "@/lib/server/session";

export async function GET(request: Request) {
  try {
    if ((await resolveRole(request)) !== "manager") throw new ForbiddenError("manager only");
    return NextResponse.json(await listStaff());
  } catch (error) {
    return errorResponse(error, request);
  }
}

export async function POST(request: Request) {
  try {
    if ((await resolveRole(request)) !== "manager") throw new ForbiddenError("manager only");
    return NextResponse.json(await createStaff(await parseBody(request, staffCreateSchema)), {
      status: 201,
    });
  } catch (error) {
    return errorResponse(error, request);
  }
}
