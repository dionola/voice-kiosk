import { NextResponse } from "next/server";

import { errorResponse, parseBody } from "@/lib/api/http";
import { updateStaff } from "@/lib/api/staff";
import { staffUpdateSchema } from "@/lib/api/schemas";
import { ForbiddenError } from "@/lib/domain/errors";
import { resolveRole } from "@/lib/server/session";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ email: string }> },
) {
  try {
    if ((await resolveRole(request)) !== "manager") throw new ForbiddenError("manager only");
    const { email } = await params;
    return NextResponse.json(
      await updateStaff(decodeURIComponent(email), await parseBody(request, staffUpdateSchema)),
    );
  } catch (error) {
    return errorResponse(error, request);
  }
}
