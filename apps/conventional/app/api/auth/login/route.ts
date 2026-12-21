import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import type { StaffSession } from "@kiosk/contracts";

import { issueStaffToken, STAFF_COOKIE, STAFF_COOKIE_MAX_AGE, verifyPassword } from "@/lib/auth";
import { errorResponse, parseBody } from "@/lib/api/http";
import { loginSchema } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { staffUsers } from "@/lib/db/schema";
import { ForbiddenError } from "@/lib/domain/errors";

export async function POST(request: Request) {
  try {
    const body = await parseBody(request, loginSchema);
    const [staff] = await db
      .select()
      .from(staffUsers)
      .where(eq(staffUsers.email, body.email.toLowerCase()))
      .limit(1);
    if (!staff || !verifyPassword(body.password, staff.passwordHash)) {
      throw new ForbiddenError("Invalid email or password");
    }
    const session: StaffSession = {
      staffId: staff.id,
      email: staff.email,
      role: staff.role as StaffSession["role"],
      branchId: staff.branchId,
    };
    const response = NextResponse.json(session);
    response.cookies.set({
      name: STAFF_COOKIE,
      value: issueStaffToken(session),
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: STAFF_COOKIE_MAX_AGE,
    });
    return response;
  } catch (error) {
    return errorResponse(error, request);
  }
}
