import asyncio
import logging
import re
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr
from uuid import uuid4

from app.config import SMTPConfigurationError, get_settings

logger = logging.getLogger(__name__)

SMTP_REFERENCE_PREFIX = "smtp-"
SMTP_TIMEOUT_SECONDS = 20.0


class SMTPDeliveryError(Exception):
    def __init__(
        self,
        message: str,
        *,
        provider_reference: str | None,
        confirmed_not_delivered: bool,
        provider_response: str | None = None,
    ) -> None:
        super().__init__(message)
        self.provider_reference = provider_reference
        self.confirmed_not_delivered = confirmed_not_delivered
        self.provider_response = provider_response


@dataclass(frozen=True)
class SMTPDeliveryResult:
    provider_reference: str
    tls_used: bool
    authentication_used: bool
    provider_response: str | None = None


def _safe_provider_response(
    response: bytes | str | None,
    recipient: str,
) -> str | None:
    if not isinstance(response, (bytes, str)):
        return None
    text = (
        response.decode("utf-8", errors="replace")
        if isinstance(response, bytes)
        else response
    )
    text = re.sub(r"[\r\n\x00-\x1f]+", " ", text).strip()
    text = text.replace(recipient, "[redacted email]")
    text = re.sub(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[redacted email]", text)
    return text[:500] or None


def _message(
    *,
    recipient: str,
    subject: str,
    text_content: str,
    html_content: str,
    from_email: str,
    from_name: str,
) -> EmailMessage:
    message = EmailMessage()
    message["From"] = formataddr((from_name, from_email))
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(text_content)
    message.add_alternative(html_content, subtype="html")
    return message


def _deliver(
    *,
    recipient: str,
    subject: str,
    text_content: str,
    html_content: str,
) -> SMTPDeliveryResult:
    settings = get_settings()
    (
        host,
        port,
        username,
        password,
        from_email,
        from_name,
        use_tls,
    ) = settings.require_smtp_credentials()
    reference = f"{SMTP_REFERENCE_PREFIX}{uuid4().hex}"
    recipient_domain = recipient.rsplit("@", 1)[-1]
    smtp: smtplib.SMTP | smtplib.SMTP_SSL
    tls_used = False
    provider_response: str | None = None

    try:
        if port == 465:
            smtp = smtplib.SMTP_SSL(
                host=host,
                port=port,
                timeout=SMTP_TIMEOUT_SECONDS,
                context=ssl.create_default_context(),
            )
            tls_used = True
        else:
            smtp = smtplib.SMTP(
                host=host,
                port=port,
                timeout=SMTP_TIMEOUT_SECONDS,
            )

        with smtp:
            smtp.ehlo()
            if use_tls and port != 465:
                smtp.starttls(context=ssl.create_default_context())
                smtp.ehlo()
                tls_used = True
            smtp.login(username, password)
            refused = smtp.send_message(
                _message(
                    recipient=recipient,
                    subject=subject,
                    text_content=text_content,
                    html_content=html_content,
                    from_email=from_email,
                    from_name=from_name,
                )
            )
            provider_response = _safe_provider_response(
                getattr(smtp, "last_reply", None),
                recipient,
            )
    except smtplib.SMTPAuthenticationError as error:
        logger.error(
            "SMTP authentication failed; error_type=%s; recipient_domain=%s",
            type(error).__name__,
            recipient_domain,
        )
        raise SMTPDeliveryError(
            "SMTP authentication failed.",
            provider_reference=None,
            confirmed_not_delivered=True,
            provider_response=_safe_provider_response(
                error.smtp_error,
                recipient,
            ),
        ) from error
    except smtplib.SMTPRecipientsRefused as error:
        response = next(iter(error.recipients.values()), (None, None))[1]
        provider_response = _safe_provider_response(response, recipient)
        logger.error(
            "SMTP rejected recipient; recipient_domain=%s; provider_response=%s",
            recipient_domain,
            _safe_provider_response(rejected_response, recipient) or "unavailable",
        )
        raise SMTPDeliveryError(
            "SMTP rejected the recipient.",
            provider_reference=reference,
            confirmed_not_delivered=True,
            provider_response=provider_response,
        ) from error
    except (smtplib.SMTPException, OSError, ssl.SSLError, TimeoutError) as error:
        logger.error(
            "SMTP delivery failed; error_type=%s; recipient_domain=%s",
            type(error).__name__,
            recipient_domain,
        )
        raise SMTPDeliveryError(
            "SMTP delivery failed.",
            provider_reference=None,
            confirmed_not_delivered=False,
            provider_response=_safe_provider_response(
                getattr(error, "smtp_error", None),
                recipient,
            ),
        ) from error

    if refused:
        rejected_response = next(iter(refused.values()), (None, None))[1]
        logger.error(
            "SMTP rejected recipient; recipient_domain=%s",
            recipient_domain,
        )
        raise SMTPDeliveryError(
            "SMTP rejected the recipient.",
            provider_reference=reference,
            confirmed_not_delivered=True,
            provider_response=(
                _safe_provider_response(rejected_response, recipient)
                or provider_response
            ),
        )

    logger.info(
        "SMTP accepted email; recipient_domain=%s; provider_reference=%s; "
        "provider_response=%s",
        recipient_domain,
        reference,
        provider_response or "unavailable",
    )
    return SMTPDeliveryResult(
        provider_reference=reference,
        tls_used=tls_used,
        authentication_used=True,
        provider_response=provider_response,
    )


async def send_smtp_email(
    *,
    recipient: str,
    subject: str,
    text_content: str,
    html_content: str,
) -> SMTPDeliveryResult:
    try:
        return await asyncio.to_thread(
            _deliver,
            recipient=recipient,
            subject=subject,
            text_content=text_content,
            html_content=html_content,
        )
    except SMTPConfigurationError:
        raise
    except SMTPDeliveryError:
        raise
