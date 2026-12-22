import asyncio
import io
import json
import unittest
import uuid
import zipfile
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.config import FrappeConfigurationError, Settings
from app.database import DatabaseUnavailable
from app.main import app
from app.schemas.public_application import PublicApplicationRequest
from app.schemas.public_job import PublicJobDetails
from app.services.frappe_applications import (
    DuplicateApplication,
    ApplicationSubmissionResult,
    FrappeApplicationsUnavailable,
    MAX_RESUME_SIZE,
    _raise_for_frappe_status,
    submit_public_application,
    update_candidate_application_status,
    validate_resume,
)
from app.services.frappe_jobs import (
    _details,
    _summary,
    filter_public_openings,
)


def job_record(
    *,
    name: str,
    publish: object,
    status: str,
) -> dict[str, object]:
    return {
        "name": name,
        "job_title": "Test-only opening",
        "company": "Test organization",
        "designation": "Specialist",
        "publish": publish,
        "status": status,
        "description": "Test-only description.",
        "private_field": "must not be serialized",
    }


class PublicJobVisibilityTests(unittest.TestCase):
    def test_only_published_open_records_are_visible(self) -> None:
        published_open = job_record(name="JOB-OPEN", publish=1, status="Open")
        records = [
            published_open,
            job_record(name="JOB-DRAFT", publish=0, status="Open"),
            job_record(name="JOB-CLOSED", publish=1, status="Closed"),
            job_record(name="JOB-UNPUBLISHED", publish=False, status="Open"),
        ]

        self.assertEqual(filter_public_openings(records), [published_open])

    def test_public_serializers_allowlist_fields(self) -> None:
        record = job_record(name="JOB-OPEN", publish=1, status="Open")

        summary = _summary(record)
        details = _details(record)

        self.assertIsNotNone(summary)
        self.assertNotIn("publish", summary.model_dump())
        self.assertNotIn("status", summary.model_dump())
        self.assertNotIn("private_field", details.model_dump())
        self.assertEqual(
            details.description,
            "Test-only description.",
        )

    def test_missing_optional_designation_does_not_hide_job(self) -> None:
        record = job_record(name="JOB-NO-DESIGNATION", publish=1, status="Open")
        record.pop("designation")

        job = _summary(record)

        self.assertIsNotNone(job)
        self.assertEqual(job.id, "JOB-NO-DESIGNATION")
        self.assertIsNone(job.designation)

    def test_empty_integration_credentials_are_rejected(self) -> None:
        settings = Settings(
            frappe_internal_url="http://localhost:8000",
            frappe_api_key=SecretStr(""),
            frappe_api_secret=SecretStr(""),
        )

        with self.assertRaises(FrappeConfigurationError):
            settings.require_frappe_credentials()

    def test_public_job_response_includes_verified_location_and_experience(self) -> None:
        record = job_record(name="JOB-OPEN", publish=1, status="Open")
        record["location"] = "Remote Branch"
        record["custom_min_experience"] = 2
        record["custom_max_experience"] = 5

        job = _summary(record)

        self.assertIsNotNone(job)
        self.assertEqual(job.location, "Remote Branch")
        self.assertEqual(job.experience, "2-5 years")


class PublicApplicationValidationTests(unittest.TestCase):
    def valid_application(self, **overrides: object) -> dict[str, object]:
        values: dict[str, object] = {
            "full_name": "Avery Candidate",
            "email": "avery@example.com",
            "mobile": "+1 555 555 0100",
            "date_of_birth": "1995-01-01",
            "gender": "Other",
            "marital_status": "Perfer not to say",
            "cover_letter": "I am interested in this role.",
            "consent": True,
        }
        values.update(overrides)
        return values

    def test_candidate_application_accepts_requested_fields_without_extra_pii(self) -> None:
        request = PublicApplicationRequest.model_validate(self.valid_application())

        self.assertEqual(request.email, "avery@example.com")
        self.assertEqual(request.cover_letter, "I am interested in this role.")
        self.assertEqual(str(request.date_of_birth), "1995-01-01")
        self.assertEqual(request.skills, "")

    def test_legacy_optional_application_fields_still_validate(self) -> None:
        request = PublicApplicationRequest.model_validate(
            self.valid_application(
                gender="Other",
                marital_status="Perfer not to say",
                education="Graduate",
                experience_years="2.5",
                current_location="Seattle",
                skills="Python, SQL",
                linkedin_url="https://www.linkedin.com/in/avery",
            )
        )

        self.assertEqual(request.experience_years, "2.5")
        self.assertEqual(request.current_location, "Seattle")

    def test_candidate_application_rejects_missing_consent_and_invalid_fields(self) -> None:
        with self.assertRaises(ValidationError):
            PublicApplicationRequest.model_validate(
                self.valid_application(consent=False, education="Unverified credential")
            )

    def test_resume_validation_checks_extension_signature_and_docx_content(self) -> None:
        self.assertEqual(
            validate_resume("resume.pdf", b"%PDF-1.7\n"),
            ("resume.pdf", "application/pdf"),
        )
        self.assertEqual(
            validate_resume("resume.doc", bytes.fromhex("D0CF11E0A1B11AE1")),
            ("resume.doc", "application/msword"),
        )
        docx = io.BytesIO()
        with zipfile.ZipFile(docx, "w") as archive:
            archive.writestr("word/document.xml", "<document/>")
        name, mime_type = validate_resume("resume.docx", docx.getvalue())
        self.assertEqual(name, "resume.docx")
        self.assertEqual(
            mime_type,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )

    def test_resume_validation_rejects_mismatched_and_oversized_files(self) -> None:
        with self.assertRaises(ValueError):
            validate_resume("resume.pdf", b"not a PDF")
        with self.assertRaises(ValueError):
            validate_resume("resume.exe", b"MZ")
        with self.assertRaises(ValueError):
            validate_resume("resume.pdf", b"%PDF-" + b"0" * MAX_RESUME_SIZE)


class FakeFrappeApplicationClient:
    def __init__(
        self,
        *,
        duplicate_email_job: bool = False,
        duplicate_phone_job: bool = False,
        existing_candidate_other_job: bool = False,
        upload_failure_once: bool = False,
        upload_disconnect_once: bool = False,
        create_disconnect_once: bool = False,
        create_failure_once: bool = False,
    ) -> None:
        self.duplicate_email_job = duplicate_email_job
        self.duplicate_phone_job = duplicate_phone_job
        self.existing_candidate_other_job = existing_candidate_other_job
        self.upload_failure_once = upload_failure_once
        self.upload_disconnect_once = upload_disconnect_once
        self.create_disconnect_once = create_disconnect_once
        self.create_failure_once = create_failure_once
        self.created_record: dict[str, object] | None = None
        self.upload_data: dict[str, str] | None = None
        self.resume_attached = False
        self.upload_filename: str | None = None
        self.upload_docname: str | None = None
        self.get_count = 0
        self.get_params: list[dict[str, str]] = []

    async def __aenter__(self) -> "FakeFrappeApplicationClient":
        return self

    async def __aexit__(self, *_: object) -> None:
        return None

    @staticmethod
    def _response(method: str, path: str, payload: dict[str, object]) -> httpx.Response:
        return httpx.Response(
            status_code=200,
            json=payload,
            request=httpx.Request(method, f"http://frappe.test{path}"),
        )

    async def get(self, path: str, *, params: dict[str, str]) -> httpx.Response:
        self.get_count += 1
        self.get_params.append(params)
        if path.startswith("/api/resource/File/"):
            return self._response(
                "GET",
                path,
                {
                    "data": {
                        "name": "FILE-TEST",
                        "file_name": self.upload_filename or "resume.pdf",
                        "file_url": "/private/files/resume.pdf",
                        "is_private": 1,
                        "attached_to_doctype": "Job Applicant",
                        "attached_to_name": self.upload_docname or "APP-TEST",
                    }
                },
            )
        if path == "/api/resource/File":
            filters = json.loads(params["filters"])
            requested_filename = next(
                (value for field, _, value in filters if field == "file_name"),
                None,
            )
            if self.resume_attached and (
                requested_filename is None
                or requested_filename == self.upload_filename
            ):
                payload = {
                    "data": [
                        {
                            "name": "FILE-TEST",
                            "file_name": self.upload_filename or "resume.pdf",
                            "file_url": "/private/files/resume.pdf",
                            "is_private": 1,
                            "attached_to_doctype": "Job Applicant",
                            "attached_to_name": self.upload_docname or "APP-TEST",
                        }
                    ]
                }
            else:
                payload = {"data": []}
            return self._response("GET", path, payload)

        filters = json.loads(params["filters"])
        if self.duplicate_email_job:
            candidate = {
                "name": "APP-EXISTING",
                "email_id": "avery@example.com",
                "phone_number": "5555550100",
                "job_title": "JOB-TEST",
                "resume_attachment": "/private/files/existing.pdf",
            }
        elif self.duplicate_phone_job:
            candidate = {
                "name": "APP-PHONE",
                "email_id": "other@example.test",
                "phone_number": "5555550100",
                "job_title": "JOB-TEST",
                "resume_attachment": "/private/files/other.pdf",
            }
        elif self.existing_candidate_other_job:
            candidate = {
                "name": "APP-OTHER-JOB",
                "email_id": "avery@example.com",
                "phone_number": "5555550100",
                "job_title": "JOB-OTHER",
                "resume_attachment": "/private/files/existing.pdf",
            }
        elif self.created_record is not None:
            candidate = {
                "name": "APP-TEST",
                "email_id": self.created_record.get("email_id"),
                "phone_number": self.created_record.get("phone_number"),
                "job_title": self.created_record.get("job_title"),
                "resume_attachment": (
                    "/private/files/resume.pdf" if self.resume_attached else None
                ),
            }
        else:
            candidate = None

        matches = candidate is not None and all(
            candidate.get(field) == value for field, _, value in filters
        )
        payload = {"data": [candidate] if matches else []}
        return self._response("GET", path, payload)

    async def post(
        self,
        path: str,
        *,
        json: dict[str, object] | None = None,
        data: dict[str, str] | None = None,
        files: dict[str, tuple[str, bytes, str]] | None = None,
        timeout: object | None = None,
    ) -> httpx.Response:
        if path == "/api/resource/Job Applicant":
            if self.create_failure_once:
                self.create_failure_once = False
                return httpx.Response(
                    status_code=500,
                    json={
                        "exc_type": "ValidationError",
                        "message": (
                            "Create rejected for Avery Candidate "
                            "(avery@example.com, +1 555 555 0100)"
                        ),
                        "exception": "Traceback (most recent call last):\nSensitive traceback",
                    },
                    request=httpx.Request("POST", f"http://frappe.test{path}"),
                )
            self.created_record = json
            if self.create_disconnect_once:
                self.create_disconnect_once = False
                raise httpx.ReadError(
                    "[Errno 32] Broken pipe",
                    request=httpx.Request("POST", f"http://frappe.test{path}"),
                )
            return self._response("POST", path, {"data": {"name": "APP-TEST"}})

        self.upload_data = data
        self.upload_filename = files["file"][0] if files else None
        self.upload_docname = data.get("docname") if data else None
        if self.upload_disconnect_once:
            self.upload_disconnect_once = False
            raise httpx.ReadError(
                "[Errno 32] Broken pipe",
                request=httpx.Request("POST", f"http://frappe.test{path}"),
            )
        if self.upload_failure_once:
            self.upload_failure_once = False
            return httpx.Response(
                status_code=500,
                json={
                    "exc_type": "ValidationError",
                    "message": "Resume upload failed.",
                },
                request=httpx.Request("POST", f"http://frappe.test{path}"),
            )
        self.resume_attached = True
        return self._response(
            "POST",
            path,
            {
                "message": {
                    "name": "FILE-TEST",
                    "file_url": "/private/files/resume.pdf",
                }
            },
        )

    async def put(
        self,
        path: str,
        *,
        json: dict[str, object],
    ) -> httpx.Response:
        if path != "/api/resource/Job Applicant/APP-TEST":
            raise AssertionError(f"Unexpected Frappe update path: {path}")
        return self._response(
            "PUT",
            path,
            {"data": {"name": "APP-TEST", **json}},
        )


class PublicApplicationServiceTests(unittest.IsolatedAsyncioTestCase):
    def _application(self, **overrides: object) -> PublicApplicationRequest:
        values: dict[str, object] = {
            "full_name": "Avery Candidate",
            "email": "avery@example.com",
            "mobile": "+1 555 555 0100",
            "date_of_birth": "1995-01-01",
            "gender": "Other",
            "marital_status": "Perfer not to say",
            "cover_letter": "Interested in this role.",
            "consent": True,
        }
        values.update(overrides)
        return PublicApplicationRequest.model_validate(values)

    def _settings_stub(self) -> object:
        return type(
            "SettingsStub",
            (),
            {
                "require_frappe_credentials": lambda _self: (
                    "http://frappe.test",
                    "test-key",
                    "test-secret",
                )
            },
        )()

    async def test_candidate_status_update_verifies_job_and_frappe_response(self) -> None:
        class StatusUpdateClient:
            def __init__(self) -> None:
                self.updated: dict[str, object] | None = None

            async def __aenter__(self) -> "StatusUpdateClient":
                return self

            async def __aexit__(self, *_: object) -> None:
                return None

            async def get(self, path: str, *, params: dict[str, str]) -> httpx.Response:
                if path != "/api/resource/Job Applicant/APP-STATUS":
                    raise AssertionError(f"Unexpected applicant lookup: {path}")
                return httpx.Response(
                    200,
                    json={
                        "data": {
                            "name": "APP-STATUS",
                            "job_title": "JOB-STATUS",
                            "custom_application_status": "Applied",
                        }
                    },
                    request=httpx.Request("GET", "http://frappe.test" + path),
                )

            async def put(
                self,
                path: str,
                *,
                json: dict[str, object],
            ) -> httpx.Response:
                self.updated = json
                return httpx.Response(
                    200,
                    json={
                        "data": {
                            "name": "APP-STATUS",
                            "job_title": "JOB-STATUS",
                            **json,
                        }
                    },
                    request=httpx.Request("PUT", "http://frappe.test" + path),
                )

        client = StatusUpdateClient()
        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            saved_status = await update_candidate_application_status(
                applicant_id="APP-STATUS",
                job_id="JOB-STATUS",
                application_status="Shortlisted",
            )

        self.assertEqual(saved_status, "Shortlisted")
        self.assertEqual(
            client.updated,
            {"custom_application_status": "Screening"},
        )

    async def test_application_creates_linked_record_and_private_resume(self) -> None:
        client = FakeFrappeApplicationClient()
        application = self._application()

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            created = await submit_public_application(
                job_id="JOB-TEST",
                application=application,
                filename="resume.pdf",
                mime_type="application/pdf",
                resume_content=b"%PDF-1.7\n",
            )

        self.assertTrue(created.created)
        self.assertEqual(created.applicant_id, "APP-TEST")
        self.assertIsNotNone(client.created_record)
        self.assertEqual(client.created_record["job_title"], "JOB-TEST")
        self.assertEqual(client.created_record["source"], "Website Listing")
        self.assertIn(
            "Interested in this role.",
            client.created_record["cover_letter"],
        )
        self.assertIn("Candidate consented", client.created_record["cover_letter"])
        self.assertEqual(client.created_record["status"], "Open")
        self.assertEqual(
            set(client.created_record),
            {
                "applicant_name",
                "email_id",
                "phone_number",
                "custom_mobile_number_1",
                "job_title",
                "source",
                "status",
                "cover_letter",
                "custom_first_name",
                "custom_last_name",
                "custom_gender",
                "custom_marital_status",
                "custom_date_of_birth",
                "custom_application_status",
                "custom_application_date",
            },
        )
        queried_fields = json.loads(client.get_params[0]["fields"])
        self.assertEqual(
            queried_fields,
            [
                "name",
                "email_id",
                "job_title",
                "resume_attachment",
                "phone_number",
            ],
        )
        self.assertFalse(any(field.startswith("custom_") for field in queried_fields))
        self.assertEqual(client.upload_data["is_private"], "1")
        self.assertEqual(client.upload_data["fieldname"], "resume_attachment")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            retry = await submit_public_application(
                job_id="JOB-TEST",
                application=application,
                filename="resume.pdf",
                mime_type="application/pdf",
                resume_content=b"%PDF-1.7\n",
            )
            self.assertFalse(retry.created)
            self.assertEqual(retry.applicant_id, "APP-TEST")

    async def test_application_reuses_existing_email_and_job_record(self) -> None:
        client = FakeFrappeApplicationClient(duplicate_email_job=True)
        application = self._application(cover_letter="")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            existing = await submit_public_application(
                job_id="JOB-TEST",
                application=application,
                filename="resume.pdf",
                mime_type="application/pdf",
                resume_content=b"%PDF-1.7\n",
            )

        self.assertFalse(existing.created)
        self.assertEqual(existing.applicant_id, "APP-EXISTING")
        self.assertIsNone(client.created_record)
        self.assertEqual(
            [json.loads(params["filters"]) for params in client.get_params],
            [
                [["email_id", "=", "avery@example.com"]],
                [["phone_number", "=", "5555550100"]],
            ],
        )

    async def test_application_blocks_existing_candidate_linked_to_another_job(self) -> None:
        client = FakeFrappeApplicationClient(existing_candidate_other_job=True)
        application = self._application(cover_letter="")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            with self.assertRaisesRegex(
                DuplicateApplication,
                "cannot link it to another job opening",
            ):
                await submit_public_application(
                    job_id="JOB-TEST",
                    application=application,
                    filename="resume.pdf",
                    mime_type="application/pdf",
                    resume_content=b"%PDF-1.7\n",
                )

        self.assertIsNone(client.created_record)
        self.assertEqual(len(client.get_params), 2)
        self.assertTrue(
            all(
                "job_title" not in {
                    field
                    for field, _, _ in json.loads(params["filters"])
                }
                for params in client.get_params
            )
        )

    async def test_application_rejects_duplicate_phone_and_job(self) -> None:
        client = FakeFrappeApplicationClient(duplicate_phone_job=True)
        application = self._application(cover_letter="")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            with self.assertRaises(DuplicateApplication):
                await submit_public_application(
                    job_id="JOB-TEST",
                    application=application,
                    filename="resume.pdf",
                    mime_type="application/pdf",
                    resume_content=b"%PDF-1.7\n",
                )

        self.assertIsNone(client.created_record)

    async def test_concurrent_matching_applications_create_only_one_record(self) -> None:
        client = FakeFrappeApplicationClient()
        application = self._application(cover_letter="")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            results = await asyncio.gather(
                *(
                    submit_public_application(
                        job_id="JOB-TEST",
                        application=application,
                        filename="resume.pdf",
                        mime_type="application/pdf",
                        resume_content=b"%PDF-1.7\n",
                    )
                    for _ in range(2)
                ),
                return_exceptions=True,
            )

        self.assertEqual(len(results), 2)
        self.assertTrue(
            all(isinstance(result, ApplicationSubmissionResult) for result in results)
        )
        self.assertEqual(
            sum(
                result.created is True
                for result in results
                if isinstance(result, ApplicationSubmissionResult)
            ),
            1,
        )
        self.assertEqual(
            sum(
                result.created is False
                for result in results
                if isinstance(result, ApplicationSubmissionResult)
            ),
            1,
        )

    async def test_retry_attaches_resume_after_initial_upload_failure(self) -> None:
        client = FakeFrappeApplicationClient(upload_failure_once=True)
        application = self._application(cover_letter="")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            with self.assertRaisesRegex(
                FrappeApplicationsUnavailable,
                "Frappe HR could not save the application",
            ):
                await submit_public_application(
                    job_id="JOB-TEST",
                    application=application,
                    filename="resume.pdf",
                    mime_type="application/pdf",
                    resume_content=b"%PDF-1.7\n",
                )

            retried = await submit_public_application(
                job_id="JOB-TEST",
                application=application,
                filename="resume.pdf",
                mime_type="application/pdf",
                resume_content=b"%PDF-1.7\n",
            )

        self.assertFalse(retried.created)
        self.assertEqual(retried.applicant_id, "APP-TEST")
        self.assertTrue(client.resume_attached)
        self.assertEqual(client.get_count, 6)

    async def test_broken_pipe_during_upload_leaves_created_record_for_retry(self) -> None:
        client = FakeFrappeApplicationClient(upload_disconnect_once=True)
        application = self._application(cover_letter="")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            with self.assertRaisesRegex(
                FrappeApplicationsUnavailable,
                "Could not safely complete the candidate application",
            ):
                await submit_public_application(
                    job_id="JOB-TEST",
                    application=application,
                    filename="resume.pdf",
                    mime_type="application/pdf",
                    resume_content=b"%PDF-1.7\n",
                )

            self.assertIsNotNone(client.created_record)
            self.assertFalse(client.resume_attached)

            retried = await submit_public_application(
                job_id="JOB-TEST",
                application=application,
                filename="resume.pdf",
                mime_type="application/pdf",
                resume_content=b"%PDF-1.7\n",
            )

        self.assertFalse(retried.created)
        self.assertEqual(retried.applicant_id, "APP-TEST")
        self.assertTrue(client.resume_attached)
        self.assertEqual(client.get_count, 6)

    async def test_lost_create_response_can_follow_record_creation(self) -> None:
        client = FakeFrappeApplicationClient(create_disconnect_once=True)
        application = self._application(cover_letter="")

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            with self.assertRaisesRegex(
                FrappeApplicationsUnavailable,
                "Could not safely complete the candidate application",
            ):
                await submit_public_application(
                    job_id="JOB-TEST",
                    application=application,
                    filename="resume.pdf",
                    mime_type="application/pdf",
                    resume_content=b"%PDF-1.7\n",
                )

            self.assertIsNotNone(client.created_record)
            self.assertFalse(client.resume_attached)

            retried = await submit_public_application(
                job_id="JOB-TEST",
                application=application,
                filename="resume.pdf",
                mime_type="application/pdf",
                resume_content=b"%PDF-1.7\n",
            )

        self.assertFalse(retried.created)
        self.assertEqual(retried.applicant_id, "APP-TEST")
        self.assertTrue(client.resume_attached)
        self.assertEqual(client.get_count, 6)

    async def test_optional_candidate_fields_are_saved_to_frappe(self) -> None:
        client = FakeFrappeApplicationClient()
        application = self._application(
            alternate_phone_number="+1 555 555 0199",
            date_of_birth="1994-05-10",
            gender="Other",
            marital_status="Single",
            education="Graduate",
            experience_years="2.5",
            current_location="Seattle",
            address="100 Candidate Street",
            skills="Python, SQL",
        )

        with (
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=self._settings_stub(),
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=client,
            ),
        ):
            await submit_public_application(
                job_id="JOB-TEST",
                application=application,
                filename="resume.pdf",
                mime_type="application/pdf",
                resume_content=b"%PDF-1.7\n",
            )

        self.assertEqual(
            {
                "alternate_phone_number": client.created_record.get("custom_mobile_number_2"),
                "date_of_birth": client.created_record.get("custom_date_of_birth"),
                "gender": client.created_record.get("custom_gender"),
                "marital_status": client.created_record.get("custom_marital_status"),
                "education": client.created_record.get("custom_qualification"),
                "experience_years": client.created_record.get("custom_experience_years"),
                "current_location": client.created_record.get("custom_current_location"),
                "address": "",
                "skills": client.created_record.get("custom_skill"),
            },
            {
                "alternate_phone_number": "5555550199",
                "date_of_birth": "1994-05-10",
                "gender": "Other",
                "marital_status": "Single",
                "education": "Graduate",
                "experience_years": "2.5",
                "current_location": "Seattle",
                "address": "",
                "skills": "Python, SQL",
            },
        )

    def test_frappe_errors_are_logged_with_details_but_pii_is_redacted(self) -> None:
        response = httpx.Response(
            status_code=500,
            json={
                "exc_type": "ValidationError",
                "message": (
                    "Unknown field custom_first_name for Avery Candidate "
                    "(avery@example.com, +1 555 555 0100)"
                ),
                "exception": "Traceback (most recent call last):\nSensitive traceback",
            },
            request=httpx.Request("POST", "http://frappe.test/api/resource/Job Applicant"),
        )

        with self.assertLogs(
            "app.services.frappe_applications",
            level="WARNING",
        ) as captured:
            with self.assertRaises(FrappeApplicationsUnavailable) as error:
                _raise_for_frappe_status(
                    response,
                    sensitive_values=(
                        "Avery Candidate",
                        "avery@example.com",
                        "+1 555 555 0100",
                        "test-key",
                        "test-secret",
                    ),
                )

        self.assertIn("custom_first_name", str(error.exception))
        logs = "\n".join(captured.output)
        self.assertIn("custom_first_name", logs)
        self.assertNotIn("Avery Candidate", logs)
        self.assertNotIn("avery@example.com", logs)
        self.assertNotIn("+1 555 555 0100", logs)
        self.assertNotIn("Sensitive traceback", logs)

    def test_non_json_error_logs_redacted_text_metadata_only(self) -> None:
        response = httpx.Response(
            status_code=500,
            text=(
                "<html><body>Upstream failure for Avery Candidate "
                "(avery@example.com, +1 555 555 0100); "
                "Authorization: token test-secret"
                "<script>private script data</script></body></html>"
            ),
            headers={"content-type": "text/html; charset=utf-8"},
            request=httpx.Request("POST", "http://frappe.test/api/resource/Job Applicant"),
        )

        with self.assertLogs(
            "app.services.frappe_applications",
            level="WARNING",
        ) as captured:
            with self.assertRaises(FrappeApplicationsUnavailable) as error:
                _raise_for_frappe_status(
                    response,
                    sensitive_values=(
                        "Avery Candidate",
                        "avery@example.com",
                        "+1 555 555 0100",
                        "test-secret",
                    ),
                )

        self.assertIn("Frappe HR could not save", str(error.exception))
        self.assertNotIn("Upstream failure", str(error.exception))
        logs = "\n".join(captured.output)
        self.assertIn("content_type=text/html; charset=utf-8", logs)
        self.assertIn("body_bytes=", logs)
        self.assertIn("Upstream failure", logs)
        self.assertNotIn("Avery Candidate", logs)
        self.assertNotIn("avery@example.com", logs)
        self.assertNotIn("+1 555 555 0100", logs)
        self.assertNotIn("test-secret", logs)
        self.assertNotIn("private script data", logs)

        upload_response = httpx.Response(
            status_code=500,
            text="RESUME CONTENT MUST NEVER BE LOGGED",
            headers={"content-type": "text/plain"},
            request=httpx.Request("POST", "http://frappe.test/api/method/upload_file"),
        )
        with self.assertLogs(
            "app.services.frappe_applications",
            level="WARNING",
        ) as upload_log:
            with self.assertRaises(FrappeApplicationsUnavailable):
                _raise_for_frappe_status(
                    upload_response,
                    include_body=False,
                )
        self.assertNotIn("RESUME CONTENT MUST NEVER BE LOGGED", "\n".join(upload_log.output))


class PublicApplicationRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def valid_fields(self) -> dict[str, str]:
        return {
            "full_name": "Avery Candidate",
            "email": "avery@example.com",
            "mobile": "+1 555 555 0100",
            "date_of_birth": "1995-01-01",
            "gender": "Other",
            "marital_status": "Perfer not to say",
            "cover_letter": "Interested in this role.",
            "consent": "true",
        }

    def test_application_submission_is_linked_and_does_not_expose_resume_url(self) -> None:
        job = PublicJobDetails(
            id="JOB-TEST",
            title="Test opening",
            company="Test organization",
        )
        key = str(uuid.uuid4())
        with (
            patch(
                "app.routes.public_jobs.get_public_job",
                new=AsyncMock(return_value=job),
            ),
            patch(
                "app.routes.public_jobs.submit_public_application",
                new=AsyncMock(
                    return_value=ApplicationSubmissionResult(
                        created=True,
                        applicant_id="APP-TEST",
                    )
                ),
            ) as submit,
            patch(
                "app.routes.public_jobs.database.queue_workflow",
                side_effect=DatabaseUnavailable("not configured"),
            ),
        ):
            response = self.client.post(
                "/api/public/jobs/JOB-TEST/applications",
                data=self.valid_fields(),
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": key},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("application was saved", response.json()["detail"])
        self.assertIn("existing application will be reused", response.json()["detail"])
        self.assertEqual(submit.await_args.kwargs["job_id"], "JOB-TEST")
        self.assertEqual(submit.await_args.kwargs["source"], "Website Listing")
        self.assertEqual(
            submit.await_args.kwargs["application"].cover_letter,
            "Interested in this role.",
        )
        self.assertNotIn("file_url", response.text)

    def test_public_resubmission_requeues_existing_application_without_duplication(self) -> None:
        job = PublicJobDetails(
            id="JOB-TEST",
            title="Test opening",
            company="Test organization",
        )
        with (
            patch(
                "app.routes.public_jobs.get_public_job",
                new=AsyncMock(return_value=job),
            ),
            patch(
                "app.routes.public_jobs.submit_public_application",
                new=AsyncMock(
                    return_value=ApplicationSubmissionResult(
                        created=False,
                        applicant_id="APP-EXISTING",
                    )
                ),
            ),
            patch(
                "app.routes.public_jobs.database.queue_workflow"
            ) as queue_workflow,
            patch(
                "app.routes.public_jobs.send_application_confirmation_once",
                new_callable=AsyncMock,
                return_value="sent",
            ) as confirmation,
        ):
            response = self.client.post(
                "/api/public/jobs/JOB-TEST/applications",
                data=self.valid_fields(),
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": str(uuid.uuid4())},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "Application already exists")
        self.assertEqual(response.json()["application_status"], "existing")
        self.assertIn("already exists", response.json()["ai_workflow_message"])
        self.assertIn("No duplicate candidate record", response.json()["ai_workflow_message"])
        self.assertEqual(response.json()["applicant_id"], "APP-EXISTING")
        self.assertEqual(response.json()["ai_workflow_status"], "queued")
        queue_workflow.assert_called_once_with(
            applicant_id="APP-EXISTING",
            job_id="JOB-TEST",
            job_snapshot=job.model_dump(mode="json"),
        )
        confirmation.assert_awaited_once()

    def test_cross_job_duplicate_returns_conflict_without_workflow_or_email(self) -> None:
        job = PublicJobDetails(
            id="JOB-TEST",
            title="Test opening",
            company="Test organization",
        )
        duplicate_message = (
            "Your candidate profile already exists, but this HR system cannot link it "
            "to another job opening. No new application was created; please contact "
            "the recruitment team."
        )
        with (
            patch(
                "app.routes.public_jobs.get_public_job",
                new=AsyncMock(return_value=job),
            ),
            patch(
                "app.routes.public_jobs.submit_public_application",
                new=AsyncMock(side_effect=DuplicateApplication(duplicate_message)),
            ),
            patch(
                "app.routes.public_jobs.database.queue_workflow"
            ) as queue_workflow,
            patch(
                "app.routes.public_jobs.send_application_confirmation_once",
                new_callable=AsyncMock,
            ) as confirmation,
        ):
            response = self.client.post(
                "/api/public/jobs/JOB-TEST/applications",
                data=self.valid_fields(),
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": str(uuid.uuid4())},
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"], duplicate_message)
        queue_workflow.assert_not_called()
        confirmation.assert_not_awaited()

    def test_hr_manual_application_queues_same_existing_pipeline(self) -> None:
        job_snapshot = {
            "name": "JOB-TEST",
            "title": "Test opening",
            "description": "Test description",
        }
        with (
            patch(
                "app.routes.public_jobs.require_hr_user",
                new=AsyncMock(return_value="hr@example.com"),
            ),
            patch(
                "app.routes.public_jobs.get_hr_job_snapshot",
                new=AsyncMock(return_value=job_snapshot),
            ),
            patch(
                "app.routes.public_jobs.submit_public_application",
                new=AsyncMock(
                    return_value=ApplicationSubmissionResult(
                        created=True,
                        applicant_id="APP-MANUAL",
                    )
                ),
            ) as submit,
            patch(
                "app.routes.public_jobs.database.queue_workflow"
            ) as queue_workflow,
        ):
            response = self.client.post(
                "/api/hr/recruitment/job-openings/JOB-TEST/applications",
                data={
                    **self.valid_fields(),
                    "education": "Graduate",
                    "skills": "Python, SQL",
                },
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": str(uuid.uuid4())},
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["ai_workflow_status"], "queued")
        self.assertEqual(submit.await_args.kwargs["source"], "Walk In")
        queue_workflow.assert_called_once_with(
            applicant_id="APP-MANUAL",
            job_id="JOB-TEST",
            job_snapshot=job_snapshot,
        )

    def test_hr_manual_application_blocks_existing_candidate_for_another_job(self) -> None:
        job_snapshot = {
            "name": "JOB-TEST",
            "title": "Test opening",
            "description": "Test description",
        }
        duplicate_message = (
            "Your candidate profile already exists, but this HR system cannot link it "
            "to another job opening. No new application was created; please contact "
            "the recruitment team."
        )
        with (
            patch(
                "app.routes.public_jobs.require_hr_user",
                new=AsyncMock(return_value="hr@example.com"),
            ),
            patch(
                "app.routes.public_jobs.get_hr_job_snapshot",
                new=AsyncMock(return_value=job_snapshot),
            ),
            patch(
                "app.routes.public_jobs.submit_public_application",
                new=AsyncMock(side_effect=DuplicateApplication(duplicate_message)),
            ),
            patch(
                "app.routes.public_jobs.database.queue_workflow"
            ) as queue_workflow,
        ):
            response = self.client.post(
                "/api/hr/recruitment/job-openings/JOB-TEST/applications",
                data={
                    **self.valid_fields(),
                    "education": "Graduate",
                    "skills": "Python, SQL",
                },
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": str(uuid.uuid4())},
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"], duplicate_message)
        queue_workflow.assert_not_called()

    def test_complete_local_application_flow_uses_private_frappe_upload(self) -> None:
        job = PublicJobDetails(
            id="JOB-TEST",
            title="Test opening",
            company="Test organization",
        )
        frappe_client = FakeFrappeApplicationClient()
        settings_stub = type(
            "SettingsStub",
            (),
            {
                "require_frappe_credentials": lambda _self: (
                    "http://frappe.test",
                    "test-key",
                    "test-secret",
                )
            },
        )()
        with (
            patch(
                "app.routes.public_jobs.get_public_job",
                new=AsyncMock(return_value=job),
            ),
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=settings_stub,
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=frappe_client,
            ),
            patch(
                "app.routes.public_jobs.database.queue_workflow",
                side_effect=DatabaseUnavailable("not configured"),
            ),
        ):
            response = self.client.post(
                "/api/public/jobs/JOB-TEST/applications",
                data=self.valid_fields(),
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": str(uuid.uuid4())},
            )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(frappe_client.created_record["job_title"], "JOB-TEST")
        self.assertEqual(frappe_client.created_record["status"], "Open")
        self.assertEqual(frappe_client.upload_data["fieldname"], "resume_attachment")
        self.assertEqual(frappe_client.upload_data["is_private"], "1")
        self.assertNotIn("file_url", response.text)

    def test_hr_manual_application_is_authorized_linked_and_uses_private_resume(self) -> None:
        job_snapshot = {
            "name": "JOB-TEST",
            "title": "Test opening",
            "description": "Test description",
        }
        with (
            patch(
                "app.routes.public_jobs.require_hr_user",
                new=AsyncMock(return_value="hr@example.com"),
            ) as authorize,
            patch(
                "app.routes.public_jobs.get_hr_job_snapshot",
                new=AsyncMock(return_value=job_snapshot),
            ) as get_job,
            patch(
                "app.routes.public_jobs.submit_public_application",
                new=AsyncMock(
                    return_value=ApplicationSubmissionResult(
                        created=True,
                        applicant_id="APP-TEST",
                    )
                ),
            ) as submit,
            patch(
                "app.routes.public_jobs.database.queue_workflow",
                side_effect=DatabaseUnavailable("not configured"),
            ),
        ):
            response = self.client.post(
                "/api/hr/recruitment/job-openings/JOB-TEST/applications",
                data={
                    **self.valid_fields(),
                    "education": "Graduate",
                    "skills": "Python, SQL",
                },
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": str(uuid.uuid4())},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("existing application will be reused", response.json()["detail"])
        authorize.assert_awaited_once()
        get_job.assert_awaited_once_with("JOB-TEST")
        self.assertEqual(submit.await_args.kwargs["job_id"], "JOB-TEST")
        self.assertEqual(submit.await_args.kwargs["filename"], "candidate.pdf")
        self.assertEqual(
            submit.await_args.kwargs["application"].education,
            "Graduate",
        )
        self.assertEqual(submit.await_args.kwargs["resume_content"], b"%PDF-1.7")
        self.assertEqual(submit.await_args.kwargs["source"], "Walk In")

    def test_hr_manual_application_rejects_unauthorized_users_before_frappe(self) -> None:
        with (
            patch(
                "app.routes.public_jobs.require_hr_user",
                new=AsyncMock(
                    side_effect=HTTPException(status_code=403, detail="HR only"),
                ),
            ),
            patch(
                "app.routes.public_jobs.get_hr_job_snapshot",
                new=AsyncMock(),
            ) as get_job,
        ):
            response = self.client.post(
                "/api/hr/recruitment/job-openings/JOB-TEST/applications",
            )

        self.assertEqual(response.status_code, 403)
        get_job.assert_not_awaited()

    def test_hr_candidate_status_update_is_authorized_and_job_scoped(self) -> None:
        with (
            patch(
                "app.routes.public_jobs.require_hr_user",
                new=AsyncMock(return_value="hr@example.com"),
            ) as authorize,
            patch(
                "app.routes.public_jobs.update_candidate_application_status",
                new=AsyncMock(return_value="Interviewed"),
            ) as update_status,
        ):
            response = self.client.put(
                "/api/hr/recruitment/job-openings/JOB-TEST/applications/APP-TEST/status",
                json={"custom_application_status": "Interviewed"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "applicant_id": "APP-TEST",
                "job_id": "JOB-TEST",
                "custom_application_status": "Interviewed",
            },
        )
        authorize.assert_awaited_once()
        update_status.assert_awaited_once_with(
            applicant_id="APP-TEST",
            job_id="JOB-TEST",
            application_status="Interviewed",
        )

    def test_hr_candidate_status_update_rejects_unknown_status(self) -> None:
        with patch(
            "app.routes.public_jobs.require_hr_user",
            new=AsyncMock(return_value="hr@example.com"),
        ), patch(
            "app.routes.public_jobs.update_candidate_application_status",
            new=AsyncMock(),
        ) as update_status:
            response = self.client.put(
                "/api/hr/recruitment/job-openings/JOB-TEST/applications/APP-TEST/status",
                json={"custom_application_status": "Unknown"},
            )

        self.assertEqual(response.status_code, 422)
        update_status.assert_not_awaited()

    def test_local_endpoint_returns_sanitized_frappe_failure(self) -> None:
        job = PublicJobDetails(
            id="JOB-TEST",
            title="Test opening",
            company="Test organization",
        )
        frappe_client = FakeFrappeApplicationClient(create_failure_once=True)
        settings_stub = type(
            "SettingsStub",
            (),
            {
                "require_frappe_credentials": lambda _self: (
                    "http://frappe.test",
                    "test-key",
                    "test-secret",
                )
            },
        )()
        with (
            patch(
                "app.routes.public_jobs.get_public_job",
                new=AsyncMock(return_value=job),
            ),
            patch(
                "app.services.frappe_applications.get_settings",
                return_value=settings_stub,
            ),
            patch(
                "app.services.frappe_applications.httpx.AsyncClient",
                return_value=frappe_client,
            ),
        ):
            response = self.client.post(
                "/api/public/jobs/JOB-TEST/applications",
                data=self.valid_fields(),
                files={"resume": ("candidate.pdf", b"%PDF-1.7", "application/pdf")},
                headers={"Idempotency-Key": str(uuid.uuid4())},
            )

        self.assertEqual(response.status_code, 502)
        self.assertIn("Create rejected", response.json()["detail"])
        self.assertNotIn("Avery Candidate", response.text)
        self.assertNotIn("avery@example.com", response.text)
        self.assertNotIn("+1 555 555 0100", response.text)
        self.assertNotIn("Sensitive traceback", response.text)

    def test_application_requires_idempotency_key(self) -> None:
        response = self.client.post("/api/public/jobs/JOB-TEST/applications")

        self.assertEqual(response.status_code, 400)
