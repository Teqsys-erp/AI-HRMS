import asyncio
import hashlib
import html
import io
import json
import logging
import re
import zipfile
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Literal, TypeGuard
from urllib.parse import quote
from weakref import WeakValueDictionary

import httpx

from app.config import FrappeConfigurationError, get_settings
from app.schemas.public_application import PublicApplicationRequest
from app.services.frappe_status import (
    FrontendCandidateApplicationStatus,
    is_frontend_candidate_status,
    map_frappe_status_to_frontend,
    map_frontend_status_to_frappe,
)

MAX_RESUME_SIZE = 200 * 1024 * 1024
MAX_APPLICATION_BODY_SIZE = MAX_RESUME_SIZE + 1024 * 1024
CONSENT_VERSION = "1"
CandidateApplicationStatus = FrontendCandidateApplicationStatus
logger = logging.getLogger(__name__)
_application_locks: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()
_application_locks_guard = asyncio.Lock()


class FrappeApplicationsUnavailable(Exception):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


class DuplicateApplication(Exception):
    def __init__(
        self,
        message: str = (
            "An application for this job already exists. "
            "Please use the application already on file."
        ),
    ) -> None:
        super().__init__(message)


@dataclass(frozen=True)
class ApplicationSubmissionResult:
    created: bool
    applicant_id: str
    resume_file_url: str | None = None
    application_created: bool | None = None


@asynccontextmanager
async def _lock_application(identity: str) -> AsyncIterator[None]:
    async with _application_locks_guard:
        lock = _application_locks.get(identity)
        if lock is None:
            lock = asyncio.Lock()
            _application_locks[identity] = lock

    async with lock:
        yield


def _safe_error_detail(
    response: httpx.Response,
    sensitive_values: tuple[str, ...],
    *,
    include_body: bool,
) -> tuple[str | None, str]:
    try:
        payload = response.json()
    except ValueError:
        payload = None

    if not isinstance(payload, dict):
        if not include_body:
            return None, "Frappe response body omitted."

        content_type = response.headers.get("content-type", "").lower()
        if not (
            content_type.startswith("text/")
            or "json" in content_type
            or "xml" in content_type
        ):
            return (
                None,
                f"Non-text Frappe error body omitted ({len(response.content)} bytes).",
            )

        raw_body = response.content[-8192:]
        try:
            detail = raw_body.decode(response.encoding or "utf-8", errors="replace")
        except LookupError:
            detail = raw_body.decode("utf-8", errors="replace")
        detail = re.sub(
            r"(?is)<(?:script|style)\b[^>]*>.*?</(?:script|style)\s*>",
            " ",
            detail,
        )
        detail = html.unescape(re.sub(r"<[^>]*>", " ", detail))
        detail = re.sub(r"\s+", " ", detail).strip()
        exception_match = re.search(
            r"\b([A-Za-z][A-Za-z0-9_.]*(?:Error|Exception)):\s*",
            detail,
        )
        exception_type = exception_match.group(1) if exception_match else None
        if exception_match:
            detail = detail[exception_match.start() :][:500]
        for value in sensitive_values:
            if value:
                detail = re.sub(
                    re.escape(value),
                    "[redacted]",
                    detail,
                    flags=re.IGNORECASE,
                )
        detail = re.sub(
            r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}",
            "[redacted email]",
            detail,
        )
        detail = re.sub(
            r"(?<!\w)\+?\d[\d\s().-]{6,}\d(?!\w)",
            "[redacted phone]",
            detail,
        )
        detail = re.sub(
            r"(?i)\b(?:token|bearer)\s+[^\s,;]+",
            "[redacted credential]",
            detail,
        )
        return exception_type, detail[:500] or "Frappe returned a non-JSON error."

    if not include_body:
        exception_type = payload.get("exc_type")
        if not isinstance(exception_type, str) or not re.fullmatch(
            r"[A-Za-z][A-Za-z0-9_.]{0,100}", exception_type
        ):
            exception_type = None
        return exception_type, "Frappe response body omitted for file-upload privacy."

    exception_type = payload.get("exc_type")
    if not isinstance(exception_type, str) or not re.fullmatch(
        r"[A-Za-z][A-Za-z0-9_.]{0,100}", exception_type
    ):
        exception_type = None

    details: list[str] = []
    message = payload.get("message")
    if isinstance(message, str):
        details.append(message)

    server_messages = payload.get("_server_messages")
    if isinstance(server_messages, str):
        try:
            server_messages = json.loads(server_messages)
        except ValueError:
            server_messages = []
    if isinstance(server_messages, list):
        details.extend(
            item["message"]
            for item in server_messages
            if isinstance(item, dict) and isinstance(item.get("message"), str)
        )

    exception = payload.get("exception")
    if isinstance(exception, str):
        final_line = next(
            (line.strip() for line in reversed(exception.splitlines()) if line.strip()),
            "",
        )
        if final_line:
            details.append(final_line.rsplit(": ", 1)[-1])

    detail = next((item.strip() for item in details if item.strip()), "")
    detail = re.sub(r"<[^>]*>", " ", detail)
    detail = re.sub(r"\s+", " ", detail).strip()
    for value in sensitive_values:
        if value:
            detail = re.sub(re.escape(value), "[redacted]", detail, flags=re.IGNORECASE)
    detail = re.sub(
        r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}",
        "[redacted email]",
        detail,
    )
    detail = re.sub(
        r"(?<!\w)\+?\d[\d\s().-]{6,}\d(?!\w)",
        "[redacted phone]",
        detail,
    )
    detail = re.sub(
        r"(?i)\b(?:token|bearer)\s+[^\s,;]+",
        "[redacted credential]",
        detail,
    )
    detail = detail[:300] or "Frappe returned an error without a safe detail."
    return exception_type, detail


def validate_resume(filename: str, content: bytes) -> tuple[str, str]:
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", filename.replace("\\", "/").split("/")[-1])
    extension = safe_name.rsplit(".", 1)[-1].lower() if "." in safe_name else ""
    if not safe_name or extension not in {"pdf", "doc", "docx"}:
        raise ValueError("Upload a PDF, DOC, or DOCX resume.")
    if not content or len(content) > MAX_RESUME_SIZE:
        raise ValueError("Resume must be between 1 byte and 200 MB.")

    if extension == "pdf":
        valid_content = content.startswith(b"%PDF-")
        mime_type = "application/pdf"
    elif extension == "doc":
        valid_content = content.startswith(bytes.fromhex("D0CF11E0A1B11AE1"))
        mime_type = "application/msword"
    else:
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                valid_content = (
                    content.startswith(b"PK\x03\x04")
                    and "word/document.xml" in archive.namelist()
                )
        except zipfile.BadZipFile:
            valid_content = False
        mime_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

    if not valid_content:
        raise ValueError("The uploaded file does not match its file type.")
    return safe_name, mime_type


def normalize_indian_phone(value: str) -> str:
    digits = re.sub(r"\D", "", value.strip())
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) != 10:
        raise ValueError("Frappe requires a valid 10-digit phone number.")
    return digits


def _records(payload: Any) -> list[Mapping[str, Any]]:
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise FrappeApplicationsUnavailable("Unexpected Frappe response.")
    return [record for record in payload["data"] if isinstance(record, Mapping)]


def _raise_for_frappe_status(
    response: httpx.Response,
    *,
    sensitive_values: tuple[str, ...] = (),
    include_body: bool = True,
) -> None:
    if response.is_success:
        return

    exception_type, safe_detail = _safe_error_detail(
        response,
        sensitive_values,
        include_body=include_body,
    )
    content_type = response.headers.get("content-type", "unknown")[:120]
    logger.warning(
        "Frappe application request failed "
        "(HTTP %s, content_type=%s, body_bytes=%s, exception=%s): %s",
        response.status_code,
        content_type,
        len(response.content),
        exception_type or "unknown",
        safe_detail,
    )
    content_type = response.headers.get("content-type", "").lower()
    public_detail = (
        f"{exception_type}: {safe_detail}"
        if exception_type
        else safe_detail
        if "json" in content_type
        else "Frappe returned a non-JSON error response."
    )

    if response.status_code == 401:
        message = "Frappe HR rejected the application service authentication."
        status_code = 503
    elif response.status_code == 403:
        message = "The application service does not have permission to save candidate records."
        status_code = 403
    elif response.status_code in {400, 409, 422}:
        message = f"Frappe HR rejected the application data (HTTP {response.status_code}): {public_detail}"
        status_code = 422
    elif 400 <= response.status_code < 500:
        message = f"Frappe HR rejected the application data (HTTP {response.status_code}): {public_detail}"
        status_code = response.status_code
    else:
        message = f"Frappe HR could not save the application (HTTP {response.status_code}): {public_detail}"
        status_code = 502
    raise FrappeApplicationsUnavailable(message, status_code)


async def _find_applications(
    client: httpx.AsyncClient,
    filters: list[list[str]],
    sensitive_values: tuple[str, ...],
) -> list[Mapping[str, Any]]:
    response = await client.get(
        "/api/resource/Job Applicant",
        params={
            "fields": json.dumps(
                [
                    "name",
                    "email_id",
                    "job_title",
                    "resume_attachment",
                    "phone_number",
                ]
            ),
            "filters": json.dumps(filters),
            "limit_page_length": "2",
        },
    )
    _raise_for_frappe_status(response, sensitive_values=sensitive_values)
    return _records(response.json())


async def _find_attached_files(
    client: httpx.AsyncClient,
    applicant_name: str,
    sensitive_values: tuple[str, ...],
) -> list[Mapping[str, Any]]:
    response = await client.get(
        "/api/resource/File",
        params={
            "fields": json.dumps(["name", "file_url"]),
            "filters": json.dumps([
                ["attached_to_doctype", "=", "Job Applicant"],
                ["attached_to_name", "=", applicant_name],
            ]),
            "limit_page_length": "1",
        },
    )
    _raise_for_frappe_status(response, sensitive_values=sensitive_values)
    return _records(response.json())


async def _find_application_resume(
    client: httpx.AsyncClient,
    applicant_name: str,
    filename: str,
    sensitive_values: tuple[str, ...],
) -> str | None:
    response = await client.get(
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
                    ["attached_to_name", "=", applicant_name],
                    ["file_name", "=", filename],
                ]
            ),
            "limit_page_length": "1",
        },
    )
    _raise_for_frappe_status(response, sensitive_values=sensitive_values)
    records = _records(response.json())
    if not records:
        return None
    record = records[0]
    file_url = record.get("file_url")
    if (
        not isinstance(file_url, str)
        or not file_url.startswith("/private/files/")
        or record.get("is_private") not in (True, 1, "1")
        or record.get("attached_to_doctype") != "Job Applicant"
        or record.get("attached_to_name") != applicant_name
    ):
        raise FrappeApplicationsUnavailable(
            "Frappe returned an invalid private resume attachment."
        )
    return file_url


async def _attach_resume(
    client: httpx.AsyncClient,
    applicant_name: str,
    filename: str,
    mime_type: str,
    content: bytes,
    sensitive_values: tuple[str, ...],
    *,
    update_applicant_field: bool,
) -> str:
    form_data = {
        "doctype": "Job Applicant",
        "docname": applicant_name,
        "is_private": "1",
    }
    if update_applicant_field:
        form_data["fieldname"] = "resume_attachment"
    response = await client.post(
        "/api/method/upload_file",
        data=form_data,
        files={"file": (filename, content, mime_type)},
        timeout=httpx.Timeout(connect=20.0, read=1800.0, write=1800.0, pool=20.0),
    )
    _raise_for_frappe_status(
        response,
        sensitive_values=sensitive_values,
        include_body=True,
    )

    try:
        payload = response.json()
    except ValueError as error:
        _, detail = _safe_error_detail(
            response,
            sensitive_values,
            include_body=True,
        )
        raise FrappeApplicationsUnavailable(
            f"Frappe returned an invalid resume-upload response: {detail}"
        ) from error
    message = payload.get("message") if isinstance(payload, dict) else None
    file_name = message.get("name") if isinstance(message, dict) else None
    file_url = message.get("file_url") if isinstance(message, dict) else None
    if not isinstance(file_name, str) or not file_name or not isinstance(file_url, str):
        raise FrappeApplicationsUnavailable("Frappe did not confirm the private resume upload.")

    metadata_response = await client.get(
        f"/api/resource/File/{quote(file_name, safe='')}",
        params={
            "fields": json.dumps(
                [
                    "name",
                    "file_url",
                    "is_private",
                    "attached_to_doctype",
                    "attached_to_name",
                ]
            )
        },
    )
    _raise_for_frappe_status(
        metadata_response,
        sensitive_values=sensitive_values,
    )
    metadata_payload = metadata_response.json()
    file_data = (
        metadata_payload.get("data")
        if isinstance(metadata_payload, dict)
        else None
    )
    is_private = (
        file_data.get("is_private")
        if isinstance(file_data, dict)
        else None
    )
    if (
        not isinstance(file_data, dict)
        or file_data.get("file_url") != file_url
        or is_private not in (True, 1, "1")
        or file_data.get("attached_to_doctype") != "Job Applicant"
        or file_data.get("attached_to_name") != applicant_name
    ):
        raise FrappeApplicationsUnavailable(
            "Frappe did not confirm a private resume file linked to the applicant."
        )

    if update_applicant_field:
        update_response = await client.put(
            f"/api/resource/Job Applicant/{quote(applicant_name, safe='')}",
            json={"resume_attachment": file_url},
        )
        _raise_for_frappe_status(
            update_response,
            sensitive_values=sensitive_values,
        )
        updated = update_response.json()
        updated_data = updated.get("data") if isinstance(updated, dict) else None
        if (
            not isinstance(updated_data, dict)
            or updated_data.get("resume_attachment") != file_url
        ):
            raise FrappeApplicationsUnavailable(
                "Frappe uploaded the resume but did not link it to the applicant record."
            )
    return file_url


async def submit_public_application(
    *,
    job_id: str,
    application: PublicApplicationRequest,
    filename: str,
    mime_type: str,
    resume_content: bytes,
    source: Literal["Website Listing", "Walk In"] = "Website Listing",
) -> ApplicationSubmissionResult:
    try:
        base_url, api_key, api_secret = get_settings().require_frappe_credentials()
    except FrappeConfigurationError:
        raise

    sensitive_values = (
        api_key,
        api_secret,
        *(
            value
            for value in application.model_dump(mode="json").values()
            if isinstance(value, str) and value
        ),
        filename,
    )
    headers = {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }

    try:
        normalized_phone = normalize_indian_phone(application.mobile)
        identity = hashlib.sha256(
            f"{application.email.strip().casefold()}\0{normalized_phone}".encode("utf-8")
        ).hexdigest()
        async with _lock_application(identity):
            async with httpx.AsyncClient(
                base_url=base_url,
                headers=headers,
                timeout=httpx.Timeout(60.0),
            ) as client:
                email_matches = await _find_applications(
                    client,
                    [["email_id", "=", application.email]],
                    sensitive_values,
                )
                phone_matches = await _find_applications(
                    client,
                    [["phone_number", "=", normalized_phone]],
                    sensitive_values,
                )

                candidate_matches = (*email_matches, *phone_matches)
                if len(email_matches) > 1 or len(phone_matches) > 1:
                    raise DuplicateApplication(
                        "The submitted contact details match multiple candidate "
                        "profiles. Please contact the recruitment team."
                    )
                if any(
                    not isinstance(record.get("name"), str) or not record.get("name")
                    for record in candidate_matches
                ):
                    raise FrappeApplicationsUnavailable(
                        "Frappe returned an invalid existing candidate record."
                    )

                matched_names = {
                    record["name"] for record in candidate_matches
                }
                if len(matched_names) > 1:
                    raise DuplicateApplication(
                        "The submitted contact details match different candidate "
                        "profiles. Please contact the recruitment team."
                    )

                existing_matches = email_matches or phone_matches
                if existing_matches:
                    existing = existing_matches[0]
                    applicant_name = existing.get("name")
                    if not isinstance(applicant_name, str) or not applicant_name:
                        raise FrappeApplicationsUnavailable(
                            "Frappe returned an invalid existing candidate record."
                        )

                    existing_email = existing.get("email_id")
                    existing_phone = existing.get("phone_number")
                    try:
                        existing_phone = normalize_indian_phone(
                            existing_phone if isinstance(existing_phone, str) else ""
                        )
                    except ValueError:
                        existing_phone = None

                    if (
                        not isinstance(existing_email, str)
                        or existing_email.strip().casefold()
                        != application.email.strip().casefold()
                        or existing_phone != normalized_phone
                    ):
                        raise DuplicateApplication(
                            "The submitted contact details conflict with an existing "
                            "candidate profile. Please contact the recruitment team."
                        )

                    filename_digest = hashlib.sha256(
                        f"{applicant_name}\0{job_id}".encode("utf-8")
                    ).hexdigest()[:16]
                    application_filename = (
                        f"application-{filename_digest}-{filename}"
                    )[:200]
                    saved_resume = await _find_application_resume(
                        client,
                        applicant_name,
                        application_filename,
                        sensitive_values,
                    )
                    application_exists = (
                        saved_resume is not None
                        or existing.get("job_title") == job_id
                    )
                    if saved_resume is None and existing.get("job_title") == job_id:
                        existing_resume = existing.get("resume_attachment")
                        if (
                            isinstance(existing_resume, str)
                            and existing_resume.startswith("/private/files/")
                        ):
                            attached_files = await _find_attached_files(
                                client,
                                applicant_name,
                                sensitive_values,
                            )
                            if any(
                                item.get("file_url") == existing_resume
                                for item in attached_files
                            ):
                                saved_resume = existing_resume
                    if saved_resume is None:
                        saved_resume = await _attach_resume(
                            client,
                            applicant_name,
                            application_filename,
                            mime_type,
                            resume_content,
                            sensitive_values,
                            update_applicant_field=False,
                        )
                    return ApplicationSubmissionResult(
                        created=False,
                        applicant_id=applicant_name,
                        resume_file_url=saved_resume,
                        application_created=not application_exists,
                    )

                cover_letter = application.cover_letter.strip()
                consent_note = (
                    "Candidate consented to data processing and AI-assisted "
                    f"assessment (policy v{CONSENT_VERSION}) at "
                    f"{datetime.now(timezone.utc).isoformat()}."
                )
                links = [
                    f"{label}: {value}"
                    for label, value in (
                        ("LinkedIn", application.linkedin_url),
                        ("Portfolio", application.portfolio_url),
                    )
                    if value
                ]
                notes = "\n".join([consent_note, *links])
                cover_letter = f"{cover_letter}\n\n{notes}".strip()
                record: dict[str, Any] = {
                    "applicant_name": application.full_name,
                    "email_id": application.email,
                    "phone_number": normalized_phone,
                    "custom_mobile_number_1": normalized_phone,
                    "job_title": job_id,
                    "source": source,
                    "status": "Open",
                    "cover_letter": cover_letter,
                    "custom_first_name": application.full_name.strip().split()[0],
                    "custom_last_name": (
                        " ".join(application.full_name.strip().split()[1:])
                        or application.full_name.strip().split()[0]
                    ),
                    "custom_gender": application.gender,
                    "custom_marital_status": application.marital_status,
                    "custom_date_of_birth": application.date_of_birth.isoformat(),
                    "custom_application_status": "Applied",
                    "custom_application_date": datetime.now(timezone.utc).date().isoformat(),
                }
                optional_fields: dict[str, Any] = {
                    "custom_mobile_number_2": (
                        normalize_indian_phone(application.alternate_phone_number)
                        if application.alternate_phone_number
                        else ""
                    ),
                    "custom_qualification": application.education,
                    "custom_experience_years": application.experience_years,
                    "custom_current_location": application.current_location,
                    "custom_skill": application.skills,
                }
                record.update({
                    field: value
                    for field, value in optional_fields.items()
                    if value not in (None, "")
                })

                create_response = await client.post(
                    "/api/resource/Job Applicant",
                    json=record,
                )
                _raise_for_frappe_status(
                    create_response,
                    sensitive_values=sensitive_values,
                )
                created = create_response.json()
                applicant_data = (
                    created.get("data") if isinstance(created, dict) else None
                )
                applicant_name = (
                    applicant_data.get("name")
                    if isinstance(applicant_data, dict)
                    else None
                )
                if not isinstance(applicant_name, str) or not applicant_name:
                    raise FrappeApplicationsUnavailable(
                        "Frappe did not confirm application creation."
                    )

                filename_digest = hashlib.sha256(
                    f"{applicant_name}\0{job_id}".encode("utf-8")
                ).hexdigest()[:16]
                application_filename = (
                    f"application-{filename_digest}-{filename}"
                )[:200]
                resume_file_url = await _attach_resume(
                    client,
                    applicant_name,
                    application_filename,
                    mime_type,
                    resume_content,
                    sensitive_values,
                    update_applicant_field=True,
                )
                return ApplicationSubmissionResult(
                    created=True,
                    applicant_id=applicant_name,
                    resume_file_url=resume_file_url,
                    application_created=True,
                )
    except FrappeConfigurationError:
        raise
    except ValueError as error:
        raise FrappeApplicationsUnavailable(str(error), 422) from None
    except httpx.HTTPError:
        raise FrappeApplicationsUnavailable(
            "Could not safely complete the candidate application."
        ) from None


async def _change_candidate_application_status(
    *,
    applicant_id: str,
    job_id: str,
    application_status: CandidateApplicationStatus | None,
    skip_round: bool = False,
) -> tuple[str, str]:
    try:
        base_url, api_key, api_secret = get_settings().require_frappe_credentials()
    except FrappeConfigurationError:
        raise

    sensitive_values = (api_key, api_secret, applicant_id, job_id)
    headers = {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }
    applicant_path = f"/api/resource/Job Applicant/{quote(applicant_id, safe='')}"

    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(30.0),
        ) as client:
            response = await client.get(
                applicant_path,
                params={
                    "fields": json.dumps(
                        ["name", "job_title", "status", "custom_application_status"]
                    )
                },
            )
            _raise_for_frappe_status(
                response,
                sensitive_values=sensitive_values,
            )
            payload = response.json()
            applicant_data = (
                payload.get("data") if isinstance(payload, dict) else None
            )
            if not isinstance(applicant_data, Mapping):
                raise FrappeApplicationsUnavailable(
                    "Frappe returned an invalid Job Applicant record."
                )
            if applicant_data.get("name") != applicant_id:
                raise FrappeApplicationsUnavailable(
                    "Frappe returned a different Job Applicant record."
                )
            if applicant_data.get("job_title") != job_id:
                raise FrappeApplicationsUnavailable(
                    "The candidate is not linked to the selected Job Opening.",
                    409,
                )

            current_status = applicant_data.get("custom_application_status")
            if not isinstance(current_status, str) or not current_status.strip():
                current_status = applicant_data.get("status")
            current_status = (
                current_status.strip()
                if isinstance(current_status, str)
                else ""
            )
            current_stage = map_frappe_status_to_frontend(current_status)
            if skip_round:
                if current_stage != application_status:
                    raise FrappeApplicationsUnavailable(
                        "The candidate's recruitment stage changed. Refresh the list and try again.",
                        409,
                    )
                if current_stage == "Applied":
                    next_status: CandidateApplicationStatus = "Shortlisted"
                elif current_stage == "Shortlisted":
                    next_status = "Interviewed"
                elif current_stage == "Interviewed":
                    next_status = "Offer"
                else:
                    raise FrappeApplicationsUnavailable(
                        "This candidate is not at a stage that can skip to another recruitment round.",
                        409,
                    )
            else:
                if application_status is None:
                    raise FrappeApplicationsUnavailable(
                        "A recruitment status is required.",
                        422,
                    )
                next_status = application_status

            try:
                frappe_next_status = map_frontend_status_to_frappe(next_status)
            except ValueError as error:
                raise FrappeApplicationsUnavailable(str(error), 422) from error

            update_response = await client.put(
                applicant_path,
                json={"custom_application_status": frappe_next_status},
            )
            _raise_for_frappe_status(
                update_response,
                sensitive_values=sensitive_values,
            )
            updated_payload = update_response.json()
            updated_data = (
                updated_payload.get("data")
                if isinstance(updated_payload, dict)
                else None
            )
            if (
                not isinstance(updated_data, Mapping)
                or updated_data.get("name") != applicant_id
                or updated_data.get("job_title") != job_id
                or updated_data.get("custom_application_status")
                != frappe_next_status
            ):
                raise FrappeApplicationsUnavailable(
                    "Frappe did not confirm the candidate status update."
                )
            return current_stage or current_status, next_status
    except FrappeConfigurationError:
        raise
    except FrappeApplicationsUnavailable:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeApplicationsUnavailable(
            "Could not confirm the candidate status update in Frappe."
        ) from None


async def update_candidate_application_status(
    *,
    applicant_id: str,
    job_id: str,
    application_status: CandidateApplicationStatus,
) -> str:
    _, saved_status = await _change_candidate_application_status(
        applicant_id=applicant_id,
        job_id=job_id,
        application_status=application_status,
    )
    return saved_status


async def skip_candidate_application_round(
    *,
    applicant_id: str,
    job_id: str,
    expected_status: CandidateApplicationStatus,
) -> tuple[CandidateApplicationStatus, CandidateApplicationStatus]:
    previous_status, next_status = await _change_candidate_application_status(
        applicant_id=applicant_id,
        job_id=job_id,
        application_status=expected_status,
        skip_round=True,
    )
    if not (
        is_frontend_candidate_status(previous_status)
        and is_frontend_candidate_status(next_status)
    ):
        raise FrappeApplicationsUnavailable(
            "Frappe returned an invalid recruitment stage after skipping a round."
        )
    return previous_status, next_status
