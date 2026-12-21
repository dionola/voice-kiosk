export class DomainError extends Error {
  constructor(
    message: string,
    public readonly code = "DOMAIN_ERROR",
    public readonly status = 400,
    public readonly details: unknown = null,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string, details: unknown = null) {
    super(message, "NOT_FOUND", 404, details);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, details: unknown = null) {
    super(message, "CONFLICT", 409, details);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details: unknown = null) {
    super(message, "VALIDATION_ERROR", 422, details);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message: string, details: unknown = null) {
    super(message, "INVALID_TRANSITION", 403, details);
  }
}
