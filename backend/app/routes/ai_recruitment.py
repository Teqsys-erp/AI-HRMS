from datetime import datetime
import logging
from urllib.parse import quote
from uuid import UUID
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict
from psycopg import Error as PsycopgError
from starlette.responses import StreamingResponse

from app import database
from app.config import FrappeConfigurationError
from app.database import DatabaseUnavailable
from app.schemas.ai_recruitment import (
    AIInterviewOverview,
    AIRecommendationDetail,
    AIRecommendationSummary,
    CandidateAptitudeAnswer,
    CandidateAptitudeStart,
    CandidateCodingAnswer,
    CandidateInterviewAnswer,
    CandidateInterviewStart,
    EligibleInterviewCandidate,
    InterviewOverviewCounts,
    InterviewStartResponse,
    JobCriteriaInput,
    JobCriteriaResponse,
    RecruitmentDecisionInput,
    RecruitmentDecisionResponse,
    RecruitmentPipelineCandidate,
)
from app.services.ai_recruitment import (
    AIRecruitmentUnavailable,
    AptitudeInvitationNotRetryable,
    AptitudeLinkExpired,
    AptitudeIncomplete,
    CandidateNotEligibleForInterview,
    EmailRetryNotAvailable,
    InterviewEvaluationPending,
    InterviewLinkExpired,
    get_recommendation_detail,
    retry_aptitude_invitation,
    retry_resume_email,
    save_candidate_aptitude_answer,
    save_candidate_coding_answer,
    send_final_status_notification_once,
    start_hr_interview,
    start_candidate_aptitude,
    start_candidate_interview,
    submit_candidate_aptitude,
    submit_candidate_answer,
)
from app.services.frappe_status import map_frappe_status_to_frontend
from app.services.frappe_ai import (
    FrappeAIUnavailable,
    FrappeApplicantUnavailable,
    get_applicant_summary,
    get_application_material,
)
from app.services.frappe_applications import (
    FrappeApplicationsUnavailable,
    update_candidate_application_status,
)
from app.services.hr_session import require_hr_user

router = APIRouter(tags=["AI recruitment"])
logger = logging.getLogger(__name__)


class EmailRetryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email_type: Literal["shortlisting", "rejection"]


def _storage_error(error: Exception) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="AI recruitment storage is unavailable or has not been migrated.",
    )


@router.put(
    "/api/hr/ai-recruitment/jobs/{job_id}/criteria",
    response_model=JobCriteriaResponse,
)
async def update_job_criteria(
    job_id: str,
    criteria: JobCriteriaInput,
    request: Request,
    response: Response,
) -> JobCriteriaResponse:
    user = await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    try:
        record = database.save_job_criteria(
            job_id=job_id,
            criteria=criteria.model_dump(),
            updated_by=user,
        )
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    return JobCriteriaResponse(**record)


@router.get(
    "/api/hr/ai-recruitment/jobs/{job_id}/criteria",
    response_model=JobCriteriaResponse,
)
async def read_job_criteria(
    job_id: str,
    request: Request,
    response: Response,
) -> JobCriteriaResponse:
    await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    try:
        criteria = database.get_job_criteria(job_id)
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    if not criteria:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="AI criteria have not been configured for this job.",
        )
    return JobCriteriaResponse(
        job_id=criteria["job_id"],
        required_skills=criteria["required_skills"],
        minimum_experience_years=criteria["minimum_experience_years"],
        required_education=criteria["required_education"],
        resume_score_threshold=criteria["resume_score_threshold"],
        aptitude_passing_percentage=criteria.get(
            "aptitude_passing_percentage",
            70,
        ),
        interview_passing_percentage=criteria.get(
            "interview_passing_percentage",
            70,
        ),
        mcq_question_count=criteria.get("mcq_question_count", 20),
        coding_question_count=criteria.get("coding_question_count", 2),
        coding_language=criteria.get("coding_language", "Python"),
        enable_resume_based_interview=criteria.get(
            "enable_resume_based_interview",
            True,
        ),
        final_recommendation_thresholds=criteria[
            "final_recommendation_thresholds"
        ],
        enabled=criteria["enabled"],
    )


@router.get(
    "/api/hr/ai-recruitment/interviews/overview",
    response_model=AIInterviewOverview,
)
async def read_interview_overview(
    request: Request,
    response: Response,
    limit: int = 100,
) -> AIInterviewOverview:
    await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    if not 1 <= limit <= 100:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Limit must be between 1 and 100.",
        )
    try:
        overview = database.get_interview_overview(limit)
        candidates: list[EligibleInterviewCandidate] = []
        for item in overview["candidates"]:
            applicant = await get_applicant_summary(str(item["application_id"]))
            job_snapshot = item["job_snapshot"]
            if not isinstance(job_snapshot, dict):
                job_snapshot = {}
            candidates.append(
                EligibleInterviewCandidate(
                    workflow_id=str(item["workflow_id"]),
                    applicant_id=str(item["application_id"]),
                    candidate_name=applicant["candidate_name"],
                    email=applicant["email"],
                    job_id=str(item["job_id"]),
                    job_title=str(job_snapshot.get("title", "Job title unavailable")),
                    resume_score=int(item["resume_score"]),
                    mcq_score=int(item["mcq_score"]),
                    mcq_percentage=float(item["mcq_percentage"]),
                    coding_score=(
                        float(item["coding_score"])
                        if item["coding_score"] is not None
                        else None
                    ),
                    assessment_score=float(item["assessment_score"]),
                    interview_status=(
                        str(item["interview_status"])
                        if item["interview_status"] is not None
                        else None
                    ),
                    interview_score=(
                        int(item["interview_score"])
                        if item["interview_score"] is not None
                        else None
                    ),
                    interview_passed=(
                        bool(item["interview_passed"])
                        if item["interview_passed"] is not None
                        else None
                    ),
                    interview_passing_percentage=int(
                        item["interview_passing_percentage"]
                    ),
                )
            )
        return AIInterviewOverview(
            counts=InterviewOverviewCounts(**overview["counts"]),
            eligible_candidates=candidates,
        )
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Eligible candidate details could not be retrieved from Frappe HR.",
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error


@router.post(
    "/api/hr/ai-recruitment/workflows/{workflow_id}/interview/start",
    response_model=InterviewStartResponse,
)
async def begin_hr_interview(
    workflow_id: UUID,
    request: Request,
    response: Response,
) -> InterviewStartResponse:
    await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    try:
        result = await start_hr_interview(workflow_id)
        return InterviewStartResponse(
            workflow_id=result["workflow_id"],
            status=result["status"],
            email_status=result["email_status"],
            message={
                "invited": "The candidate interview invitation was sent.",
                "in_progress": "The candidate has started the interview.",
                "completed": "The candidate interview is already complete.",
                "failed": "The interview invitation could not be delivered.",
                "unavailable": "The interview could not be started.",
            }[result["status"]],
        )
    except CandidateNotEligibleForInterview as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Candidate resume and profile could not be retrieved from Frappe HR.",
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error
    except AIRecruitmentUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(error),
        ) from error


@router.get(
    "/api/hr/ai-recruitment/recommendations",
    response_model=list[AIRecommendationSummary],
)
async def read_recommendations(
    request: Request,
    response: Response,
    limit: int = 50,
) -> list[AIRecommendationSummary]:
    await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    if not 1 <= limit <= 100:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Limit must be between 1 and 100.",
        )
    try:
        workflows = database.list_completed_workflows(limit)
        results: list[AIRecommendationSummary] = []
        for workflow in workflows:
            applicant = await get_applicant_summary(
                str(workflow["application_id"])
            )
            job_snapshot = workflow["job_snapshot"]
            completed_at = workflow["completed_at"]
            results.append(
                AIRecommendationSummary(
                    workflow_id=str(workflow["id"]),
                    applicant_id=str(workflow["application_id"]),
                    candidate_name=applicant["candidate_name"],
                    email=applicant["email"],
                    job_id=str(workflow["job_id"]),
                    job_title=str(job_snapshot.get("title", "Job title unavailable")),
                    resume_score=int(workflow["resume_score"]),
                    assessment_score=(
                        float(workflow["assessment_score"])
                        if workflow["assessment_score"] is not None
                        else None
                    ),
                    assessment_passed=(
                        bool(workflow["assessment_passed"])
                        if workflow["assessment_passed"] is not None
                        else None
                    ),
                    coding_score=(
                        float(workflow["coding_score"])
                        if workflow["coding_score"] is not None
                        else None
                    ),
                    interview_status=str(workflow["interview_status"]),
                    interview_score=int(workflow["interview_score"]),
                    final_score=int(workflow["final_score"]),
                    recommendation=str(workflow["recommendation"]),
                    decision=(
                        str(workflow["decision"])
                        if workflow["decision"] is not None
                        else None
                    ),
                    completed_at=(
                        completed_at.isoformat()
                        if isinstance(completed_at, datetime)
                        else str(completed_at)
                    ),
                )
            )
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Candidate details could not be retrieved from Frappe HR.",
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error
    return results


@router.get(
    "/api/hr/ai-recruitment/recommendations/{workflow_id}",
    response_model=AIRecommendationDetail,
)
async def read_recommendation_detail(
    workflow_id: UUID,
    request: Request,
    response: Response,
) -> AIRecommendationDetail:
    await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    try:
        workflow = get_recommendation_detail(workflow_id)
        if not workflow:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="A completed AI recommendation was not found.",
            )
        applicant = await get_applicant_summary(
            str(workflow["application_id"])
        )
        job_snapshot = workflow["job_snapshot"]
        completed_at = workflow["completed_at"]
        return AIRecommendationDetail(
            workflow_id=str(workflow["id"]),
            applicant_id=str(workflow["application_id"]),
            candidate_name=applicant["candidate_name"],
            email=applicant["email"],
            job_id=str(workflow["job_id"]),
            job_title=str(job_snapshot.get("title", "Job title unavailable")),
            resume_score=int(workflow["resume_score"]),
            interview_score=int(workflow["interview_score"]),
            final_score=int(workflow["final_score"]),
            recommendation=str(workflow["recommendation"]),
            completed_at=(
                completed_at.isoformat()
                if isinstance(completed_at, datetime)
                else str(completed_at)
            ),
            resume_analysis=workflow["resume_analysis"],
            matched_skills=workflow["matched_skills"],
            missing_skills=workflow["missing_skills"],
            screening_reasons=workflow["screening_reasons"],
            interview_transcript=workflow["interview_transcript"],
            evaluation={
                "final": workflow["evaluation"],
                "interview": workflow["interview_evaluation"],
            },
        )
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Candidate details could not be retrieved from Frappe HR.",
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error


def _email_status(
    workflow: dict[str, object],
    status_field: str,
    provider_status_field: str,
) -> str | None:
    value = workflow.get(status_field)
    if not isinstance(value, str):
        return None
    if value == "sent":
        return (
            "delivered"
            if workflow.get(provider_status_field) == "delivered"
            else "accepted_by_provider"
        )
    if value == "sending":
        return "pending"
    return value


def _pipeline_candidate(
    workflow: dict[str, object],
    applicant: dict[str, str],
) -> RecruitmentPipelineCandidate:
    job_snapshot = workflow["job_snapshot"]
    if not isinstance(job_snapshot, dict):
        job_snapshot = {}
    resume_analysis = workflow.get("screening_evidence")
    if not isinstance(resume_analysis, dict):
        resume_analysis = {}
    aptitude_percentage = workflow.get("aptitude_percentage")
    interview_evaluation = workflow.get("interview_evaluation")
    final_evaluation = workflow.get("evaluation")
    if not isinstance(interview_evaluation, dict):
        interview_evaluation = {}
    if not isinstance(final_evaluation, dict):
        final_evaluation = {}
    screening_eligible = resume_analysis.get("eligible_for_assessment")
    persisted_screening_status = workflow.get("screening_status")
    raw_resume_score = workflow.get("resume_score")
    resume_score = (
        raw_resume_score
        if type(raw_resume_score) is int and 0 <= raw_resume_score <= 100
        else None
    )
    screening_criteria = resume_analysis.get("criteria")
    threshold = (
        screening_criteria.get("resume_score_threshold")
        if isinstance(screening_criteria, dict)
        else None
    )
    has_valid_threshold = type(threshold) is int and 0 <= threshold <= 100
    score_meets_threshold = (
        resume_score is not None
        and has_valid_threshold
        and resume_score >= threshold
    )
    score_is_below_threshold = (
        resume_score is not None
        and has_valid_threshold
        and resume_score < threshold
    )
    if (
        persisted_screening_status == "shortlisted"
        and score_meets_threshold
        and screening_eligible is True
    ):
        screening_status = "passed"
        screening_recommendation = "Eligible for assessment"
    elif (
        persisted_screening_status == "rejected"
        and score_is_below_threshold
        and screening_eligible is not True
    ):
        screening_status = "rejected"
        screening_recommendation = "Rejected at resume screening"
    elif persisted_screening_status in {"needs_hr_review", "failed"}:
        screening_status = "needs_hr_review"
        screening_recommendation = "HR review required"
    elif persisted_screening_status in {"shortlisted", "rejected"}:
        screening_status = "needs_hr_review"
        screening_recommendation = "HR review required"
    elif resume_score is None:
        workflow_status = workflow.get("status")
        screening_status = (
            "needs_hr_review"
            if workflow_status in {"needs_hr_review", "failed"}
            else "pending"
        )
        screening_recommendation = (
            "HR review required"
            if screening_status == "needs_hr_review"
            else None
        )
    elif (
        persisted_screening_status is None
        and has_valid_threshold
        and screening_eligible is True
        and score_meets_threshold
    ):
        screening_status = "passed"
        screening_recommendation = "Eligible for assessment"
    elif (
        persisted_screening_status is None
        and has_valid_threshold
        and screening_eligible is False
        and score_is_below_threshold
    ):
        screening_status = "rejected"
        screening_recommendation = "Rejected at resume screening"
    else:
        screening_status = "needs_hr_review"
        screening_recommendation = "HR review required"
    workflow_status = str(workflow["status"])
    if screening_status == "rejected":
        workflow_status = "completed"
    elif screening_status == "needs_hr_review" and workflow_status == "failed":
        workflow_status = "needs_hr_review"
    raw_screening_reasons = workflow.get("screening_reasons")
    screening_reasons = (
        [reason for reason in raw_screening_reasons if isinstance(reason, str)]
        if isinstance(raw_screening_reasons, list)
        else []
    )
    matched_skills = workflow.get("matched_skills")
    missing_skills = workflow.get("missing_skills")
    strengths = [
        item.get("name")
        for item in matched_skills
        if isinstance(item, dict) and isinstance(item.get("name"), str)
    ] if isinstance(matched_skills, list) else []
    weaknesses = [
        item
        for item in missing_skills
        if isinstance(item, str)
    ] if isinstance(missing_skills, list) else []
    raw_email_history = workflow.get("email_history")
    email_history: list[dict[str, object]] = []
    if isinstance(raw_email_history, list):
        for item in raw_email_history:
            if not isinstance(item, dict):
                continue
            email_type = str(item.get("email_type") or "")
            if email_type not in {
                "application_confirmation",
                "aptitude_invitation",
                "resume_rejection",
                "final_status_accepted",
                "final_status_rejected",
            }:
                continue
            db_status = str(item.get("status") or "pending")
            provider_status = str(item.get("provider_status") or "")
            if db_status == "sent":
                delivery_status = (
                    "delivered"
                    if provider_status == "delivered"
                    else "accepted_by_provider"
                )
            elif db_status == "failed":
                delivery_status = "failed"
            elif db_status == "sending" and int(item.get("retry_count") or 0) > 1:
                delivery_status = "retry_pending"
            else:
                delivery_status = "pending"
            retry_count = item.get("retry_count")
            raw_attempt_history = item.get("attempt_history")
            attempt_history = (
                [
                    attempt
                    for attempt in raw_attempt_history
                    if isinstance(attempt, dict)
                ]
                if isinstance(raw_attempt_history, list)
                else []
            )
            email_history.append(
                {
                    "email_type": email_type,
                    "recipient_email": (
                        str(item.get("recipient_email") or applicant["email"])
                    ),
                    "subject": (
                        str(item.get("subject") or (
                            f"Application received: {job_snapshot.get('title', 'the role')}"
                            if email_type == "application_confirmation"
                            else
                            "Congratulations! You Are Shortlisted for the First Aptitude Round."
                            if email_type == "aptitude_invitation"
                            else f"Application status update: {job_snapshot.get('title', 'the role')}"
                            if email_type.startswith("final_status_")
                            else f"Application Update: Resume Screening - {job_snapshot.get('title', 'the role')}"
                        ))
                    ),
                    "status": delivery_status,
                    "provider_reference": (
                        str(item["provider_reference"])
                        if item.get("provider_reference")
                        else None
                    ),
                    "provider_response": (
                        str(item["provider_response"])
                        if item.get("provider_response")
                        else None
                    ),
                    "error_code": (
                        str(item["error_code"])
                        if item.get("error_code")
                        else None
                    ),
                    "sent_at": (
                        item.get("sent_at")
                        if isinstance(item.get("sent_at"), datetime)
                        else None
                    ),
                    "retry_count": (
                        int(retry_count)
                        if isinstance(retry_count, int)
                        else 0
                    ),
                    "attempt_history": attempt_history,
                    "retryable": (
                        db_status == "failed"
                        and item.get("error_code")
                        == "provider_confirmed_not_delivered"
                        and int(retry_count or 0) < 2
                        and email_type
                        in {"aptitude_invitation", "resume_rejection"}
                    ),
                }
            )
    raw_recruitment_stage = (
        applicant.get("application_status") or applicant.get("frappe_status")
    )
    recruitment_stage = (
        str(workflow["recruitment_stage"])
        if workflow.get("recruitment_stage")
        else (
            map_frappe_status_to_frontend(raw_recruitment_stage)
            if isinstance(raw_recruitment_stage, str)
            else None
        )
    )
    return RecruitmentPipelineCandidate(
        workflow_id=str(workflow["id"]),
        applicant_id=str(workflow["application_id"]),
        candidate_name=applicant["candidate_name"],
        email=applicant["email"],
        candidate_details_available=(
            applicant.get("candidate_details_available", "true") != "false"
        ),
        candidate_details_error=applicant.get("candidate_details_error") or None,
        phone=applicant.get("phone") or None,
        application_date=(
            workflow.get("created_at").isoformat()
            if isinstance(workflow.get("created_at"), datetime)
            else applicant.get("application_date") or None
        ),
        resume_available=bool(
            workflow.get("resume_file_url") or applicant.get("resume_attachment")
        ),
        job_id=str(workflow["job_id"]),
        job_title=str(job_snapshot.get("title", "Job title unavailable")),
        status=workflow_status,
        recruitment_stage=recruitment_stage,
        resume_score=resume_score,
        total_score=(
            float(workflow["total_score"])
            if workflow.get("total_score") is not None
            else None
        ),
        screening_status=screening_status,
        screening_completed_at=(
            workflow.get("screening_completed_at")
            if isinstance(workflow.get("screening_completed_at"), datetime)
            else None
        ),
        eligible_for_assessment=(
            True
            if screening_status == "passed"
            else False
            if screening_status in {"rejected", "needs_hr_review"}
            else None
        ),
        screening_recommendation=screening_recommendation,
        screening_reasons=screening_reasons,
        screening_error=(
            str(
                workflow.get("workflow_error_detail")
                or workflow["workflow_error_code"]
            )
            if (
                workflow.get("workflow_error_code") is not None
                and screening_status != "passed"
            )
            else None
        ),
        matched_skills=matched_skills if isinstance(matched_skills, list) else [],
        missing_skills=weaknesses,
        assessment_invitation_status=(
            _email_status(
                workflow,
                "assessment_invitation_status",
                "assessment_invitation_provider_status",
            )
        ),
        assessment_invitation_error=(
            str(workflow["assessment_invitation_error"])
            if workflow.get("assessment_invitation_error") is not None
            else None
        ),
        application_confirmation_status=(
            _email_status(
                workflow,
                "application_confirmation_status",
                "application_confirmation_provider_status",
            )
        ),
        application_confirmation_error=(
            str(workflow["application_confirmation_error"])
            if workflow.get("application_confirmation_error") is not None
            else None
        ),
        resume_email_status=(
            _email_status(
                workflow,
                "resume_email_status",
                "resume_email_provider_status",
            )
        ),
        resume_email_error=(
            str(workflow["resume_email_error"])
            if workflow.get("resume_email_error") is not None
            else None
        ),
        email_history=email_history,
        resume_analysis=resume_analysis,
        aptitude_status=(
            str(workflow["aptitude_status"])
            if workflow.get("aptitude_status") is not None
            else None
        ),
        aptitude_score=(
            int(workflow["aptitude_score"])
            if workflow.get("aptitude_score") is not None
            else None
        ),
        aptitude_percentage=(
            float(aptitude_percentage)
            if aptitude_percentage is not None
            else None
        ),
        aptitude_passed=(
            bool(workflow["aptitude_passed"])
            if workflow.get("aptitude_passed") is not None
            else None
        ),
        assessment_score=(
            float(workflow["assessment_score"])
            if workflow.get("assessment_score") is not None
            else None
        ),
        assessment_passed=(
            bool(workflow["assessment_passed"])
            if workflow.get("assessment_passed") is not None
            else None
        ),
        coding_score=(
            float(workflow["coding_score"])
            if workflow.get("coding_score") is not None
            else None
        ),
        interview_status=(
            str(workflow["interview_status"])
            if workflow.get("interview_status") is not None
            else None
        ),
        interview_score=(
            int(workflow["interview_score"])
            if workflow.get("interview_score") is not None
            else None
        ),
        final_score=(
            int(workflow["final_score"])
            if workflow.get("final_score") is not None
            else None
        ),
        recommendation=(
            str(workflow["recommendation"])
            if workflow.get("recommendation") is not None
            else None
        ),
        evaluation={
            "aptitude": {
                "status": workflow.get("aptitude_status"),
                "score": workflow.get("aptitude_score"),
                "percentage": (
                    float(aptitude_percentage)
                    if aptitude_percentage is not None
                    else None
                ),
                "passed": workflow.get("aptitude_passed"),
            },
            "interview": interview_evaluation,
            "final": final_evaluation,
            "strengths": final_evaluation.get("strengths", strengths),
            "weaknesses": final_evaluation.get("weaknesses", weaknesses),
            "technical_skills_assessment": final_evaluation.get(
                "technical_skills_assessment"
            ),
            "communication_assessment": final_evaluation.get(
                "communication_assessment"
            ),
            "ai_recommendation": workflow.get("recommendation"),
            "human_review_required": True,
        },
        decision=(
            str(workflow["decision"])
            if workflow.get("decision") is not None
            else None
        ),
        decision_maker=(
            str(workflow["decision_maker"])
            if workflow.get("decision_maker") is not None
            else None
        ),
        decision_remarks=(
            str(workflow["decision_remarks"])
            if workflow.get("decision_remarks") is not None
            else None
        ),
        decided_at=workflow.get("decided_at"),
        created_at=workflow["created_at"],
    )


def _unavailable_applicant(
    error: FrappeApplicantUnavailable,
) -> dict[str, str]:
    return {
        "candidate_name": "Candidate details unavailable",
        "email": "Email unavailable",
        "candidate_details_available": "false",
        "candidate_details_error": str(error),
    }


@router.get(
    "/api/hr/ai-recruitment/workflows",
    response_model=list[RecruitmentPipelineCandidate],
)
async def read_recruitment_pipeline(
    request: Request,
    response: Response,
    limit: int = 100,
) -> list[RecruitmentPipelineCandidate]:
    await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    if not 1 <= limit <= 100:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Limit must be between 1 and 100.",
        )
    try:
        workflows = database.list_recruitment_workflows(limit)
        candidates = []
        for workflow in workflows:
            try:
                applicant = await get_applicant_summary(
                    str(workflow["application_id"])
                )
            except FrappeApplicantUnavailable as error:
                logger.warning(
                    "Candidate details unavailable for workflow %s: %s",
                    workflow["id"],
                    str(error),
                )
                applicant = _unavailable_applicant(
                    error,
                )
            candidates.append(_pipeline_candidate(workflow, applicant))
        return candidates
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Candidate details could not be retrieved from Frappe HR.",
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error


@router.post(
    "/api/hr/ai-recruitment/workflows/{workflow_id}/assessment-invitation/retry",
)
async def retry_assessment_invitation(
    workflow_id: UUID,
    request: Request,
) -> dict[str, str]:
    user = await require_hr_user(request)
    try:
        delivery_status = await retry_aptitude_invitation(workflow_id)
        database.record_recruitment_audit(
            workflow_id=workflow_id,
            actor=user,
            action="aptitude_invitation_retry_requested",
            details={"delivery_status": delivery_status},
        )
        if delivery_status == "sent":
            message = "Frappe confirmed that the assessment invitation was sent."
        elif delivery_status == "failed":
            message = "Frappe confirmed the delivery failure. The safe retry was recorded."
        else:
            message = "The invitation retry is still being processed."
        return {"status": delivery_status, "message": message}
    except AptitudeInvitationNotRetryable as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Frappe email delivery status could not be verified.",
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error


@router.post(
    "/api/hr/ai-recruitment/workflows/{workflow_id}/email/retry",
)
async def retry_candidate_email(
    workflow_id: UUID,
    payload: EmailRetryRequest,
    request: Request,
) -> dict[str, str]:
    await require_hr_user(request)
    try:
        delivery_status = await retry_resume_email(
            workflow_id,
            email_type=payload.email_type,
        )
        return {
            "status": delivery_status,
            "message": (
                "The email retry was accepted by the SMTP provider."
                if delivery_status == "sent"
                else "The email retry is still pending."
            ),
        }
    except EmailRetryNotAvailable as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error
    except (DatabaseUnavailable, PsycopgError) as error:
        raise _storage_error(error) from error
    except (FrappeAIUnavailable, FrappeConfigurationError) as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The candidate email retry could not be completed.",
        ) from error


@router.post(
    "/api/hr/ai-recruitment/workflows/{workflow_id}/screening/retry",
)
async def retry_candidate_screening(
    workflow_id: UUID,
    request: Request,
) -> dict[str, str]:
    user = await require_hr_user(request)
    try:
        if not database.retry_screening_workflow(workflow_id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The candidate workflow is not in a retryable screening state.",
            )
        database.record_recruitment_audit(
            workflow_id=workflow_id,
            actor=user,
            action="resume_screening_retry_requested",
            details={"retry": "queued"},
        )
        return {
            "status": "queued",
            "message": "Resume screening was safely queued for retry.",
        }
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error


@router.get(
    "/api/hr/ai-recruitment/workflows/{workflow_id}",
    response_model=RecruitmentPipelineCandidate,
)
async def read_recruitment_candidate_report(
    workflow_id: UUID,
    request: Request,
    response: Response,
) -> RecruitmentPipelineCandidate:
    user = await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    try:
        workflow = database.get_recruitment_workflow(workflow_id)
        if not workflow:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="The candidate workflow was not found.",
            )
        applicant = await get_applicant_summary(str(workflow["application_id"]))
        candidate = _pipeline_candidate(workflow, applicant)
        if workflow.get("interview_session_id"):
            candidate.interview_transcript = database.completed_interview_transcript(
                str(workflow["interview_session_id"])
            )
        database.record_recruitment_audit(
            workflow_id=workflow_id,
            actor=user,
            action="candidate_report_viewed",
        )
        candidate.audit_trail = database.list_recruitment_audit(workflow_id)
        return candidate
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeApplicantUnavailable as error:
        applicant = _unavailable_applicant(
            error,
        )
        candidate = _pipeline_candidate(workflow, applicant)
        candidate.audit_trail = database.list_recruitment_audit(workflow_id)
        return candidate
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Candidate details could not be retrieved from Frappe HR.",
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error


@router.get("/api/hr/ai-recruitment/workflows/{workflow_id}/resume")
async def download_candidate_resume(
    workflow_id: UUID,
    request: Request,
) -> StreamingResponse:
    user = await require_hr_user(request)
    try:
        workflow = database.get_recruitment_workflow(workflow_id)
        if not workflow:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="The candidate workflow was not found.",
            )
        material = await get_application_material(
            str(workflow["application_id"]),
            str(workflow["job_id"]),
        )
        database.record_recruitment_audit(
            workflow_id=workflow_id,
            actor=user,
            action="candidate_resume_downloaded",
        )
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The private candidate resume could not be retrieved.",
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error
    filename = quote(material.resume_filename, safe="")
    return StreamingResponse(
        iter([material.resume_content]),
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.put(
    "/api/hr/ai-recruitment/workflows/{workflow_id}/decision",
    response_model=RecruitmentDecisionResponse,
)
async def decide_recruitment_candidate(
    workflow_id: UUID,
    payload: RecruitmentDecisionInput,
    request: Request,
    response: Response,
) -> RecruitmentDecisionResponse:
    user = await require_hr_user(request)
    response.headers["Cache-Control"] = "no-store"
    try:
        decision = database.save_recruitment_decision(
            workflow_id=workflow_id,
            decision=payload.decision,
            decision_maker=user,
            remarks=payload.remarks,
        )
        if not decision:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="The candidate workflow was not found.",
            )
        workflow = database.get_recruitment_workflow(workflow_id)
        job_snapshot = workflow["job_snapshot"] if workflow else {}
        await update_candidate_application_status(
            applicant_id=str(decision["application_id"]),
            job_id=str(decision["job_id"]),
            application_status=(
                "Accepted" if payload.decision == "accepted" else "Rejected"
            ),
        )
        email_status = await send_final_status_notification_once(
            applicant_id=str(decision["application_id"]),
            workflow_id=str(workflow_id),
            decision=payload.decision,
            job_title=str(job_snapshot.get("title", "the role")),
        )
        return RecruitmentDecisionResponse(
            workflow_id=str(workflow_id),
            decision=str(decision["decision"]),
            decision_maker=str(decision["decision_maker"]),
            decision_remarks=str(decision["decision_remarks"]),
            decided_at=decision["decided_at"],
            email_status=email_status,
        )
    except database.CandidateNotEligibleForShortlist as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error
    except DatabaseUnavailable as error:
        raise _storage_error(error) from error
    except PsycopgError as error:
        raise _storage_error(error) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error


@router.post("/api/candidate/aptitude/start")
async def begin_candidate_aptitude(
    payload: CandidateAptitudeStart,
    response: Response,
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    try:
        return await start_candidate_aptitude(payload.token)
    except AptitudeLinkExpired as error:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=str(error),
        ) from error
    except AIRecruitmentUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error
    except (DatabaseUnavailable, PsycopgError) as error:
        raise _storage_error(error) from error


@router.post("/api/candidate/aptitude/answers")
def save_candidate_aptitude_response(
    payload: CandidateAptitudeAnswer,
    response: Response,
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    try:
        save_candidate_aptitude_answer(
            token=payload.token,
            question_id=payload.question_id,
            selected_option=payload.selected_option,
        )
        return {"status": "saved"}
    except AptitudeLinkExpired as error:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=str(error),
        ) from error
    except AIRecruitmentUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except (DatabaseUnavailable, PsycopgError) as error:
        raise _storage_error(error) from error


@router.post("/api/candidate/aptitude/submit")
async def submit_candidate_aptitude_assessment(
    payload: CandidateAptitudeStart,
    response: Response,
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    try:
        return await submit_candidate_aptitude(payload.token)
    except AptitudeLinkExpired as error:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=str(error),
        ) from error
    except AptitudeIncomplete as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error
    except AIRecruitmentUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except (DatabaseUnavailable, PsycopgError) as error:
        raise _storage_error(error) from error
    except FrappeAIUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The result was saved, but follow-up details are unavailable.",
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error


@router.post("/api/candidate/aptitude/coding-answers")
def save_candidate_coding_response(
    payload: CandidateCodingAnswer,
    response: Response,
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    try:
        save_candidate_coding_answer(
            token=payload.token,
            question_id=payload.question_id,
            source_code=payload.source_code,
        )
        return {"status": "saved", "scoring_status": "pending_execution"}
    except AptitudeLinkExpired as error:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=str(error),
        ) from error
    except AIRecruitmentUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except FrappeApplicationsUnavailable as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=str(error),
        ) from error
    except FrappeConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Frappe HR integration is not configured.",
        ) from error
    except (DatabaseUnavailable, PsycopgError) as error:
        raise _storage_error(error) from error


@router.post("/api/candidate/interviews/start")
def begin_candidate_interview(
    payload: CandidateInterviewStart,
    response: Response,
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    try:
        return start_candidate_interview(payload.token)
    except InterviewLinkExpired as error:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=str(error),
        ) from error
    except AIRecruitmentUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except (DatabaseUnavailable, PsycopgError) as error:
        raise _storage_error(error) from error


@router.post("/api/candidate/interviews/answers")
async def answer_candidate_interview(
    payload: CandidateInterviewAnswer,
    response: Response,
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    try:
        return await submit_candidate_answer(
            token=payload.token,
            question_id=payload.question_id,
            answer=payload.answer,
        )
    except InterviewLinkExpired as error:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=str(error),
        ) from error
    except InterviewEvaluationPending as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "interview_evaluation_pending",
                "message": str(error),
            },
        ) from error
    except AIRecruitmentUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(error),
        ) from error
    except (DatabaseUnavailable, PsycopgError) as error:
        raise _storage_error(error) from error
