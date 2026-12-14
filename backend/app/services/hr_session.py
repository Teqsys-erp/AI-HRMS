from collections.abc import Mapping

import httpx
from fastapi import HTTPException, Request, status

from app.config import get_settings

HR_ROLES = {
    "administrator",
    "hr admin",
    "hr manager",
    "hr user",
    "recruitment manager",
    "system manager",
}
ADMIN_ROLES = {"administrator"}


async def _require_session(
    request: Request,
    *,
    allowed_roles: set[str],
    forbidden_detail: str,
) -> str:
    cookie = request.headers.get("cookie")
    if not cookie:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in with an authorized HR account.",
        )

    try:
        async with httpx.AsyncClient(
            base_url=get_settings().bff_internal_url,
            timeout=httpx.Timeout(5.0),
        ) as client:
            response = await client.get(
                "/api/auth/session",
                headers={"Cookie": cookie, "Accept": "application/json"},
            )
    except httpx.RequestError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The authentication service is temporarily unavailable.",
        ) from error

    if response.status_code == httpx.codes.UNAUTHORIZED:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has expired. Sign in again.",
        )
    if response.status_code == httpx.codes.FORBIDDEN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account is not authorized to access AI recruitment.",
        )
    if not response.is_success:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The authentication service could not verify your session.",
        )

    try:
        payload = response.json()
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The authentication service returned an invalid session.",
        ) from error

    if not isinstance(payload, Mapping) or payload.get("authenticated") is not True:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session could not be verified.",
        )
    user = payload.get("user")
    roles = payload.get("roles")
    if not isinstance(user, str) or not user.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="The authenticated account could not be identified.",
        )
    if not isinstance(roles, list) or not any(
        isinstance(role, str) and role.strip().casefold() in allowed_roles
        for role in roles
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=forbidden_detail,
        )
    return user


async def require_hr_user(request: Request) -> str:
    return await _require_session(
        request,
        allowed_roles=HR_ROLES,
        forbidden_detail="An authorized HR role is required.",
    )


async def require_admin_user(request: Request) -> str:
    return await _require_session(
        request,
        allowed_roles=ADMIN_ROLES,
        forbidden_detail="An administrator role is required.",
    )
