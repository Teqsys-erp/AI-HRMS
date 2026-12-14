import unittest
from unittest.mock import AsyncMock, patch

from app.services.frappe_ai import (
    FrappeAIUnavailable,
    FrappeEmailDeliveryError,
    _send_candidate_email,
    send_aptitude_invitation,
    send_resume_rejection,
)
from app.services.smtp_email import SMTPDeliveryError, SMTPDeliveryResult


class FrappeEmailDeliveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_smtp_acceptance_returns_provider_result(self) -> None:
        smtp_result = SMTPDeliveryResult(
            provider_reference="smtp-1",
            tls_used=True,
            authentication_used=True,
            provider_response="250 queued",
        )
        with patch(
            "app.services.frappe_ai.send_smtp_email",
            new_callable=AsyncMock,
            return_value=smtp_result,
        ) as send:
            result = await _send_candidate_email(
                applicant_id="APP-1",
                email="candidate@example.test",
                subject="Application update",
                content="<p>Update</p>",
            )

        self.assertEqual(result, smtp_result)
        send.assert_awaited_once_with(
            recipient="candidate@example.test",
            subject="Application update",
            text_content="<p>Update</p>",
            html_content="<p>Update</p>",
        )

    async def test_smtp_delivery_error_is_not_reported_as_sent(self) -> None:
        with patch(
            "app.services.frappe_ai.send_smtp_email",
            new_callable=AsyncMock,
            side_effect=SMTPDeliveryError(
                "SMTP delivery failed.",
                provider_reference=None,
                confirmed_not_delivered=False,
            ),
        ):
            with self.assertRaises(FrappeEmailDeliveryError) as raised:
                await _send_candidate_email(
                    applicant_id="APP-2",
                    email="candidate@example.test",
                    subject="Application update",
                    content="<p>Update</p>",
                )

        self.assertIsNone(raised.exception.provider_reference)
        self.assertFalse(raised.exception.confirmed_not_delivered)

    async def test_assessment_invitation_uses_configured_details_and_screening_copy(self) -> None:
        with patch(
            "app.services.frappe_ai._send_candidate_email",
            new_callable=AsyncMock,
            return_value="COMM-3",
        ) as send:
            await send_aptitude_invitation(
                applicant_id="APP-3",
                email="candidate@example.test",
                candidate_name="Candidate",
                job_title="Engineer",
                exam_url="https://careers.example/candidate/aptitude#signed",
                duration_minutes=30,
                mcq_question_count=23,
                coding_question_count=2,
                passing_percentage=40,
                resume_score=92,
                deadline="2030-01-01T00:00:00+00:00",
            )

        content = send.await_args.kwargs["content"]
        self.assertIn("Dear Candidate", content)
        self.assertIn("Congratulations!", content)
        self.assertIn("First Aptitude Round", content)
        self.assertIn("START APTITUDE TEST", content)
        self.assertIn("Assessment Link:", content)
        self.assertIn("configured passing threshold is 40%", content)
        self.assertIn("AI resume matching score is <strong>92%</strong>", content)
        self.assertIn("Assessment deadline:", content)
        self.assertNotIn("15 multiple-choice questions", content)
        self.assertEqual(
            send.await_args.kwargs["subject"],
            "Congratulations! You Are Shortlisted for the First Aptitude Round.",
        )

    async def test_resume_rejection_has_no_assessment_link(self) -> None:
        with patch(
            "app.services.frappe_ai._send_candidate_email",
            new_callable=AsyncMock,
            return_value="COMM-4",
        ) as send:
            await send_resume_rejection(
                applicant_id="APP-4",
                email="candidate@example.test",
                candidate_name="Candidate",
                job_title="Engineer",
                resume_score=60,
            )

        content = send.await_args.kwargs["content"]
        self.assertIn("resume matching score was <strong>60%</strong>", content)
        self.assertNotIn("START APTITUDE TEST", content)
        self.assertNotIn("/candidate/aptitude", content)


if __name__ == "__main__":
    unittest.main()
