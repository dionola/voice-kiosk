import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { StaffSession } from "@kiosk/contracts";

const TOKEN_TTL_SECONDS = 12 * 3600;

function secret(): string {
  return process.env.AUTH_SECRET ?? "dev-auth-secret-change-me";
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

interface TokenPayload extends StaffSession {
  exp: number;
}

export function issueStaffToken(session: StaffSession): string {
  const payload: TokenPayload = {
    ...session,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${signature}`;
}

function signatureMatches(body: string, signature: string): boolean {
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  return (
    expected.length === signature.length &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
  );
}

function payloadSession(body: string): StaffSession | null {
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as TokenPayload;
    if (payload.exp * 1000 <= Date.now()) return null;
    return {
      staffId: payload.staffId,
      email: payload.email,
      role: payload.role,
      branchId: payload.branchId,
    };
  } catch {
    return null;
  }
}

export function verifyStaffToken(token: string): StaffSession | null {
  const [body, signature] = token.split(".");
  if (!body || !signature || !signatureMatches(body, signature)) return null;
  return payloadSession(body);
}

export const STAFF_COOKIE = "kiosk_staff";
export const STAFF_COOKIE_MAX_AGE = TOKEN_TTL_SECONDS;
