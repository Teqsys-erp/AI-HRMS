import smtplib
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import Response

from app.routes.admin_email import send_admin_test_email
from app.services.smtp_email import (
    SMTPDeliveryError,
    SMTPDeliveryResult,
    _deliver,
)


class SMTPEmailTests(unittest.TestCase):
    def test_starttls_and_authentication_are_used_for_port_587(self) -> None:
        smtp = MagicMock()
        smtp.__enter__.return_value = smtp
        smtp.send_message.return_value = {}
        smtp.last_reply = b"250 OK: queued as brevo-message-id"
        settings = SimpleNamespace(
            require_smtp_credentials=lambda: (
                "smtp.example.test",
                587,
                "smtp-user",
                "smtp-password",
                "sender@example.test",
                "AI-HRMS",
                True,
            )
        )

        with (
            patch(
                "app.services.smtp_email.get_settings",
                return_value=settings,
            ),
            patch(
                "app.services.smtp_email.smtplib.SMTP",
                return_value=smtp,
            ) as smtp_factory,
        ):
            result = _deliver(
                recipient="recipient@example.test",
                subject="Test",
                text_content="Test",
                html_content="<p>Test</p>",
            )

        smtp_factory.assert_called_once_with(
            host="smtp.example.test",
            port=587,
            timeout=20.0,
        )
        smtp.ehlo.assert_called()
        smtp.starttls.assert_called_once()
        smtp.login.assert_called_once_with("smtp-user", "smtp-password")
        self.assertTrue(result.tls_used)
        self.assertTrue(result.authentication_used)
        self.assertTrue(result.provider_reference.startswith("smtp-"))
        self.assertEqual(
            result.provider_response,
            "250 OK: queued as brevo-message-id",
        )

    def test_authentication_failure_is_not_reported_as_sent(self) -> None:
        smtp = MagicMock()
        smtp.__enter__.return_value = smtp
        smtp.login.side_effect = smtplib.SMTPAuthenticationError(
            535,
            b"authentication failed",
        )
        settings = SimpleNamespace(
            require_smtp_credentials=lambda: (
                "smtp.example.test",
                587,
                "smtp-user",
                "smtp-password",
                "sender@example.test",
                "AI-HRMS",
                True,
            )
        )

        with (
            patch(
                "app.services.smtp_email.get_settings",
                return_value=settings,
            ),
            patch(
                "app.services.smtp_email.smtplib.SMTP",
                return_value=smtp,
            ),
        ):
            with self.assertRaises(SMTPDeliveryError):
                _deliver(
                    recipient="recipient@example.test",
                    subject="Test",
                    text_content="Test",
                    html_content="<p>Test</p>",
                )

    def test_refused_recipient_is_reported_without_leaking_address(self) -> None:
        smtp = MagicMock()
        smtp.__enter__.return_value = smtp
        smtp.send_message.side_effect = smtplib.SMTPRecipientsRefused(
            {
                "recipient@example.test": (
                    550,
                    b"Mailbox rejected recipient@example.test",
                )
            }
        )
        settings = SimpleNamespace(
            require_smtp_credentials=lambda: (
                "smtp.example.test",
                587,
                "smtp-user",
                "smtp-password",
                "sender@example.test",
                "AI-HRMS",
                True,
            )
        )

        with (
            patch(
                "app.services.smtp_email.get_settings",
                return_value=settings,
            ),
            patch(
                "app.services.smtp_email.smtplib.SMTP",
                return_value=smtp,
            ),
        ):
            with self.assertRaises(SMTPDeliveryError) as raised:
                _deliver(
                    recipient="recipient@example.test",
                    subject="Test",
                    text_content="Test",
                    html_content="<p>Test</p>",
                )

        self.assertTrue(raised.exception.confirmed_not_delivered)
        self.assertNotIn(
            "recipient@example.test",
            raised.exception.provider_response or "",
        )
        self.assertIn(
            "[redacted email]",
            raised.exception.provider_response or "",
        )


class AdminEmailEndpointTests(unittest.IsolatedAsyncioTestCase):
    async def test_test_email_endpoint_uses_admin_auth_and_smtp_sender(self) -> None:
        request = MagicMock()
        response = Response()
        result = SMTPDeliveryResult(
            provider_reference="smtp-1",
            tls_used=True,
            authentication_used=True,
        )

        with (
            patch(
                "app.routes.admin_email.require_admin_user",
                new_callable=AsyncMock,
            ) as auth,
            patch(
                "app.routes.admin_email.send_smtp_email",
                new_callable=AsyncMock,
                return_value=result,
            ) as send,
            patch(
                "app.routes.admin_email.get_settings",
                return_value=SimpleNamespace(
                    smtp_from_email="sender@example.test"
                ),
            ),
        ):
            payload = await send_admin_test_email(
                request=request,
                payload=None,
                response=response,
            )

        auth.assert_awaited_once_with(request)
        send.assert_awaited_once_with(
            recipient="sender@example.test",
            subject="AI-HRMS SMTP test",
            text_content="AI-HRMS SMTP test email.",
            html_content="<p>AI-HRMS SMTP test email.</p>",
        )
        self.assertEqual(payload["status"], "accepted_by_provider")
        self.assertTrue(payload["tls_used"])
        self.assertTrue(payload["authentication_used"])
        self.assertEqual(response.headers["cache-control"], "no-store")


if __name__ == "__main__":
    unittest.main()
