import re

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.config import SMTPConfigurationError, get_settings
from app.services.hr_session import require_admin_user
from app.services.smtp_email import SMTPDeliveryError, send_smtp_email

router = APIRouter(tags=["Admin email"])

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class TestEmailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recipient_email: str | None = Field(default=None, max_length=254)

    @field_validator("recipient_email")
    @classmethod
    def validate_recipient(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid recipient email address.")
        return normalized


@router.post("/api/admin/email/test")
async def send_admin_test_email(
    request: Request,
    response: Response,
    payload: TestEmailRequest | None = None,
) -> dict[str, object]:
    await require_admin_user(request)
    response.headers["Cache-Control"] = "no-store"
    recipient = (
        payload.recipient_email
        if payload and payload.recipient_email
        else get_settings().smtp_from_email
    )
    if not recipient:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SMTP sender configuration is incomplete.",
        )

    try:
        result = await send_smtp_email(
            recipient=recipient,
            subject="AI-HRMS SMTP test",
            text_content="AI-HRMS SMTP test email.",
            html_content="<p>AI-HRMS SMTP test email.</p>",
        )
    except SMTPConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SMTP integration is not configured.",
        ) from error
    except SMTPDeliveryError as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The SMTP server did not accept the test email.",
        ) from error

    return {
        "status": "accepted_by_provider",
        "message": "The SMTP server accepted the test email.",
        "tls_used": result.tls_used,
        "authentication_used": result.authentication_used,
        "provider_response": result.provider_response,
    }
