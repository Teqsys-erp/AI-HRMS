from fastapi import APIRouter, HTTPException, status
from pydantic import ValidationError

from app.config import FrappeConfigurationError
from app.schemas.registration import RegistrationRequest
from app.services.frappe_registration import (
    FrappeRegistrationUnavailable,
    RegistrationError,
    create_website_user,
    username_or_email_exists,
)

router = APIRouter(prefix="/api/public/auth", tags=["public registration"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register_account(payload: RegistrationRequest) -> dict[str, str]:
    try:
        payload.validate_password_pair()
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(error),
        ) from error

    try:
        if await username_or_email_exists(payload.username, payload.email):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email or username already exists.",
            )
        account_name = await create_website_user(
            full_name=payload.full_name,
            username=payload.username,
            email=payload.email,
            password=payload.password,
        )
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Registration is not configured.",
        ) from error
    except RegistrationError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error
    except FrappeRegistrationUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Account creation is temporarily unavailable.",
        ) from error

    return {
        "status": "Account created",
        "account": account_name,
    }
