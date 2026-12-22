from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class JobCriteriaInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    required_skills: list[str] = Field(min_length=1, max_length=50)
    minimum_experience_years: float | None = Field(default=None, ge=0, le=60)
    required_education: str | None = Field(default=None, max_length=300)
    resume_score_threshold: int = Field(default=85, ge=0, le=100)
    aptitude_passing_percentage: int = Field(default=70, ge=0, le=100)
    interview_passing_percentage: int = Field(default=70, ge=0, le=100)
    mcq_question_count: int = Field(default=20, ge=1, le=50)
    coding_question_count: int = Field(default=2, ge=1, le=10)
    coding_language: Literal["Python"] = "Python"
    enable_resume_based_interview: bool = True
    final_recommendation_thresholds: dict[str, int]

    @field_validator("required_skills")
    @classmethod
    def normalize_skills(cls, value: list[str]) -> list[str]:
        normalized = list(dict.fromkeys(skill.strip() for skill in value if skill.strip()))
        if not normalized:
            raise ValueError("At least one required skill is needed.")
        if any(len(skill) > 100 for skill in normalized):
            raise ValueError("Required skills must be 100 characters or fewer.")
        return normalized

    @field_validator("required_education")
    @classmethod
    def normalize_education(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        return normalized or None

    @model_validator(mode="after")
    def validate_recommendation_thresholds(self) -> "JobCriteriaInput":
        expected = {
            "strongly_recommended",
            "recommended",
            "further_assessment",
        }
        if set(self.final_recommendation_thresholds) != expected:
            raise ValueError(
                "Provide thresholds for strongly_recommended, recommended, "
                "and further_assessment."
            )
        values = self.final_recommendation_thresholds
        if any(not 0 <= score <= 100 for score in values.values()):
            raise ValueError("Recommendation thresholds must be between 0 and 100.")
        if not (
            values["strongly_recommended"]
            > values["recommended"]
            > values["further_assessment"]
        ):
            raise ValueError(
                "Recommendation thresholds must descend from strongly "
                "recommended to further assessment."
            )
        return self


class CandidateInterviewAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=32, max_length=128)
    question_id: str = Field(min_length=1, max_length=80)
    answer: str = Field(min_length=1, max_length=6000)

    @field_validator("answer")
    @classmethod
    def normalize_answer(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Answer cannot be blank.")
        return normalized


class CandidateInterviewStart(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=32, max_length=128)


class CandidateAptitudeStart(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=32, max_length=128)


class CandidateAptitudeAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=32, max_length=128)
    question_id: str = Field(min_length=1, max_length=80)
    selected_option: int = Field(ge=0, le=3)


class CandidateCodingAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=32, max_length=128)
    question_id: str = Field(min_length=1, max_length=80)
    source_code: str = Field(min_length=1, max_length=100_000)

    @field_validator("source_code")
    @classmethod
    def reject_blank_code(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Coding answer cannot be blank.")
        return value


class RecruitmentDecisionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["accepted", "rejected"]
    remarks: str = Field(default="", max_length=5000)

    @field_validator("remarks")
    @classmethod
    def normalize_remarks(cls, value: str) -> str:
        return value.strip()


class JobCriteriaResponse(BaseModel):
    job_id: str
    required_skills: list[str]
    minimum_experience_years: float | None
    required_education: str | None
    resume_score_threshold: int
    aptitude_passing_percentage: int = 70
    interview_passing_percentage: int = 70
    mcq_question_count: int = 20
    coding_question_count: int = 2
    coding_language: Literal["Python"] = "Python"
    enable_resume_based_interview: bool = True
    final_recommendation_thresholds: dict[str, int]
    enabled: bool


class AIRecommendationSummary(BaseModel):
    workflow_id: str
    applicant_id: str
    candidate_name: str
    email: str
    job_id: str
    job_title: str
    resume_score: int
    assessment_score: float | None = None
    assessment_passed: bool | None = None
    coding_score: float | None = None
    interview_status: str
    interview_score: int
    final_score: int
    recommendation: str
    decision: str | None = None
    completed_at: str


class InterviewOverviewCounts(BaseModel):
    eligible_candidates: int
    pending_interviews: int
    completed_interviews: int
    passed_interviews: int
    failed_interviews: int


class EligibleInterviewCandidate(BaseModel):
    workflow_id: str
    applicant_id: str
    candidate_name: str
    email: str
    job_id: str
    job_title: str
    resume_score: int
    mcq_score: int
    mcq_percentage: float
    coding_score: float | None = None
    assessment_score: float
    interview_status: str | None = None
    interview_score: int | None = None
    interview_passed: bool | None = None
    interview_passing_percentage: int


class AIInterviewOverview(BaseModel):
    counts: InterviewOverviewCounts
    eligible_candidates: list[EligibleInterviewCandidate]


class InterviewStartResponse(BaseModel):
    workflow_id: str
    status: Literal["invited", "in_progress", "completed", "failed", "unavailable"]
    email_status: str
    message: str


class AIRecommendationDetail(AIRecommendationSummary):
    resume_analysis: dict[str, object]
    matched_skills: list[dict[str, str]]
    missing_skills: list[str]
    screening_reasons: list[str]
    interview_transcript: list[dict[str, str]]
    evaluation: dict[str, object]


class EmailCommunicationAttempt(BaseModel):
    attempt_number: int
    status: str
    provider_status: str | None = None
    provider_reference: str | None = None
    provider_response: str | None = None
    error_code: str | None = None
    started_at: datetime
    completed_at: datetime | None = None


class EmailCommunicationHistory(BaseModel):
    email_type: str
    recipient_email: str
    subject: str
    status: str
    provider_reference: str | None = None
    provider_response: str | None = None
    error_code: str | None = None
    sent_at: datetime | None = None
    retry_count: int = 0
    retryable: bool = False
    attempt_history: list[EmailCommunicationAttempt] = Field(default_factory=list)


class RecruitmentPipelineCandidate(BaseModel):
    workflow_id: str
    applicant_id: str
    candidate_name: str
    email: str
    candidate_details_available: bool = True
    candidate_details_error: str | None = None
    phone: str | None = None
    application_date: str | None = None
    resume_available: bool
    job_id: str
    job_title: str
    status: str
    recruitment_stage: str | None = None
    resume_score: int | None = None
    total_score: float | None = None
    screening_status: str
    screening_completed_at: datetime | None = None
    eligible_for_assessment: bool | None = None
    screening_recommendation: str | None = None
    screening_reasons: list[str] = Field(default_factory=list)
    screening_error: str | None = None
    matched_skills: list[dict[str, str]] = Field(default_factory=list)
    missing_skills: list[str] = Field(default_factory=list)
    assessment_invitation_status: str | None = None
    assessment_invitation_error: str | None = None
    application_confirmation_status: str | None = None
    application_confirmation_error: str | None = None
    resume_email_status: str | None = None
    resume_email_error: str | None = None
    email_history: list[EmailCommunicationHistory] = Field(default_factory=list)
    resume_analysis: dict[str, object]
    aptitude_status: str | None = None
    aptitude_score: int | None = None
    aptitude_percentage: float | None = None
    aptitude_passed: bool | None = None
    assessment_score: float | None = None
    assessment_passed: bool | None = None
    coding_score: float | None = None
    interview_status: str | None = None
    interview_score: int | None = None
    final_score: int | None = None
    recommendation: str | None = None
    evaluation: dict[str, object]
    interview_transcript: list[dict[str, str]] = Field(default_factory=list)
    audit_trail: list[dict[str, object]] = Field(default_factory=list)
    decision: str | None = None
    decision_maker: str | None = None
    decision_remarks: str | None = None
    decided_at: datetime | None = None
    created_at: datetime


class RecruitmentDecisionResponse(BaseModel):
    workflow_id: str
    decision: str
    decision_maker: str
    decision_remarks: str
    decided_at: datetime
    email_status: str
