import { createHash, randomUUID } from "node:crypto";

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "")}`;
}

export function orderIdFor(branchId: string, idempotencyKey: string): string {
  const digest = createHash("sha256").update(`${branchId}:${idempotencyKey}`).digest("hex");
  return `ord_${digest.slice(0, 24)}`;
}

export function hashValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, stable(item)]),
    );
  }
  return value;
}

export function hashPayload(payload: unknown): string {
  return hashValue(JSON.stringify(stable(payload)));
}
