import asyncio
import unittest
from decimal import Decimal
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from docx import Document
from fastapi import Response
from fastapi.testclient import TestClient

from app import database
from app.main import app
from app.routes.ai_recruitment import _pipeline_candidate, read_recruitment_pipeline
from app.schemas.ai_recruitment import JobCriteriaInput
from app.services.frappe_ai import FrappeEmailDeliveryError
from app.services.frappe_ai import FrappeApplicantNotFound
from app.services.smtp_email import SMTPDeliveryResult
from app.services.ai_recruitment import (
    CandidateNotEligibleForInterview,
    IncompleteResumeScreening,
    InvalidResume,
    InterviewEvaluationPending,
    _generate_interview_questions,
    _deliver_email_once,
    _ensure_aptitude_invitation,
    _screen_workflow,
    process_pending_workflows,
    start_hr_interview,
    _verified_screening,
    _has_valid_job_criteria,
    _normalize_job_criteria,
    extract_resume_text,
)
from app.services.frappe_status import map_frontend_status_to_frappe


class ResumeScreeningTests(unittest.TestCase):
    def test_postgres_decimal_experience_is_valid_and_json_safe(self) -> None:
        criteria = _normalize_job_criteria(
            {
                "required_skills": ["Python"],
                "minimum_experience_years": Decimal("2.00"),
                "required_education": None,
                "resume_score_threshold": 85,
                "aptitude_passing_percentage": 70,
                "mcq_question_count": 20,
                "coding_question_count": 2,
            }
        )

        self.assertTrue(_has_valid_job_criteria(criteria))
        self.assertEqual(criteria["minimum_experience_years"], 2.0)

    def test_pipeline_returns_200_data_when_frappe_applicant_is_missing(self) -> None:
        workflow = {
            "id": "00000000-0000-4000-8000-000000000001",
            "application_id": "MISSING-APP",
            "job_id": "JOB-1",
            "job_snapshot": {"title": "Engineer"},
            "status": "failed",
            "created_at": "2026-12-14T09:00:00+00:00",
        }
        request = SimpleNamespace()
        response = Response()

        with (
            patch(
                "app.routes.ai_recruitment.require_hr_user",
                new_callable=AsyncMock,
                return_value="test-admin",
            ),
            patch(
                "app.routes.ai_recruitment.database.list_recruitment_workflows",
                return_value=[workflow],
            ),
            patch(
                "app.routes.ai_recruitment.get_applicant_summary",
                new_callable=AsyncMock,
                side_effect=FrappeApplicantNotFound(
                    "The linked Frappe applicant record was not found."
                ),
            ),
        ):
            candidates = asyncio.run(
                read_recruitment_pipeline(
                    request=request,
                    response=response,
                    limit=100,
                )
            )

        self.assertEqual(len(candidates), 1)
        self.assertFalse(candidates[0].candidate_details_available)
        self.assertEqual(candidates[0].candidate_name, "Candidate details unavailable")
        self.assertEqual(candidates[0].email, "Email unavailable")

    def test_extracts_docx_text(self) -> None:
        document = Document()
        document.add_paragraph("Python engineering experience")
        document.add_paragraph("PostgreSQL")
        stream = BytesIO()
        document.save(stream)

        text = extract_resume_text("resume.docx", stream.getvalue())

        self.assertIn("Python engineering experience", text)
        self.assertIn("PostgreSQL", text)

    def test_rejects_unsupported_legacy_doc_for_ai_parsing(self) -> None:
        with self.assertRaisesRegex(InvalidResume, "supports PDF and DOCX"):
            extract_resume_text("resume.doc", b"legacy document")

    def test_score_uses_only_resume_quotes_as_evidence(self) -> None:
        resume_text = "Python and PostgreSQL are used in my recent projects."
        result = _verified_screening(
            {
                "skills": [
                    {"name": "Python", "evidence": "Python"},
                    {"name": "Rust", "evidence": "Familiar with Rust"},
                ],
                "experience": None,
                "education": [],
            },
            resume_text=resume_text,
            criteria={
                "required_skills": ["Python", "Rust"],
                "minimum_experience_years": None,
                "required_education": None,
                "resume_score_threshold": 50,
            },
        )

        self.assertEqual(result["resume_score"], 50)
        self.assertEqual(result["matched_skills"], [{"name": "Python", "evidence": "Python"}])
        self.assertEqual(result["missing_skills"], ["Rust"])
        self.assertTrue(result["eligible_for_interview"])
        self.assertTrue(result["screening_evidence"]["eligible_for_assessment"])

    def test_paraphrased_model_evidence_uses_exact_resume_term_context(self) -> None:
        resume_text = "I built backend services using Python and FastAPI."
        result = _verified_screening(
            {
                "skills": [
                    {"name": "Python", "evidence": "Used Python for backend work"},
                    {"name": "FastAPI", "evidence": "Built APIs with FastAPI"},
                    {"name": "Rust", "evidence": "Built systems with Rust"},
                ],
                "experience": None,
                "education": [],
            },
            resume_text=resume_text,
            criteria={
                "required_skills": ["Python", "FastAPI", "Rust"],
                "minimum_experience_years": None,
                "required_education": None,
                "resume_score_threshold": 85,
            },
        )

        self.assertEqual(result["resume_score"], 67)
        self.assertEqual(
            [skill["name"] for skill in result["matched_skills"]],
            ["Python", "FastAPI"],
        )
        self.assertTrue(
            all(skill["evidence"] in resume_text for skill in result["matched_skills"])
        )
        self.assertEqual(result["missing_skills"], ["Rust"])

    def test_skill_matching_normalizes_common_wording_variations(self) -> None:
        resume_text = (
            "Skills: Git & GitHub; ReactJS; problem-solving; RESTful API; "
            "Java Script; Postgres."
        )
        result = _verified_screening(
            {
                "skills": [],
                "experience": None,
                "education": [],
            },
            resume_text=resume_text,
            criteria={
                "required_skills": [
                    "Git and GitHub",
                    "React.js",
                    "Problem Solving",
                    "REST API",
                    "JavaScript",
                    "PostgreSQL",
                ],
                "minimum_experience_years": None,
                "required_education": None,
                "resume_score_threshold": 85,
            },
        )

        self.assertEqual(result["resume_score"], 100)
        self.assertEqual(result["screening_status"], "shortlisted")
        self.assertEqual(
            [skill["name"] for skill in result["matched_skills"]],
            [
                "Git and GitHub",
                "React.js",
                "Problem Solving",
                "REST API",
                "JavaScript",
                "PostgreSQL",
            ],
        )
        self.assertEqual(result["missing_skills"], [])
        self.assertTrue(
            all(
                skill["evidence"] in resume_text
                for skill in result["matched_skills"]
            )
        )

    def test_education_is_recovered_from_exact_resume_evidence(self) -> None:
        resume_text = (
            "Python. Education: B.Tech \u2013 Artificial Intelligence & Data Science."
        )
        result = _verified_screening(
            {
                "skills": [],
                "experience": None,
                "education": [],
            },
            resume_text=resume_text,
            criteria={
                "required_skills": ["Python"],
                "minimum_experience_years": 0,
                "required_education": (
                    "B.Tech / BE in Computer Science, IT, AI & Data Science "
                    "or equivalent."
                ),
                "resume_score_threshold": 85,
            },
        )

        self.assertEqual(result["resume_score"], 100)
        self.assertEqual(result["screening_status"], "shortlisted")
        self.assertIsNone(result["screening_evidence"]["experience_years"])
        self.assertIn(
            "No minimum experience is required.",
            result["screening_reasons"],
        )
        self.assertEqual(
            result["screening_evidence"]["education"],
            [
                {
                    "qualification": (
                        "B.Tech \u2013 Artificial Intelligence & Data Science"
                    ),
                    "evidence": (
                        "B.Tech \u2013 Artificial Intelligence & Data Science"
                    ),
                }
            ],
        )

    def test_unverified_required_education_returns_incomplete_without_score(
        self,
    ) -> None:
        with self.assertRaisesRegex(
            IncompleteResumeScreening,
            "Required education could not be verified",
        ):
            _verified_screening(
                {
                    "skills": [{"name": "Python", "evidence": "Python"}],
                    "experience": None,
                    "education": [],
                },
                resume_text="Python is used in my projects.",
                criteria={
                    "required_skills": ["Python"],
                    "minimum_experience_years": 0,
                    "required_education": "B.Tech in Computer Science.",
                    "resume_score_threshold": 85,
                },
            )

    def test_degree_and_field_must_be_in_the_same_education_evidence(self) -> None:
        resume_text = (
            "Python. B.Tech in Electrical Engineering. "
            "AI & Data Science used in a project."
        )
        with self.assertRaisesRegex(
            IncompleteResumeScreening,
            "Required education could not be verified",
        ):
            _verified_screening(
                {
                    "skills": [{"name": "Python", "evidence": "Python"}],
                    "experience": None,
                    "education": [
                        {
                            "qualification": "B.Tech in Electrical Engineering",
                            "evidence": resume_text,
                        }
                    ],
                },
                resume_text=resume_text,
                criteria={
                    "required_skills": ["Python"],
                    "minimum_experience_years": 0,
                    "required_education": (
                        "B.Tech / BE in Computer Science, IT, AI & Data Science "
                        "or equivalent."
                    ),
                    "resume_score_threshold": 85,
                },
            )

    def test_resume_scores_follow_actual_required_skill_matches(self) -> None:
        required_skills = [f"Skill {index}" for index in range(1, 14)]
        resume_skills = [
            {"name": skill, "evidence": skill}
            for skill in required_skills[:12]
        ]
        result = _verified_screening(
            {
                "skills": resume_skills,
                "experience": None,
                "education": [],
            },
            resume_text=" ".join(required_skills[:12]),
            criteria={
                "required_skills": required_skills,
                "minimum_experience_years": None,
                "required_education": None,
                "resume_score_threshold": 85,
            },
        )

        self.assertEqual(result["resume_score"], 92)
        self.assertTrue(result["eligible_for_interview"])

    def test_case_insensitive_duplicate_requirements_do_not_inflate_score(self) -> None:
        result = _verified_screening(
            {
                "skills": [{"name": "Python", "evidence": "Python"}],
                "experience": None,
                "education": [],
            },
            resume_text="Python is used in my projects.",
            criteria={
                "required_skills": ["Python", "python"],
                "minimum_experience_years": None,
                "required_education": None,
                "resume_score_threshold": 85,
            },
        )

        self.assertEqual(result["resume_score"], 100)
        self.assertEqual(
            result["matched_skills"],
            [{"name": "Python", "evidence": "Python"}],
        )

    def test_no_verified_job_evidence_is_incomplete_not_a_zero_score(self) -> None:
        with self.assertRaises(IncompleteResumeScreening):
            _verified_screening(
                {
                    "skills": [],
                    "experience": None,
                    "education": [],
                    "projects": [],
                    "certifications": [],
                },
                resume_text="A readable resume with no extractable evidence.",
                criteria={
                    "required_skills": ["Python"],
                    "minimum_experience_years": None,
                    "required_education": None,
                    "resume_score_threshold": 85,
                },
            )

    def test_pipeline_never_marks_missing_score_as_passed_or_rejected(self) -> None:
        workflow = {
            "id": "00000000-0000-4000-8000-000000000001",
            "application_id": "APP-TEST",
            "job_id": "JOB-TEST",
            "job_snapshot": {"title": "Engineer"},
            "status": "failed",
            "created_at": "2026-12-19T00:00:00+00:00",
            "resume_score": None,
            "screening_status": "needs_hr_review",
            "screening_evidence": {
                "eligible_for_assessment": True,
                "criteria": {"resume_score_threshold": 85},
            },
            "screening_reasons": [
                "Resume screening did not complete; HR review is required."
            ],
        }

        candidate = _pipeline_candidate(
            workflow,
            {
                "candidate_name": "Candidate",
                "email": "candidate@example.test",
                "resume_attachment": "/private/files/resume.pdf",
            },
        )

        self.assertEqual(candidate.screening_status, "needs_hr_review")
        self.assertEqual(candidate.status, "needs_hr_review")
        self.assertIsNone(candidate.resume_score)
        self.assertFalse(candidate.eligible_for_assessment)

    def test_pipeline_rejects_only_with_a_valid_below_threshold_score(self) -> None:
        workflow = {
            "id": "00000000-0000-4000-8000-000000000001",
            "application_id": "APP-TEST",
            "job_id": "JOB-TEST",
            "job_snapshot": {"title": "Engineer"},
            "status": "needs_hr_review",
            "created_at": "2026-12-19T00:00:00+00:00",
            "resume_score": 0,
            "screening_status": "rejected",
            "screening_evidence": {
                "eligible_for_assessment": False,
                "criteria": {"resume_score_threshold": 85},
            },
            "screening_reasons": ["No required skill evidence matched."],
        }

        candidate = _pipeline_candidate(
            workflow,
            {
                "candidate_name": "Candidate",
                "email": "candidate@example.test",
                "resume_attachment": "/private/files/resume.pdf",
            },
        )

        self.assertEqual(candidate.screening_status, "rejected")
        self.assertEqual(candidate.status, "completed")
        self.assertEqual(candidate.resume_score, 0)
        self.assertFalse(candidate.eligible_for_assessment)

    def test_screening_persistence_uses_distinct_outcome_states(self) -> None:
        connection = MagicMock()
        connection.__enter__.return_value = connection

        with patch(
            "app.database.connect_database",
            return_value=connection,
        ):
            database.save_screening_result(
                workflow_id="workflow-rejected",
                resume_score=42,
                matched_skills=[],
                missing_skills=["Python"],
                screening_reasons=["Below the configured threshold."],
                screening_evidence={"eligible_for_assessment": False},
                eligible_for_interview=False,
                screening_status="rejected",
            )

        update_parameters = connection.execute.call_args_list[0].args[1]
        self.assertEqual(update_parameters[0], "completed")
        self.assertEqual(
            update_parameters[6],
            "Not Qualified for Aptitude",
        )
        self.assertEqual(update_parameters[7], "rejected")

    def test_exact_85_percent_is_eligible(self) -> None:
        required_skills = [f"Skill {index}" for index in range(1, 21)]
        result = _verified_screening(
            {
                "skills": [
                    {"name": skill, "evidence": skill}
                    for skill in required_skills[:17]
                ],
                "experience": None,
                "education": [],
            },
            resume_text=" ".join(required_skills[:17]),
            criteria={
                "required_skills": required_skills,
                "minimum_experience_years": None,
                "required_education": None,
                "resume_score_threshold": 85,
            },
        )

        self.assertEqual(result["resume_score"], 85)
        self.assertTrue(result["eligible_for_interview"])

    def test_recruitment_status_mapping_uses_supported_frappe_values(self) -> None:
        self.assertEqual(
            map_frontend_status_to_frappe("Shortlisted for Aptitude"),
            "Screening",
        )
        self.assertEqual(
            map_frontend_status_to_frappe("Not Qualified for Aptitude"),
            "Rejected",
        )
        self.assertEqual(
            map_frontend_status_to_frappe("Shortlisted for AI Interview"),
            "Interviewing",
        )
        self.assertEqual(map_frontend_status_to_frappe("Accepted"), "Offered")

    def test_missing_mandatory_experience_stays_for_hr_review(self) -> None:
        with self.assertRaisesRegex(
            IncompleteResumeScreening,
            "Required experience could not be verified",
        ):
            _verified_screening(
                {
                    "skills": [{"name": "Python", "evidence": "Python"}],
                    "experience": None,
                    "education": [],
                },
                resume_text="Python is used in my projects.",
                criteria={
                    "required_skills": ["Python"],
                    "minimum_experience_years": 2,
                    "required_education": None,
                    "resume_score_threshold": 50,
                },
            )

    def test_uncertain_screening_does_not_send_rejection_email(self) -> None:
        workflow = {
            "id": "workflow-uncertain",
            "application_id": "APP-UNCERTAIN",
            "job_id": "JOB-UNCERTAIN",
            "job_snapshot": {"title": "Engineer"},
        }
        criteria = {
            "required_skills": ["Python"],
            "minimum_experience_years": 2,
            "required_education": None,
            "resume_score_threshold": 85,
            "aptitude_passing_percentage": 70,
            "mcq_question_count": 20,
            "coding_question_count": 2,
        }
        material = SimpleNamespace(
            applicant_id="APP-UNCERTAIN",
            applicant_name="Candidate",
            email="candidate@example.test",
            phone="",
            resume_filename="resume.pdf",
            resume_content=b"resume",
        )
        with (
            patch(
                "app.services.ai_recruitment.database.get_job_criteria",
                return_value=criteria,
            ),
            patch(
                "app.services.ai_recruitment.get_application_material",
                new_callable=AsyncMock,
                return_value=material,
            ),
            patch(
                "app.services.ai_recruitment.update_candidate_application_status",
                new_callable=AsyncMock,
            ) as update_status,
            patch(
                "app.services.ai_recruitment.extract_resume_text",
                return_value="Python project experience",
            ),
            patch(
                "app.services.ai_recruitment.remove_personal_details",
                return_value="Python project experience",
            ),
            patch(
                "app.services.ai_recruitment._ollama_json",
                new_callable=AsyncMock,
                return_value={
                    "skills": [{"name": "Python", "evidence": "Python"}],
                    "experience": None,
                    "education": [],
                    "projects": [],
                    "certifications": [],
                },
            ),
            patch(
                "app.services.ai_recruitment.database.save_screening_result"
            ) as save_result,
            patch(
                "app.services.ai_recruitment.database.mark_needs_hr_review"
            ) as mark_review,
            patch(
                "app.services.ai_recruitment.send_resume_rejection_once",
                new_callable=AsyncMock,
            ) as send_rejection,
        ):
            asyncio.run(_screen_workflow(workflow))

        save_result.assert_not_called()
        mark_review.assert_called_once()
        send_rejection.assert_not_awaited()
        self.assertEqual(update_status.await_args.kwargs["application_status"], "HR Review")

    def test_unexpected_worker_error_is_recorded_without_killing_worker_loop(self) -> None:
        workflow = {
            "id": "workflow-unexpected",
            "application_id": "APP-UNEXPECTED",
            "job_id": "JOB-UNEXPECTED",
        }
        with (
            patch(
                "app.services.ai_recruitment.database.reconcile_stale_email_deliveries"
            ),
            patch(
                "app.services.ai_recruitment.database.claim_workflow",
                side_effect=[workflow, asyncio.CancelledError()],
            ),
            patch(
                "app.services.ai_recruitment._screen_workflow",
                new_callable=AsyncMock,
                side_effect=RuntimeError("candidate@example.test private details"),
            ),
            patch(
                "app.services.ai_recruitment.database.set_workflow_failed"
            ) as set_failed,
            patch(
                "app.services.ai_recruitment.update_candidate_application_status",
                new_callable=AsyncMock,
            ) as update_status,
            self.assertLogs("app.services.ai_recruitment", level="ERROR") as logs,
        ):
            with self.assertRaises(asyncio.CancelledError):
                asyncio.run(process_pending_workflows())

        set_failed.assert_called_once_with(
            "workflow-unexpected",
            "unexpected_screening_error",
        )
        update_status.assert_awaited_once_with(
            applicant_id="APP-UNEXPECTED",
            job_id="JOB-UNEXPECTED",
            application_status="HR Review",
        )
        self.assertIn("RuntimeError", logs.output[0])
        self.assertNotIn("candidate@example.test", logs.output[0])

    def test_unsupported_doc_resume_is_sent_to_hr_review(self) -> None:
        workflow = {
            "id": "workflow-1",
            "application_id": "APP-1",
            "job_id": "JOB-1",
            "job_snapshot": {"title": "Engineer"},
        }
        criteria = {
            "required_skills": ["Python"],
            "resume_score_threshold": 85,
            "aptitude_passing_percentage": 70,
            "mcq_question_count": 20,
            "coding_question_count": 2,
            "minimum_experience_years": None,
            "required_education": None,
        }
        material = SimpleNamespace(
            applicant_id="APP-1",
            applicant_name="Candidate",
            email="candidate@example.test",
            resume_filename="resume.doc",
            resume_content=b"legacy Word document",
        )

        with (
            patch(
                "app.services.ai_recruitment.database.get_job_criteria",
                return_value=criteria,
            ),
            patch(
                "app.services.ai_recruitment.get_application_material",
                new_callable=AsyncMock,
                return_value=material,
            ),
            patch(
                "app.services.ai_recruitment.database.mark_needs_hr_review"
            ) as mark_review,
            patch(
                "app.services.ai_recruitment.update_candidate_application_status",
                new_callable=AsyncMock,
            ) as sync_status,
        ):
            asyncio.run(_screen_workflow(workflow))

        mark_review.assert_called_once_with(
            "workflow-1",
            "AI screening supports PDF and DOCX resumes.",
            error_code="resume_parse_failed",
        )
        self.assertEqual(sync_status.await_count, 2)
        self.assertEqual(
            sync_status.await_args_list[0].kwargs["application_status"],
            "Resume Screening",
        )
        self.assertEqual(
            sync_status.await_args_list[1].kwargs["application_status"],
            "HR Review",
        )

    def test_empty_model_evidence_is_needs_review_without_email(self) -> None:
        workflow = {
            "id": "workflow-empty-evidence",
            "application_id": "APP-EMPTY-EVIDENCE",
            "job_id": "JOB-EMPTY-EVIDENCE",
            "job_snapshot": {
                "title": "Engineer",
                "description": "Required skills: Python.",
            },
        }
        criteria = {
            "required_skills": ["Python"],
            "minimum_experience_years": None,
            "required_education": None,
            "resume_score_threshold": 85,
            "aptitude_passing_percentage": 70,
            "mcq_question_count": 20,
            "coding_question_count": 2,
        }
        material = SimpleNamespace(
            applicant_id="APP-EMPTY-EVIDENCE",
            applicant_name="Candidate",
            email="candidate@example.test",
            phone="",
            resume_filename="resume.pdf",
            resume_content=b"resume",
        )
        with (
            patch(
                "app.services.ai_recruitment.database.get_job_criteria",
                return_value=criteria,
            ),
            patch(
                "app.services.ai_recruitment.get_application_material",
                new_callable=AsyncMock,
                return_value=material,
            ),
            patch(
                "app.services.ai_recruitment.update_candidate_application_status",
                new_callable=AsyncMock,
            ) as update_status,
            patch(
                "app.services.ai_recruitment.extract_resume_text",
                return_value="A readable resume with no extractable evidence.",
            ),
            patch(
                "app.services.ai_recruitment.remove_personal_details",
                return_value="A readable resume with no extractable evidence.",
            ),
            patch(
                "app.services.ai_recruitment._ollama_json",
                new_callable=AsyncMock,
                return_value={
                    "skills": [],
                    "experience": None,
                    "education": [],
                    "projects": [],
                    "certifications": [],
                },
            ),
            patch(
                "app.services.ai_recruitment.database.mark_needs_hr_review"
            ) as mark_review,
            patch(
                "app.services.ai_recruitment.database.save_screening_result"
            ) as save_result,
            patch(
                "app.services.ai_recruitment.send_resume_rejection_once",
                new_callable=AsyncMock,
            ) as send_rejection,
            patch(
                "app.services.ai_recruitment._ensure_aptitude_invitation",
                new_callable=AsyncMock,
            ) as ensure_invitation,
        ):
            asyncio.run(_screen_workflow(workflow))

        mark_review.assert_called_once_with(
            "workflow-empty-evidence",
            "Resume screening produced no verifiable job-related skill evidence; "
            "HR review is required.",
            error_code="screening_evidence_incomplete",
        )
        save_result.assert_not_called()
        send_rejection.assert_not_awaited()
        ensure_invitation.assert_not_awaited()
        self.assertEqual(update_status.await_count, 2)
        self.assertEqual(
            update_status.await_args.kwargs["application_status"],
            "HR Review",
        )

    def test_candidate_below_threshold_does_not_get_an_assessment_invitation(self) -> None:
        workflow = {
            "id": "workflow-2",
            "application_id": "APP-2",
            "job_id": "JOB-2",
            "job_snapshot": {"title": "Engineer", "description": "Python role"},
        }
        criteria = {
            "required_skills": ["Python", "Rust", "SQL", "Docker", "FastAPI"],
            "resume_score_threshold": 85,
            "aptitude_passing_percentage": 70,
            "mcq_question_count": 20,
            "coding_question_count": 2,
            "minimum_experience_years": None,
            "required_education": None,
        }
        material = SimpleNamespace(
            applicant_id="APP-2",
            applicant_name="Candidate",
            email="candidate@example.test",
            resume_filename="resume.pdf",
            resume_content=b"resume",
        )
        with (
            patch(
                "app.services.ai_recruitment.database.get_job_criteria",
                return_value=criteria,
            ),
            patch(
                "app.services.ai_recruitment.get_application_material",
                new_callable=AsyncMock,
                return_value=material,
            ),
            patch(
                "app.services.ai_recruitment.extract_resume_text",
                return_value="Python SQL Docker experience",
            ),
            patch(
                "app.services.ai_recruitment.remove_personal_details",
                return_value="Python SQL Docker experience",
            ),
            patch(
                "app.services.ai_recruitment._ollama_json",
                new_callable=AsyncMock,
                return_value={
                    "skills": [
                        {"name": "Python", "evidence": "Python"},
                        {"name": "SQL", "evidence": "SQL"},
                        {"name": "Docker", "evidence": "Docker"},
                    ],
                    "experience": None,
                    "education": [],
                    "projects": [],
                },
            ),
            patch(
                "app.services.ai_recruitment.database.save_screening_result"
            ) as save_result,
            patch(
                "app.services.ai_recruitment.send_resume_rejection_once",
                new_callable=AsyncMock,
                return_value="sent",
            ) as send_rejection,
            patch(
                "app.services.ai_recruitment._ensure_aptitude_invitation",
                new_callable=AsyncMock,
            ) as ensure_invitation,
            patch(
                "app.services.ai_recruitment.update_candidate_application_status",
                new_callable=AsyncMock,
            ) as sync_status,
        ):
            asyncio.run(_screen_workflow(workflow))

        self.assertEqual(save_result.call_args.kwargs["resume_score"], 60)
        self.assertFalse(save_result.call_args.kwargs["eligible_for_interview"])
        ensure_invitation.assert_not_awaited()
        send_rejection.assert_awaited_once_with(
            applicant_id="APP-2",
            workflow_id="workflow-2",
            email="candidate@example.test",
            candidate_name="Candidate",
            job_title="Engineer",
            resume_score=60,
        )
        self.assertEqual(sync_status.await_count, 2)
        self.assertEqual(
            sync_status.await_args_list[0].kwargs["application_status"],
            "Resume Screening",
        )
        self.assertEqual(
            sync_status.await_args_list[1].kwargs["application_status"],
            "Not Qualified for Aptitude",
        )

    def test_missing_job_criteria_are_derived_and_saved_for_new_job(self) -> None:
        workflow = {
            "id": "workflow-new",
            "application_id": "APP-NEW",
            "job_id": "JOB-NEW",
            "job_snapshot": {
                "title": "Python Engineer",
                "description": "Required skills: Python and PostgreSQL.",
            },
        }
        material = SimpleNamespace(
            applicant_id="APP-NEW",
            applicant_name="Candidate",
            email="candidate@example.test",
            phone="9876543210",
            resume_filename="resume.pdf",
            resume_content=b"resume",
        )
        derived = {
            "required_skills": ["Python", "PostgreSQL"],
            "minimum_experience_years": None,
            "required_education": None,
            "resume_score_threshold": 85,
            "aptitude_passing_percentage": 70,
            "interview_passing_percentage": 70,
            "mcq_question_count": 20,
            "coding_question_count": 2,
            "coding_language": "Python",
            "enable_resume_based_interview": True,
            "final_recommendation_thresholds": {
                "strongly_recommended": 90,
                "recommended": 75,
                "further_assessment": 60,
            },
        }
        with (
            patch(
                "app.services.ai_recruitment.database.get_job_criteria",
                return_value=None,
            ),
            patch(
                "app.services.ai_recruitment._derive_default_job_criteria",
                new_callable=AsyncMock,
                return_value=derived,
            ) as derive,
            patch(
                "app.services.ai_recruitment.database.save_job_criteria",
                return_value={"job_id": "JOB-NEW", **derived, "enabled": True},
            ) as save_criteria,
            patch(
                "app.services.ai_recruitment.get_application_material",
                new_callable=AsyncMock,
                return_value=material,
            ),
            patch(
                "app.services.ai_recruitment.extract_resume_text",
                return_value="Python PostgreSQL",
            ),
            patch(
                "app.services.ai_recruitment.remove_personal_details",
                return_value="Python PostgreSQL",
            ),
            patch(
                "app.services.ai_recruitment._ollama_json",
                new_callable=AsyncMock,
                return_value={
                    "skills": [
                        {"name": "Python", "evidence": "Python"},
                        {"name": "PostgreSQL", "evidence": "PostgreSQL"},
                    ],
                    "experience": None,
                    "education": [],
                    "projects": [],
                    "certifications": [],
                },
            ),
            patch(
                "app.services.ai_recruitment.database.save_screening_result"
            ) as save_result,
            patch(
                "app.services.ai_recruitment.update_candidate_application_status",
                new_callable=AsyncMock,
            ),
            patch(
                "app.services.ai_recruitment._ensure_aptitude_invitation",
                new_callable=AsyncMock,
            ) as ensure_invitation,
        ):
            asyncio.run(_screen_workflow(workflow))

        derive.assert_awaited_once_with(workflow["job_snapshot"])
        save_criteria.assert_called_once_with(
            job_id="JOB-NEW",
            criteria=derived,
            updated_by="system",
        )
        self.assertEqual(save_result.call_args.kwargs["resume_score"], 100)
        ensure_invitation.assert_awaited_once()

    def test_assessment_invitation_uses_existing_public_candidate_route(self) -> None:
        workflow = {
            "id": "workflow-1",
            "job_snapshot": {"title": "Engineer"},
        }
        criteria = {
            "mcq_question_count": 23,
            "coding_question_count": 2,
            "aptitude_passing_percentage": 40,
        }
        existing_session = {
            "id": "session-1",
            "status": "pending_invitation",
            "expires_at": "2030-01-01T00:00:00+00:00",
            "questions": [{"id": "q1"}, {"id": "q2"}],
            "coding_questions": [{"id": "c1"}],
        }
        sender = AsyncMock(return_value="COMM-1")

        with (
            patch(
                "app.services.ai_recruitment.database.get_aptitude_session_for_workflow",
                return_value=existing_session,
            ),
            patch(
                "app.services.ai_recruitment._create_aptitude_token",
                return_value="signed-token",
            ),
            patch(
                "app.services.ai_recruitment.get_settings",
                return_value=SimpleNamespace(
                    public_frontend_url="https://careers.example"
                ),
            ),
            patch(
                "app.services.ai_recruitment.database.get_email_delivery",
                return_value=None,
            ),
            patch(
                "app.services.ai_recruitment.database.claim_email_delivery",
                return_value=True,
            ),
            patch(
                "app.services.ai_recruitment.database.finish_email_delivery"
            ),
            patch(
                "app.services.ai_recruitment.send_aptitude_invitation",
                sender,
            ),
            patch(
                "app.services.ai_recruitment.database.mark_aptitude_invited"
            ),
        ):
            asyncio.run(
                _ensure_aptitude_invitation(
                    workflow=workflow,
                    criteria=criteria,
                    applicant_id="APP-1",
                    email="candidate@example.test",
                    candidate_name="Candidate",
                    resume_score=92,
                )
            )

        self.assertEqual(
            sender.await_args.kwargs["exam_url"],
            "https://careers.example/candidate/aptitude#signed-token",
        )
        self.assertEqual(sender.await_args.kwargs["mcq_question_count"], 2)
        self.assertEqual(sender.await_args.kwargs["coding_question_count"], 1)
        self.assertEqual(sender.await_args.kwargs["passing_percentage"], 40)
        self.assertEqual(sender.await_args.kwargs["resume_score"], 92)
        self.assertEqual(sender.await_args.kwargs["deadline"], "2030-01-01T00:00:00+00:00")

    def test_confirmed_email_failure_can_be_retried_without_duplicate_send(self) -> None:
        sender = AsyncMock(
            return_value=SMTPDeliveryResult(
                provider_reference="smtp-2",
                tls_used=True,
                authentication_used=True,
                provider_response="250 queued as message-2",
            )
        )
        delivery = {
            "status": "failed",
            "error_code": "provider_confirmed_not_delivered",
            "retry_count": 1,
        }
        with (
            patch(
                "app.services.ai_recruitment.database.get_email_delivery",
                side_effect=[delivery, {"status": "sent"}],
            ),
            patch(
                "app.services.ai_recruitment.database.claim_email_delivery",
                return_value=True,
            ),
            patch(
                "app.services.ai_recruitment.database.finish_email_delivery"
            ) as finish,
        ):
            first_result = asyncio.run(
                _deliver_email_once(
                    application_id="APP-1",
                    workflow_id="workflow-1",
                    email_type="aptitude_invitation",
                    sender=sender,
                )
            )
            second_result = asyncio.run(
                _deliver_email_once(
                    application_id="APP-1",
                    workflow_id="workflow-1",
                    email_type="aptitude_invitation",
                    sender=sender,
                )
            )

        self.assertEqual(first_result, "sent")
        self.assertEqual(second_result, "sent")
        sender.assert_awaited_once()
        finish.assert_called_once_with(
            application_id="APP-1",
            email_type="aptitude_invitation",
            provider_reference="smtp-2",
            provider_status="accepted",
            provider_response="250 queued as message-2",
        )

    def test_confirmed_provider_failure_is_recorded_with_communication_reference(self) -> None:
        sender = AsyncMock(
            side_effect=FrappeEmailDeliveryError(
                "Frappe reported that the email was not delivered.",
                provider_reference="COMM-4",
                confirmed_not_delivered=True,
            )
        )
        with (
            patch(
                "app.services.ai_recruitment.database.get_email_delivery",
                return_value=None,
            ),
            patch(
                "app.services.ai_recruitment.database.claim_email_delivery",
                return_value=True,
            ),
            patch(
                "app.services.ai_recruitment.database.finish_email_delivery"
            ) as finish,
        ):
            result = asyncio.run(
                _deliver_email_once(
                    application_id="APP-4",
                    workflow_id="workflow-4",
                    email_type="aptitude_invitation",
                    sender=sender,
                )
            )

        self.assertEqual(result, "failed")
        finish.assert_called_once_with(
            application_id="APP-4",
            email_type="aptitude_invitation",
            provider_reference="COMM-4",
            provider_response=None,
            error_code="provider_confirmed_not_delivered",
        )

    def test_rejects_non_descending_recommendation_thresholds(self) -> None:
        with self.assertRaises(ValueError):
            JobCriteriaInput.model_validate(
                {
                    "required_skills": ["Python"],
                    "resume_score_threshold": 60,
                    "final_recommendation_thresholds": {
                        "strongly_recommended": 60,
                        "recommended": 70,
                        "further_assessment": 50,
                    },
                }
            )

    def test_job_criteria_default_to_configured_recruitment_rounds(self) -> None:
        criteria = JobCriteriaInput.model_validate(
            {
                "required_skills": ["Python"],
                "resume_score_threshold": 85,
                "final_recommendation_thresholds": {
                    "strongly_recommended": 90,
                    "recommended": 75,
                    "further_assessment": 60,
                },
            }
        )

        self.assertEqual(criteria.aptitude_passing_percentage, 70)
        self.assertEqual(criteria.interview_passing_percentage, 70)
        self.assertEqual(criteria.mcq_question_count, 20)
        self.assertEqual(criteria.coding_question_count, 2)
        self.assertEqual(criteria.coding_language, "Python")
        self.assertTrue(criteria.enable_resume_based_interview)

    def test_job_criteria_reject_unsupported_coding_configuration(self) -> None:
        data = {
            "required_skills": ["Python"],
            "resume_score_threshold": 85,
            "coding_language": "JavaScript",
            "final_recommendation_thresholds": {
                "strongly_recommended": 90,
                "recommended": 75,
                "further_assessment": 60,
            },
        }

        with self.assertRaises(ValueError):
            JobCriteriaInput.model_validate(data)

    def test_criteria_save_accepts_a_draft_job_without_frappe_public_lookup(self) -> None:
        criteria = {
            "required_skills": ["Python"],
            "minimum_experience_years": None,
            "required_education": None,
            "resume_score_threshold": 85,
            "aptitude_passing_percentage": 70,
            "interview_passing_percentage": 70,
            "mcq_question_count": 20,
            "coding_question_count": 2,
            "coding_language": "Python",
            "enable_resume_based_interview": True,
            "final_recommendation_thresholds": {
                "strongly_recommended": 90,
                "recommended": 75,
                "further_assessment": 60,
            },
        }
        stored = {"job_id": "JOB-DRAFT-1", **criteria, "enabled": True}

        with (
            patch(
                "app.routes.ai_recruitment.require_hr_user",
                new_callable=AsyncMock,
                return_value="hr@example.com",
            ),
            patch(
                "app.routes.ai_recruitment.database.save_job_criteria",
                return_value=stored,
            ) as save_criteria,
        ):
            response = TestClient(app).put(
                "/api/hr/ai-recruitment/jobs/JOB-DRAFT-1/criteria",
                json=criteria,
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["job_id"], "JOB-DRAFT-1")
        self.assertEqual(response.json()["interview_passing_percentage"], 70)
        save_criteria.assert_called_once()

    def test_hr_recommendations_require_a_session(self) -> None:
        response = TestClient(app).get("/api/hr/ai-recruitment/recommendations")

        self.assertEqual(response.status_code, 401)

    def test_hr_pipeline_report_resume_and_decisions_require_a_session(self) -> None:
        client = TestClient(app)
        workflow_id = "00000000-0000-4000-8000-000000000001"

        self.assertEqual(
            client.get("/api/hr/ai-recruitment/workflows").status_code,
            401,
        )
        self.assertEqual(
            client.get(
                f"/api/hr/ai-recruitment/workflows/{workflow_id}"
            ).status_code,
            401,
        )
        self.assertEqual(
            client.get(
                f"/api/hr/ai-recruitment/workflows/{workflow_id}/resume"
            ).status_code,
            401,
        )
        self.assertEqual(
            client.put(
                f"/api/hr/ai-recruitment/workflows/{workflow_id}/decision",
                json={"decision": "accepted", "remarks": ""},
            ).status_code,
            401,
        )
        self.assertEqual(
            client.get(
                "/api/hr/ai-recruitment/interviews/overview"
            ).status_code,
            401,
        )
        self.assertEqual(
            client.post(
                f"/api/hr/ai-recruitment/workflows/{workflow_id}/interview/start",
                json={},
            ).status_code,
            401,
        )

    def test_hr_candidate_role_cannot_read_hr_recommendations(self) -> None:
        class FakeSessionClient:
            async def __aenter__(self) -> "FakeSessionClient":
                return self

            async def __aexit__(self, *_: object) -> None:
                return None

            async def get(self, *_: object, **__: object):
                import httpx

                return httpx.Response(
                    200,
                    json={
                        "authenticated": True,
                        "user": "candidate@example.com",
                        "roles": ["Candidate"],
                    },
                    request=httpx.Request("GET", "http://bff.test/api/auth/session"),
                )

        with patch(
            "app.services.hr_session.httpx.AsyncClient",
            return_value=FakeSessionClient(),
        ):
            response = TestClient(app).get(
                "/api/hr/ai-recruitment/recommendations",
                headers={"Cookie": "bff_session=test-session"},
            )

        self.assertEqual(response.status_code, 403)

    def test_hr_acceptance_is_rejected_when_any_round_has_not_passed(self) -> None:
        from uuid import UUID

        workflow_id = UUID("00000000-0000-4000-8000-000000000001")
        with (
            patch(
                "app.routes.ai_recruitment.require_hr_user",
                new_callable=AsyncMock,
                return_value="hr@example.com",
            ),
            patch(
                "app.routes.ai_recruitment.database.save_recruitment_decision",
                side_effect=database.CandidateNotEligibleForShortlist(
                    "Candidate must pass the configured resume, assessment, and interview thresholds before HR can accept them."
                ),
            ),
        ):
            response = TestClient(app).put(
                f"/api/hr/ai-recruitment/workflows/{workflow_id}/decision",
                json={"decision": "accepted", "remarks": ""},
            )

        self.assertEqual(response.status_code, 409)
        self.assertIn("must pass", response.json()["detail"])

    def test_invalid_candidate_interview_link_is_not_accepted(self) -> None:
        response = TestClient(app).post(
            "/api/candidate/interviews/start",
            json={"token": "x" * 40},
        )

        self.assertEqual(response.status_code, 404)

    def test_answer_endpoint_marks_saved_response_when_evaluation_is_pending(self) -> None:
        with patch(
            "app.routes.ai_recruitment.submit_candidate_answer",
            new_callable=AsyncMock,
            side_effect=InterviewEvaluationPending("Answers were saved."),
        ):
            response = TestClient(app).post(
                "/api/candidate/interviews/answers",
                json={
                    "token": "x" * 40,
                    "question_id": "question-1",
                    "answer": "My submitted answer.",
                },
            )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json()["detail"],
            {
                "code": "interview_evaluation_pending",
                "message": "Answers were saved.",
            },
        )

    def test_interview_questions_are_grounded_in_resume_and_job(self) -> None:
        payload = {
            "questions": [
                {
                    "category": category,
                    "question": f"Question about {category}?",
                    "resume_evidence": evidence,
                }
                for category, evidence in (
                    ("resume", "Built a Python API"),
                    ("project", "Created a payroll dashboard"),
                    ("technical", None),
                    ("practical", None),
                    ("behavioral", None),
                    ("role-specific", None),
                )
            ]
        }
        with patch(
            "app.services.ai_recruitment._ollama_json",
            new=AsyncMock(return_value=payload),
        ) as generate:
            questions = asyncio.run(
                _generate_interview_questions(
                    job_snapshot={
                        "title": "Python Engineer",
                        "description": "Build APIs.",
                    },
                    criteria={"required_skills": ["Python"]},
                    resume_text="Built a Python API. Created a payroll dashboard.",
                )
            )

        self.assertEqual(len(questions), 6)
        self.assertEqual(questions[0]["resume_evidence"], "Built a Python API")
        self.assertIn("Build APIs.", generate.await_args.args[0])

    def test_hr_cannot_start_interview_before_server_verified_eligibility(self) -> None:
        from uuid import UUID

        with patch(
            "app.services.ai_recruitment.database.get_eligible_interview_workflow",
            return_value=None,
        ):
            with self.assertRaises(CandidateNotEligibleForInterview):
                asyncio.run(
                    start_hr_interview(
                        UUID("00000000-0000-4000-8000-000000000001")
                    )
                )


if __name__ == "__main__":
    unittest.main()
