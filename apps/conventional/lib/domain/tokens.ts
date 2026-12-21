import { createHmac, timingSafeEqual } from "node:crypto";

import { ForbiddenError } from "./errors";

function secret(): string {
  return process.env.ORDER_TOKEN_SECRET ?? "local-dev-secret-change-me";
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

function parse(token: string): { payload: string; signature: string; orderId: string; expires: number } {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) throw new ForbiddenError("invalid order token");
  const payload = Buffer.from(encoded, "base64url").toString();
  const [orderId, expiresRaw] = payload.split("|");
  if (!orderId || !expiresRaw) throw new ForbiddenError("invalid order token");
  return { payload, signature, orderId, expires: Number(expiresRaw) * 1000 };
}

function signatureMatches(payload: string, signature: string): boolean {
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function issueOrderToken(orderId: string, ttlHours = 168): { token: string; expiresAt: Date } {
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000);
  const payload = `${orderId}|${Math.floor(expiresAt.getTime() / 1000)}`;
  const token = `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`;
  return { token, expiresAt };
}

export function verifyOrderToken(token: string, orderId: string): void {
  const parsed = parse(token);
  if (parsed.orderId !== orderId) throw new ForbiddenError("order token does not match");
  if (!signatureMatches(parsed.payload, parsed.signature)) throw new ForbiddenError("invalid order token");
  if (parsed.expires <= Date.now()) throw new ForbiddenError("order token has expired");
}
