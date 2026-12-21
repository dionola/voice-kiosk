import { afterEach, describe, expect, it, vi } from "vitest";

import { businessDate } from "@/lib/domain/business-date";
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/domain/errors";
import { hashPayload, hashValue, newId, orderIdFor } from "@/lib/domain/ids";
import { formatMoney } from "@/lib/domain/money";
import { issueOrderToken, verifyOrderToken } from "@/lib/domain/tokens";

afterEach(() => vi.useRealTimers());

describe("ids", () => {
  it("is deterministic per branch and key", () => {
    expect(orderIdFor("demo", "key")).toBe(orderIdFor("demo", "key"));
    expect(orderIdFor("demo", "key")).not.toBe(orderIdFor("other", "key"));
    expect(newId("x")).toMatch(/^x_/);
    expect(hashValue("a")).toBe(hashValue("a"));
    expect(hashPayload({ b: 2, a: 1 })).toBe(hashPayload({ a: 1, b: 2 }));
  });
});

describe("order tokens", () => {
  it("verifies a fresh token and rejects tampering/expiry", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T03:00:00Z"));
    const { token } = issueOrderToken("ord_1", 1);
    expect(() => verifyOrderToken(token, "ord_1")).not.toThrow();
    expect(() => verifyOrderToken(token, "ord_2")).toThrow();
    expect(() => verifyOrderToken(`${token}x`, "ord_1")).toThrow();
    vi.setSystemTime(new Date("2026-12-05T05:00:00Z"));
    expect(() => verifyOrderToken(token, "ord_1")).toThrow();
    expect(() => verifyOrderToken("junk", "ord_1")).toThrow();
  });
});

describe("helpers", () => {
  it("formats money", () => {
    expect(formatMoney(112000)).toContain("1,120.00");
  });

  it("uses the Manila business date", () => {
    expect(businessDate(new Date("2026-12-04T03:00:00Z"))).toBe("2026-12-04");
    expect(businessDate(new Date("2026-12-04T16:30:00Z"))).toBe("2026-12-05");
  });

  it("maps errors to HTTP statuses", () => {
    expect(new DomainError("x").status).toBe(400);
    expect(new NotFoundError("x").status).toBe(404);
    expect(new ConflictError("x").status).toBe(409);
    expect(new ValidationError("x").status).toBe(422);
    expect(new ForbiddenError("x").status).toBe(403);
  });
});
