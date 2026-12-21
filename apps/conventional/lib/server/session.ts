import type { StaffRole } from "@kiosk/contracts";

import { ForbiddenError } from "../domain/errors";
import { STAFF_COOKIE, verifyStaffToken } from "../auth";

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export async function sessionFromRequest(request: Request) {
  const token = cookieValue(request, STAFF_COOKIE);
  return token ? verifyStaffToken(token) : null;
}

const ROLES: StaffRole[] = ["cashier", "kitchen", "manager"];

export async function resolveRole(request: Request): Promise<StaffRole> {
  const session = await sessionFromRequest(request);
  if (session) return session.role;
  const header = request.headers.get("x-actor-role");
  if (process.env.AUTH_REQUIRED !== "true" && header && ROLES.includes(header as StaffRole)) {
    return header as StaffRole;
  }
  throw new ForbiddenError("Sign in required");
}
