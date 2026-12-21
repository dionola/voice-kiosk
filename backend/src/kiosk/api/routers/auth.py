"""Local staff sign-in. Cognito replaces this adapter in AWS."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from kiosk.api.deps import get_auth_service
from kiosk.api.schemas import LoginRequest
from kiosk.domain.auth.models import StaffSession
from kiosk.domain.auth.service import TOKEN_TTL_SECONDS, AuthService
from kiosk.domain.errors import ForbiddenError

COOKIE_NAME = "kiosk_staff"

router = APIRouter(prefix="/v1/auth", tags=["auth"])
AuthDep = Annotated[AuthService, Depends(get_auth_service)]


@router.post("/login", response_model=StaffSession)
def login(body: LoginRequest, service: AuthDep, response: Response) -> StaffSession:
    """Exchange email/password for an HttpOnly signed session cookie."""
    try:
        session, token = service.login(body.email, body.password)
    except ForbiddenError as error:
        raise HTTPException(status_code=403, detail=str(error)) from error
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=TOKEN_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        path="/",
    )
    return session


@router.post("/logout")
def logout(response: Response) -> dict[str, bool]:
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me", response_model=StaffSession | None)
def me(request: Request, service: AuthDep) -> StaffSession | None:
    return service.session_from_token(request.cookies.get(COOKIE_NAME))
