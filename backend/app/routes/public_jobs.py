from uuid import UUID
import logging
import re
import traceback
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, ValidationError
from starlette.datastructures import UploadFile

from app import database
from app.config import FrappeConfigurationError
from app.schemas.public_application import PublicApplicationRequest
from app.schemas.public_job import PublicJobDetails, PublicJobSummary
from app.services.frappe_applications import (
    DuplicateApplication,
    FrappeApplicationsUnavailable,
    MAX_APPLICATION_BODY_SIZE,
    MAX_RESUME_SIZE,
    submit_public_application,
    skip_candidate_application_round,
    update_candidate_application_status,
    validate_resume,
)
from app.services.frappe_jobs import (
    FrappeJobsUnavailable,
    get_public_job,
    get_hr_job_snapshot,
    list_public_jobs,
)
from app.services.hr_session import require_hr_user
from app.services.ai_recruitment import send_application_confirmation_once
from psycopg import Error as PsycopgError

router = APIRouter(prefix="/api/public/jobs", tags=["public careers"])
hr_router = APIRouter(tags=["HR candidate applications"])
logger = logging.getLogger(__name__)


def _safe_error_traceback(error: BaseException) -> str:
    detail = "".join(
        traceback.format_exception(type(error), error, error.__traceback__)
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
        r"(?i)\b(?:token|bearer|password|api[_-]?key)\s*[:= ]\s*[^\s,;]+",
        "[redacted credential]",
        detail,
    )
    detail = re.sub(
        r"(?i)(https?://)[^/\s:@]+:[^/\s@]+@",
        r"\1[redacted]@",
        detail,
    )
    return detail[-4000:]


async def _queue_application_workflow(
    *,
    submission: Any,
    job_id: str,
    job_snapshot: dict[str, Any],
    email: str,
    candidate_name: str,
    job_title: str,
    error_context: str,
) -> tuple[str, str]:
    try:
        database.queue_workflow(
            applicant_id=submission.applicant_id,
            job_id=job_id,
            job_snapshot=job_snapshot,
            resume_file_url=submission.resume_file_url,
        )
    except (database.DatabaseUnavailable, PsycopgError) as error:
        logger.error(
            "%s; error_type=%s; traceback=%s",
            error_context,
            type(error).__name__,
            _safe_error_traceback(error),
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "The application was saved, but AI screening could not be "
                "queued. Retry with the same email address and job; the "
                "existing application will be reused."
            ),
        ) from error

    try:
        email_status = await send_application_confirmation_once(
            applicant_id=submission.applicant_id,
            job_id=job_id,
            email=email,
            candidate_name=candidate_name,
            job_title=job_title,
        )
    except (database.DatabaseUnavailable, PsycopgError) as error:
        logger.error(
            "Application confirmation status could not be recorded; "
            "error_type=%s; traceback=%s",
            type(error).__name__,
            _safe_error_traceback(error),
        )
        email_status = "unavailable"
    if email_status == "sent":
        email_status = "accepted_by_provider"
    return "queued", email_status


class CandidateApplicationStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    custom_application_status: Literal[
        "Applied",
        "Resume Screening",
        "Shortlisted for First Aptitude Round",
        "Rejected at Resume Screening",
        "Shortlisted",
        "Shortlisted for Aptitude",
        "Not Qualified for Aptitude",
        "Aptitude In Progress",
        "Aptitude Passed",
        "Aptitude Failed",
        "Shortlisted for AI Interview",
        "AI Interview Completed",
        "HR Review",
        "Interviewed",
        "Offer",
        "Accepted",
        "Rejected",
    ]


class CandidateSkipRoundRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_status: Literal[
        "Applied",
        "Shortlisted",
        "Interviewed",
    ]


async def _read_application_form(
    request: Request,
) -> tuple[PublicApplicationRequest, str, str, bytes]:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            request_size = int(content_length)
        except ValueError as error:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid request Content-Length.",
            ) from error
        if request_size > MAX_APPLICATION_BODY_SIZE:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="The application request exceeds the 200 MB resume limit.",
            )

    try:
        form = await request.form()
        application_fields = {
            field: form.get(field)
            for field in PublicApplicationRequest.model_fields
            if field in form
        }
        application = PublicApplicationRequest.model_validate(application_fields)
        resume = form.get("resume")
        if not isinstance(resume, UploadFile):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="A resume file is required.",
            )
        try:
            resume_content = await resume.read(MAX_RESUME_SIZE + 1)
            filename, mime_type = validate_resume(
                resume.filename or "",
                resume_content,
            )
        finally:
            await resume.close()
    except ValidationError as error:
        safe_errors = [
            f"{'.'.join(str(part) for part in item['loc'])}: {item['msg']}"
            for item in error.errors(include_input=False)
        ]
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=safe_errors,
        ) from error
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(error),
        ) from error
    return application, filename, mime_type, resume_content


@router.get("", response_model=list[PublicJobSummary])
async def read_public_jobs(response: Response) -> list[PublicJobSummary]:
    try:
        jobs = await list_public_jobs()
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Careers service is not configured.",
        ) from error
    except FrappeJobsUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Career listings are temporarily unavailable.",
        ) from error

    response.headers["Cache-Control"] = "no-store"
    return jobs


@router.get("/{job_id}", response_model=PublicJobDetails)
async def read_public_job(
    job_id: str,
    response: Response,
) -> PublicJobDetails:
    try:
        job = await get_public_job(job_id)
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Careers service is not configured.",
        ) from error
    except FrappeJobsUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Career listings are temporarily unavailable.",
        ) from error

    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job opening not found.",
        )

    response.headers["Cache-Control"] = "no-store"
    return job


@router.post("/{job_id}/applications")
async def submit_application(
    job_id: str,
    request: Request,
    response: Response,
) -> dict[str, str]:
    try:
        idempotency_key = str(UUID(request.headers.get("Idempotency-Key", "")))
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid Idempotency-Key is required.",
        ) from error

    application, filename, mime_type, resume_content = (
        await _read_application_form(request)
    )

    try:
        job = await get_public_job(job_id)
        if not job:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="This job is no longer accepting applications.",
            )
        submission = await submit_public_application(
            job_id=job_id,
            application=application,
            filename=filename,
            mime_type=mime_type,
            resume_content=resume_content,
            source="Website Listing",
        )
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Applications are not configured.",
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeJobsUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The application could not be completed. Please try again.",
        ) from error
    except DuplicateApplication as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error

    workflow_status, application_email_status = await _queue_application_workflow(
        submission=submission,
        job_id=job_id,
        job_snapshot=job.model_dump(mode="json"),
        email=application.email,
        candidate_name=application.full_name,
        job_title=job.title,
        error_context="Public application was saved but screening could not be queued",
    )

    response.headers["Cache-Control"] = "no-store"
    application_created = (
        submission.created
        if submission.application_created is None
        else submission.application_created
    )
    response.status_code = (
        status.HTTP_201_CREATED if application_created else status.HTTP_200_OK
    )
    if application_created:
        workflow_message = (
            "AI screening is queued."
            if workflow_status == "queued"
            else "Your application was saved, but AI screening could not be queued. "
            "Please contact the recruitment team if you need an update."
        )
    elif workflow_status == "queued":
        workflow_message = (
            "An application for this opening already exists. No duplicate candidate "
            "record was created; the existing screening workflow was safely queued "
            "or reused."
        )
    else:
        workflow_message = (
            "An application for this opening already exists and no duplicate "
            "candidate record was created. Screening status could not be verified; "
            "please contact the recruitment team."
        )
    return {
        "status": (
            "Application submitted"
            if application_created
            else "Application already exists"
        ),
        "applicant_id": submission.applicant_id,
        "application_status": "created" if application_created else "existing",
        "ai_workflow_status": workflow_status,
        "ai_workflow_message": workflow_message,
        "application_email_status": application_email_status,
        "application_email_message": (
            "The SMTP provider accepted the application confirmation; mailbox delivery is not confirmed."
            if application_email_status == "accepted_by_provider"
            else "The application was saved, but provider acceptance was not confirmed."
        ),
    }


@hr_router.post("/api/hr/recruitment/job-openings/{job_id}/applications")
async def submit_hr_application(
    job_id: str,
    request: Request,
    response: Response,
) -> dict[str, str]:
    await require_hr_user(request)
    try:
        idempotency_key = str(UUID(request.headers.get("Idempotency-Key", "")))
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid Idempotency-Key is required.",
        ) from error

    application, filename, mime_type, resume_content = (
        await _read_application_form(request)
    )

    try:
        job_snapshot = await get_hr_job_snapshot(job_id)
        if not job_snapshot:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="The selected job opening could not be found.",
            )
        submission = await submit_public_application(
            job_id=job_id,
            application=application,
            filename=filename,
            mime_type=mime_type,
            resume_content=resume_content,
            source="Walk In",
        )
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Applications are not configured.",
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeJobsUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The selected job opening could not be verified.",
        ) from error
    except DuplicateApplication as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error

    workflow_status, application_email_status = await _queue_application_workflow(
        submission=submission,
        job_id=job_id,
        job_snapshot=job_snapshot,
        email=application.email,
        candidate_name=application.full_name,
        job_title=str(job_snapshot.get("title") or "the role"),
        error_context=(
            "HR-created application was saved but screening could not be queued"
        ),
    )

    response.headers["Cache-Control"] = "no-store"
    application_created = (
        submission.created
        if submission.application_created is None
        else submission.application_created
    )
    response.status_code = (
        status.HTTP_201_CREATED if application_created else status.HTTP_200_OK
    )
    if application_created:
        workflow_message = (
            "AI screening is queued."
            if workflow_status == "queued"
            else "The application was saved, but AI screening could not be queued."
        )
    elif workflow_status == "queued":
        workflow_message = (
            "An application for this opening already exists. No duplicate candidate "
            "record was created; the existing screening workflow was safely queued "
            "or reused."
        )
    else:
        workflow_message = (
            "An application for this opening already exists and no duplicate "
            "candidate record was created. Screening status could not be verified; "
            "please contact the recruitment team."
        )
    return {
        "status": (
            "Application submitted"
            if application_created
            else "Application already exists"
        ),
        "applicant_id": submission.applicant_id,
        "application_status": "created" if application_created else "existing",
        "ai_workflow_status": workflow_status,
        "ai_workflow_message": workflow_message,
        "application_email_status": application_email_status,
        "application_email_message": (
            "The SMTP provider accepted the application confirmation; mailbox delivery is not confirmed."
            if application_email_status == "accepted_by_provider"
            else "The application was saved, but provider acceptance was not confirmed."
        ),
    }


@hr_router.put(
    "/api/hr/recruitment/job-openings/{job_id}/applications/{applicant_id}/status"
)
async def update_hr_application_status(
    job_id: str,
    applicant_id: str,
    update: CandidateApplicationStatusUpdate,
    request: Request,
    response: Response,
) -> dict[str, str]:
    await require_hr_user(request)
    try:
        saved_status = await update_candidate_application_status(
            applicant_id=applicant_id,
            job_id=job_id,
            application_status=update.custom_application_status,
        )
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Applications are not configured.",
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error

    response.headers["Cache-Control"] = "no-store"
    return {
        "applicant_id": applicant_id,
        "job_id": job_id,
        "custom_application_status": saved_status,
    }


@hr_router.post(
    "/api/hr/recruitment/job-openings/{job_id}/applications/{applicant_id}/skip-round"
)
async def skip_hr_application_round(
    job_id: str,
    applicant_id: str,
    update: CandidateSkipRoundRequest,
    request: Request,
    response: Response,
) -> dict[str, str]:
    actor = await require_hr_user(request)
    try:
        workflow_id = database.get_workflow_id_for_application(applicant_id, job_id)
        if not workflow_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A PostgreSQL recruitment workflow is required to audit this action.",
            )
        workflow = database.get_recruitment_workflow(UUID(workflow_id))
        if not workflow or str(workflow.get("job_id")) != job_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The candidate has no recruitment workflow linked to this Job Opening.",
            )
    except (database.DatabaseUnavailable, PsycopgError) as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The recruitment audit service is temporarily unavailable.",
        ) from error

    try:
        previous_status, saved_status = await skip_candidate_application_round(
            applicant_id=applicant_id,
            job_id=job_id,
            expected_status=update.expected_status,
        )
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Applications are not configured.",
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error

    try:
        database.record_recruitment_stage_change(
            workflow_id=UUID(workflow_id),
            actor=actor,
            action="hr_recruitment_round_skipped",
            previous_status=previous_status,
            new_status=saved_status,
            details={
                "applicant_id": applicant_id,
                "job_id": job_id,
                "previous_status": previous_status,
                "new_status": saved_status,
            },
        )
    except (database.DatabaseUnavailable, PsycopgError) as error:
        logger.exception(
            "Could not record the HR skip-round action; restoring the prior Frappe stage."
        )
        try:
            await update_candidate_application_status(
                applicant_id=applicant_id,
                job_id=job_id,
                application_status=previous_status,
            )
        except (FrappeConfigurationError, FrappeApplicationsUnavailable):
            logger.exception(
                "Could not restore the Frappe stage after skip-round audit failure."
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "The skip-round audit could not be saved and the candidate status "
                    "could not be restored. Check the Frappe application status."
                ),
            ) from error
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The skip-round audit could not be saved; the candidate status was restored.",
        ) from error

    response.headers["Cache-Control"] = "no-store"
    return {
        "applicant_id": applicant_id,
        "job_id": job_id,
        "previous_status": previous_status,
        "custom_application_status": saved_status,
    }
