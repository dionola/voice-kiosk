import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";

import { DomainError } from "../domain/errors";

export function requestId(request: Request): string {
  return request.headers.get("x-request-id") ?? `req_${randomUUID().replaceAll("-", "")}`;
}

export function errorResponse(error: unknown, request: Request): NextResponse {
  const id = requestId(request);
  if (error instanceof DomainError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message, details: error.details, requestId: id } },
      { status: error.status },
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: error.issues,
          requestId: id,
        },
      },
      { status: 422 },
    );
  }
  console.error(error);
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: "Something went wrong", details: null, requestId: id } },
    { status: 500 },
  );
}

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  return schema.parse(body);
}
