"""Domain errors carry an HTTP mapping but know nothing about FastAPI."""

from __future__ import annotations

from typing import Any


class DomainError(Exception):
    """Base error with a stable machine code and an HTTP status."""

    code = "DOMAIN_ERROR"
    status_code = 400

    def __init__(self, message: str, **details: Any) -> None:
        super().__init__(message)
        self.message = message
        self.details = details


class NotFoundError(DomainError):
    code = "NOT_FOUND"
    status_code = 404


class ConflictError(DomainError):
    code = "CONFLICT"
    status_code = 409


class ValidationError(DomainError):
    code = "VALIDATION_ERROR"
    status_code = 422


class ForbiddenError(DomainError):
    code = "FORBIDDEN"
    status_code = 403


class UnauthorizedError(DomainError):
    code = "UNAUTHORIZED"
    status_code = 401
