import { NextResponse } from "next/server";
import { resolveRole } from "@/lib/server/session";

import { errorResponse, parseBody } from "@/lib/api/http";
import { updateOptionGroup } from "@/lib/api/menu";
import { optionGroupPatchSchema } from "@/lib/api/schemas";
import { ForbiddenError } from "@/lib/domain/errors";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const role = await resolveRole(request);
    if (role !== "manager") throw new ForbiddenError("manager only");
    const { id } = await params;
    const body = await parseBody(request, optionGroupPatchSchema);
    if (Object.keys(body).length === 0) throw new ForbiddenError("No fields to update");
    return NextResponse.json(await updateOptionGroup(id, body));
  } catch (error) {
    return errorResponse(error, request);
  }
}
