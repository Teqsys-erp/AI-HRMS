import asyncio
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass
from urllib.parse import quote, urlsplit

import httpx

from app.config import FrappeConfigurationError, get_settings
from app.services.frappe_applications import MAX_RESUME_SIZE
from app.services.smtp_email import (
    SMTP_REFERENCE_PREFIX,
    SMTPConfigurationError,
    SMTPDeliveryError,
    SMTPDeliveryResult,
    send_smtp_email,
)

EMAIL_DELIVERY_TIMEOUT_SECONDS = 30
EMAIL_DELIVERY_POLL_SECONDS = 1


class FrappeAIUnavailable(Exception):
    pass


class FrappeApplicantUnavailable(FrappeAIUnavailable):
    pass


class FrappeApplicantNotFound(FrappeApplicantUnavailable):
    pass


class FrappeApplicantDataInvalid(FrappeApplicantUnavailable):
    pass


class FrappeApplicationJobMismatch(FrappeAIUnavailable):
    def __init__(self, actual_job_id: str) -> None:
        super().__init__(
            "The Frappe applicant is linked to a different job opening."
        )
        self.actual_job_id = actual_job_id


class FrappeEmailDeliveryError(FrappeAIUnavailable):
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
class FrappeApplicationMaterial:
    applicant_id: str
    applicant_name: str
    email: str
    phone: str
    job_id: str
    resume_filename: str
    resume_content: bytes
    frappe_job_id: str | None = None


def _credentials() -> tuple[str, dict[str, str]]:
    try:
        base_url, api_key, api_secret = get_settings().require_frappe_credentials()
    except FrappeConfigurationError:
        raise
    return base_url, {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }


def _raise_upstream(response: httpx.Response) -> None:
    if response.is_success:
        return
    if response.status_code == httpx.codes.NOT_FOUND:
        raise FrappeApplicantNotFound(
            "The linked Frappe applicant record was not found."
        )
    if response.status_code == httpx.codes.UNAUTHORIZED:
        message = "Frappe HR rejected the configured service authentication."
    elif response.status_code == httpx.codes.FORBIDDEN:
        message = "The Frappe service account cannot access recruitment records."
    else:
        message = f"Frappe HR returned HTTP {response.status_code}."
    raise FrappeAIUnavailable(message)


def _response_record(payload: object) -> Mapping[str, object]:
    if not isinstance(payload, dict):
        raise FrappeAIUnavailable("Frappe returned an invalid application record.")
    record = payload.get("data")
    if not isinstance(record, Mapping):
        raise FrappeAIUnavailable("Frappe returned an invalid application record.")
    return record


async def get_application_material(
    applicant_id: str,
    expected_job_id: str,
    *,
    resume_file_url: str | None = None,
) -> FrappeApplicationMaterial:
    base_url, headers = _credentials()
    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(
                connect=20.0,
                read=1800.0,
                write=20.0,
                pool=20.0,
            ),
        ) as client:
            response = await client.get(
                f"/api/resource/Job Applicant/{quote(applicant_id, safe='')}",
                params={
                    "fields":                     '["name","applicant_name","email_id","phone_number",'
                    '"job_title","resume_attachment"]'
                },
            )
            _raise_upstream(response)
            record = _response_record(response.json())
            if record.get("name") != applicant_id:
                raise FrappeAIUnavailable(
                    "The application is not linked to the expected job opening."
                )
            actual_job_id = record.get("job_title")
            if resume_file_url is None and actual_job_id != expected_job_id:
                if not isinstance(actual_job_id, str) or not actual_job_id.strip():
                    raise FrappeAIUnavailable(
                        "Frappe did not return the applicant job opening."
                    )
                raise FrappeApplicationJobMismatch(actual_job_id.strip())
            resume_url = resume_file_url or record.get("resume_attachment")
            if not isinstance(resume_url, str) or not resume_url.startswith(
                "/private/files/"
            ):
                raise FrappeAIUnavailable(
                    "Frappe did not return a private resume attachment."
                )

            file_response = await client.get(
                "/api/resource/File",
                params={
                    "fields": json.dumps(
                        [
                            "name",
                            "file_name",
                            "file_url",
                            "is_private",
                            "attached_to_doctype",
                            "attached_to_name",
                        ]
                    ),
                    "filters": json.dumps(
                        [
                            ["attached_to_doctype", "=", "Job Applicant"],
                            ["attached_to_name", "=", applicant_id],
                            ["file_url", "=", resume_url],
                        ]
                    ),
                    "limit_page_length": "1",
                },
            )
            _raise_upstream(file_response)
            file_payload = file_response.json()
            files = (
                file_payload.get("data")
                if isinstance(file_payload, dict)
                else None
            )
            file_record = (
                files[0]
                if isinstance(files, list)
                and files
                and isinstance(files[0], Mapping)
                else None
            )
            is_private = (
                file_record.get("is_private")
                if isinstance(file_record, Mapping)
                else None
            )
            if (
                not isinstance(file_record, Mapping)
                or file_record.get("file_url") != resume_url
                or is_private not in (True, 1, "1")
                or file_record.get("attached_to_doctype") != "Job Applicant"
                or file_record.get("attached_to_name") != applicant_id
            ):
                raise FrappeAIUnavailable(
                    "Frappe did not return a private resume attached to this applicant."
                )

            parsed_base = urlsplit(base_url)
            parsed_resume = urlsplit(resume_url)
            if (
                parsed_resume.scheme
                or parsed_resume.netloc
                or parsed_resume.query
                or parsed_resume.fragment
                or ".." in parsed_resume.path.split("/")
            ):
                raise FrappeAIUnavailable(
                    "Frappe returned an invalid private resume path."
                )
            resume_response = await client.get(resume_url)
            _raise_upstream(resume_response)
            content = resume_response.content
            if not content or len(content) > MAX_RESUME_SIZE:
                raise FrappeAIUnavailable(
                    "The private resume is empty or exceeds the supported size."
                )

            filename = file_record.get("file_name")
            if not isinstance(filename, str) or not filename.strip():
                filename = resume_url.rsplit("/", 1)[-1]
            if not filename or not parsed_base.hostname:
                raise FrappeAIUnavailable("Frappe returned an invalid resume path.")
            name = record.get("applicant_name")
            email = record.get("email_id")
            phone = record.get("phone_number")
            if not isinstance(name, str) or not name.strip():
                name = "Candidate"
            if (
                not isinstance(email, str)
                or not email.strip()
                or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip())
            ):
                raise FrappeAIUnavailable(
                    "Frappe did not return a valid applicant email address."
                )
            return FrappeApplicationMaterial(
                applicant_id=applicant_id,
                applicant_name=name.strip(),
                email=email.strip(),
                phone=phone.strip() if isinstance(phone, str) else "",
                job_id=expected_job_id,
                resume_filename=filename,
                resume_content=content,
                frappe_job_id=(
                    actual_job_id if isinstance(actual_job_id, str) else None
                ),
            )
    except FrappeConfigurationError:
        raise
    except FrappeAIUnavailable:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeAIUnavailable(
            "Could not retrieve the private application resume from Frappe."
        ) from None


async def get_applicant_summary(applicant_id: str) -> dict[str, str]:
    base_url, headers = _credentials()
    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(10.0),
        ) as client:
            response = await client.get(
                f"/api/resource/Job Applicant/{quote(applicant_id, safe='')}",
                params={
                    "fields": (
                        '["name","applicant_name","email_id","phone_number","status",'
                        '"resume_attachment","custom_application_status",'
                        '"custom_application_date","cover_letter","creation",'
                        '"job_title"]'
                    )
                },
            )
            _raise_upstream(response)
            record = _response_record(response.json())
    except FrappeConfigurationError:
        raise
    except FrappeAIUnavailable:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeAIUnavailable(
            "Could not retrieve the candidate details from Frappe."
        ) from None

    name = record.get("applicant_name")
    email = record.get("email_id")
    if not isinstance(name, str) or not name.strip():
        name = "Candidate name unavailable"
    if (
        not isinstance(email, str)
        or not email.strip()
        or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip())
    ):
        raise FrappeApplicantDataInvalid(
            "Frappe did not return a valid applicant email address."
        )
    phone = record.get("phone_number")
    resume = record.get("resume_attachment")
    application_status = record.get("custom_application_status")
    frappe_status = record.get("status")
    application_date = record.get("custom_application_date") or record.get("creation")
    job_id = record.get("job_title")
    cover_letter = record.get("cover_letter")
    return {
        "candidate_name": name.strip(),
        "email": email.strip(),
        "phone": phone.strip() if isinstance(phone, str) else "",
        "resume_attachment": resume.strip() if isinstance(resume, str) else "",
        "application_status": (
            application_status.strip() if isinstance(application_status, str) else ""
        ),
        "frappe_status": (
            frappe_status.strip() if isinstance(frappe_status, str) else ""
        ),
        "application_date": (
            application_date.isoformat()
            if hasattr(application_date, "isoformat")
            else str(application_date or "")
        ),
        "job_id": job_id.strip() if isinstance(job_id, str) else "",
        "cover_letter": cover_letter.strip() if isinstance(cover_letter, str) else "",
    }


async def send_interview_invitation(
    *,
    applicant_id: str,
    email: str,
    candidate_name: str,
    job_title: str,
    interview_url: str,
) -> SMTPDeliveryResult:
    from html import escape

    escaped_name = escape(candidate_name)
    escaped_job = escape(job_title)
    escaped_url = escape(interview_url, quote=True)
    content = (
        f"<p>Hello {escaped_name},</p>"
        f"<p>You are invited to complete a text-based interview for "
        f"<strong>{escaped_job}</strong>.</p>"
        f'<p><a href="{escaped_url}">Open your interview</a></p>'
        "<p>The interview link is private to you. AI-generated assessments "
        "are decision support and are reviewed by the hiring team.</p>"
    )
    return await _send_candidate_email(
        applicant_id=applicant_id,
        email=email,
        subject=f"AI-HRMS interview invitation: {job_title}",
        content=content,
    )


async def send_application_confirmation(
    *,
    applicant_id: str,
    email: str,
    candidate_name: str,
    job_title: str,
) -> SMTPDeliveryResult:
    from html import escape

    content = (
        f"<p>Hello {escape(candidate_name)},</p>"
        f"<p>Your application for <strong>{escape(job_title)}</strong> has "
        "been received successfully.</p>"
        "<p>The recruitment team will review your application and contact "
        "you about any next steps.</p>"
    )
    return await _send_candidate_email(
        applicant_id=applicant_id,
        email=email,
        subject=f"Application received: {job_title}",
        content=content,
    )


async def send_aptitude_invitation(
    *,
    applicant_id: str,
    email: str,
    candidate_name: str,
    job_title: str,
    exam_url: str,
    duration_minutes: int,
    mcq_question_count: int,
    coding_question_count: int,
    passing_percentage: int,
    resume_score: int,
    deadline: str,
) -> SMTPDeliveryResult:
    from html import escape

    escaped_url = escape(exam_url, quote=True)
    content = (
        f"<p>Dear {escape(candidate_name)},</p>"
        "<p>Congratulations!</p>"
        "<p>We are pleased to inform you that your resume has successfully "
        "passed our AI-powered resume screening process.</p>"
        f"<p>You have been shortlisted for the First Aptitude Round for the "
        f"position of <strong>{escape(job_title)}</strong>.</p>"
        f"<p>Your AI resume matching score is <strong>{resume_score}%</strong>.</p>"
        "<p>Your next step is to complete the Online Aptitude Assessment.</p>"
        "<p><strong>Assessment Details:</strong></p>"
        "<ul>"
        f"<li>Position: {escape(job_title)}</li>"
        f"<li>Candidate Name: {escape(candidate_name)}</li>"
        "<li>Assessment: First Aptitude Round</li>"
        f'<li>Assessment Link: <a href="{escaped_url}">{escaped_url}</a></li>'
        "</ul>"
        f'<p>Please click the link below to start your assessment:</p>'
        f'<p><a href="{escaped_url}">START APTITUDE TEST</a></p>'
        f"<p>Assessment duration: {duration_minutes} minutes. "
        f"The configured passing threshold is {passing_percentage}%.</p>"
        f"<p>Assessment deadline: {escape(deadline)}</p>"
        "<p>Best wishes,<br>HR Recruitment Team<br>AI-HRMS</p>"
    )
    return await _send_candidate_email(
        applicant_id=applicant_id,
        email=email,
        subject="Congratulations! You Are Shortlisted for the First Aptitude Round.",
        content=content,
    )


async def send_resume_rejection(
    *,
    applicant_id: str,
    email: str,
    candidate_name: str,
    job_title: str,
    resume_score: int,
) -> SMTPDeliveryResult:
    from html import escape

    content = (
        f"<p>Dear {escape(candidate_name)},</p>"
        f"<p>Thank you for applying for <strong>{escape(job_title)}</strong>.</p>"
        f"<p>After completing our AI-powered resume screening, your resume "
        f"matching score was <strong>{resume_score}%</strong>.</p>"
        "<p>Unfortunately, your application does not meet the current resume "
        "screening threshold for the First Aptitude Round.</p>"
        "<p>We appreciate your interest and wish you success in your future "
        "job search.</p>"
        "<p>Best wishes,<br>HR Recruitment Team<br>AI-HRMS</p>"
    )
    return await _send_candidate_email(
        applicant_id=applicant_id,
        email=email,
        subject=f"Application Update: Resume Screening - {job_title}",
        content=content,
    )


async def send_aptitude_result_notification(
    *,
    applicant_id: str,
    email: str,
    candidate_name: str,
    job_title: str,
    passed: bool,
    score: int,
    percentage: float,
) -> SMTPDeliveryResult:
    from html import escape

    if passed:
        message = (
            "You passed the aptitude assessment. The recruitment team will "
            "contact you about the next stage."
        )
        subject = f"Aptitude assessment passed: {job_title}"
    else:
        message = (
            "Your aptitude assessment result has been recorded for review by "
            "the recruitment team."
        )
        subject = f"Aptitude assessment result: {job_title}"
    content = (
        f"<p>Hello {escape(candidate_name)},</p>"
        f"<p>Your result for <strong>{escape(job_title)}</strong> is "
        f"{score} multiple-choice answers correct ({percentage:.2f}%).</p>"
        f"<p>{message}</p>"
    )
    return await _send_candidate_email(
        applicant_id=applicant_id,
        email=email,
        subject=subject,
        content=content,
    )


async def send_final_status_notification(
    *,
    applicant_id: str,
    email: str,
    candidate_name: str,
    job_title: str,
    decision: str,
) -> SMTPDeliveryResult:
    from html import escape

    content = (
        f"<p>Hello {escape(candidate_name)},</p>"
        f"<p>The hiring team has updated your application for "
        f"<strong>{escape(job_title)}</strong>.</p>"
        f"<p>Current status: <strong>{escape(decision.title())}</strong>.</p>"
    )
    return await _send_candidate_email(
        applicant_id=applicant_id,
        email=email,
        subject=f"Application status update: {job_title}",
        content=content,
    )


async def _send_candidate_email(
    *,
    applicant_id: str,
    email: str,
    subject: str,
    content: str,
) -> SMTPDeliveryResult:
    try:
        result = await send_smtp_email(
            recipient=email,
            subject=subject,
            text_content=content,
            html_content=content,
        )
        return result
    except SMTPConfigurationError as error:
        raise FrappeConfigurationError(
            "SMTP integration is not configured."
        ) from error
    except SMTPDeliveryError as error:
        raise FrappeEmailDeliveryError(
            str(error),
            provider_reference=error.provider_reference,
            confirmed_not_delivered=error.confirmed_not_delivered,
            provider_response=error.provider_response,
        ) from error


async def get_candidate_email_delivery_status(reference: str) -> str:
    if reference.startswith(SMTP_REFERENCE_PREFIX):
        return "Sent"
    base_url, headers = _credentials()
    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(20.0),
        ) as client:
            response = await client.get(
                f"/api/resource/Communication/{quote(reference, safe='')}",
                params={"fields": '["name","delivery_status"]'},
            )
            _raise_upstream(response)
            communication = _response_record(response.json())
    except FrappeConfigurationError:
        raise
    except FrappeAIUnavailable:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeAIUnavailable(
            "Frappe email delivery status could not be retrieved."
        ) from None

    delivery_status = communication.get("delivery_status")
    if not isinstance(delivery_status, str) or not delivery_status:
        raise FrappeAIUnavailable(
            "Frappe returned an invalid email delivery status."
        )
    return delivery_status


def remove_personal_details(
    text: str,
    *,
    candidate_name: str,
    candidate_email: str,
) -> str:
    sanitized = text
    for value in (candidate_name, candidate_email):
        if value.strip():
            sanitized = re.sub(
                re.escape(value.strip()),
                "[REDACTED]",
                sanitized,
                flags=re.IGNORECASE,
            )
    sanitized = re.sub(
        r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b",
        "[REDACTED]",
        sanitized,
        flags=re.IGNORECASE,
    )

    def redact_phone(match: re.Match[str]) -> str:
        digits = re.sub(r"\D", "", match.group())
        return "[REDACTED]" if 10 <= len(digits) <= 15 else match.group()

    sanitized = re.sub(
        r"(?<!\w)\+?\d[\d\s().-]{8,}\d(?!\w)",
        redact_phone,
        sanitized,
    )
    sanitized = re.sub(
        r"(?im)^\s*(date of birth|birth date|dob|age|gender|gender identity|"
        r"pronouns|sex|marital status|religion|race|ethnicity|nationality|"
        r"national origin|disability|phone|mobile|address)\s*[:\-].*$",
        "",
        sanitized,
    )
    return sanitized[:50000]
