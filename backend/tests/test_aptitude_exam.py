import asyncio
import unittest
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import database
from app.main import app
from app.schemas.ai_recruitment import CandidateAptitudeAnswer
from app.services.ai_recruitment import (
    AIRecruitmentUnavailable,
    _generate_coding_questions,
    _create_interview_token,
    _generate_aptitude_questions,
    _verify_interview_token,
    calculate_assessment_score,
    process_expired_aptitude_exams,
)


def valid_questions(count: int = 20) -> list[dict[str, object]]:
    return [
        {
            "question": f"Role question {index}",
            "options": [
                f"Option {index} A",
                f"Option {index} B",
                f"Option {index} C",
                f"Option {index} D",
            ],
            "correct_option": 2,
        }
        for index in range(1, count + 1)
    ]


class AptitudeQuestionGenerationTests(unittest.IsolatedAsyncioTestCase):
    async def test_generates_configured_mcq_count_with_four_choices(self) -> None:
        with patch(
            "app.services.ai_recruitment._ollama_json",
            new=AsyncMock(return_value={"questions": valid_questions()}),
        ) as generate:
            questions = await _generate_aptitude_questions(
                job_snapshot={
                    "title": "Data Engineer",
                    "description": "Build data pipelines.",
                },
                criteria={
                    "required_skills": ["Python", "SQL"],
                    "mcq_question_count": 20,
                },
            )

        self.assertEqual(len(questions), 20)
        self.assertEqual(len(questions[0]["options"]), 4)
        self.assertEqual(questions[0]["correct_option"], 2)
        self.assertEqual(questions[-1]["id"], "q20")
        self.assertIn("Data Engineer", generate.await_args.args[0])

    async def test_rejects_question_count_outside_job_configuration(self) -> None:
        with patch(
            "app.services.ai_recruitment._ollama_json",
            new=AsyncMock(return_value={"questions": valid_questions(19)}),
        ):
            with self.assertRaises(AIRecruitmentUnavailable):
                await _generate_aptitude_questions(
                    job_snapshot={"title": "Data Engineer"},
                    criteria={
                        "required_skills": ["Python"],
                        "mcq_question_count": 20,
                    },
                )

    async def test_rejects_ambiguous_or_invalid_question_options(self) -> None:
        questions = valid_questions()
        questions[0]["options"] = ["same", "same", "other", "last"]
        with patch(
            "app.services.ai_recruitment._ollama_json",
            new=AsyncMock(return_value={"questions": questions}),
        ):
            with self.assertRaises(AIRecruitmentUnavailable):
                await _generate_aptitude_questions(
                    job_snapshot={"title": "Data Engineer"},
                    criteria={"required_skills": ["Python"]},
                )

    async def test_generates_configured_python_coding_prompts(self) -> None:
        with patch(
            "app.services.ai_recruitment._ollama_json",
            new=AsyncMock(
                return_value={
                    "questions": [
                        {"prompt": "Implement a queue.", "starter_code": "class Queue:"},
                        {"prompt": "Group records.", "starter_code": ""},
                    ]
                }
            ),
        ):
            questions = await _generate_coding_questions(
                job_snapshot={"title": "Data Engineer", "description": "Build pipelines."},
                criteria={"required_skills": ["Python"], "coding_question_count": 2},
            )

        self.assertEqual(len(questions), 2)
        self.assertEqual(questions[0]["id"], "c1")
        self.assertEqual(questions[0]["language"], "Python")


class AptitudeRequestValidationTests(unittest.TestCase):
    def test_selected_option_is_limited_to_four_choices(self) -> None:
        for option in range(4):
            payload = CandidateAptitudeAnswer(
                token="x" * 40,
                question_id="q1",
                selected_option=option,
            )
            self.assertEqual(payload.selected_option, option)

        with self.assertRaises(ValidationError):
            CandidateAptitudeAnswer(
                token="x" * 40,
                question_id="q1",
                selected_option=4,
            )

    def test_invalid_aptitude_token_is_not_accepted(self) -> None:
        response = TestClient(app).post(
            "/api/candidate/aptitude/start",
            json={"token": "x" * 40},
        )

        self.assertEqual(response.status_code, 404)


class AptitudeExpiryWorkerTests(unittest.IsolatedAsyncioTestCase):
    async def test_expired_attempt_is_scored_and_follow_up_is_processed(self) -> None:
        completed_session = {"id": "session-1", "status": "completed"}
        result = {
            "score": 9,
            "percentage": 60.0,
            "passed": True,
            "workflow_id": "workflow-1",
        }
        with (
            patch(
                "app.services.ai_recruitment.database.list_expired_aptitude_sessions",
                return_value=["session-1"],
            ),
            patch(
                "app.services.ai_recruitment.database.submit_aptitude_exam",
                return_value=result,
            ) as submit,
            patch(
                "app.services.ai_recruitment.database.get_aptitude_session_by_id",
                return_value=completed_session,
            ),
            patch(
                "app.services.ai_recruitment._deliver_aptitude_result",
                new=AsyncMock(),
            ) as deliver,
            patch(
                "app.services.ai_recruitment.asyncio.sleep",
                side_effect=asyncio.CancelledError,
            ),
        ):
            with self.assertRaises(asyncio.CancelledError):
                await process_expired_aptitude_exams()

        submit.assert_called_once_with("session-1")
        deliver.assert_awaited_once_with(completed_session, result)


class AptitudeScoringTests(unittest.TestCase):
    def test_server_score_uses_configured_percentage_and_question_count(self) -> None:
        for answered_count, expected_pass in ((14, True), (13, False)):
            questions = valid_questions(20)
            for index, question in enumerate(questions, start=1):
                question["id"] = f"q{index}"
            session = {
                "id": "session-1",
                "workflow_id": "workflow-1",
                "status": "in_progress",
                "questions": questions,
                "coding_questions": [],
                "job_id": "JOB-1",
                "passing_percentage": 70,
            }
            answers = [
                {"question_id": f"q{index}", "selected_option": 2}
                for index in range(1, answered_count + 1)
            ]

            class Cursor:
                def __init__(self, row=None, rows=None):
                    self.row = row
                    self.rows = rows or []

                def fetchone(self):
                    return self.row

                def fetchall(self):
                    return self.rows

            class Connection:
                def __enter__(self):
                    return self

                def __exit__(self, *_args):
                    return False

                def transaction(self):
                    return nullcontext()

                def execute(self, query, _params=None):
                    if "SELECT s.id, s.workflow_id" in query:
                        return Cursor(row=session)
                    if "SELECT question_id, selected_option" in query:
                        return Cursor(rows=answers)
                    return Cursor()

            with patch(
                "app.database.connect_database",
                return_value=Connection(),
            ):
                result = database.submit_aptitude_exam("session-1")

            self.assertEqual(result["score"], answered_count)
            self.assertEqual(
                result["percentage"],
                round(answered_count * 100 / 20, 2),
            )
            self.assertIs(result["passed"], expected_pass)

    def test_total_score_stays_unavailable_until_coding_scores_exist(self) -> None:
        self.assertIsNone(
            calculate_assessment_score(
                mcq_score=18,
                mcq_count=20,
                coding_scores=[None, None],
                coding_count=2,
            )
        )

    def test_total_score_combines_mcq_and_coding_question_scores(self) -> None:
        score = calculate_assessment_score(
            mcq_score=18,
            mcq_count=20,
            coding_scores=[100, 50],
            coding_count=2,
        )

        self.assertEqual(score, 88.64)


class InterviewEligibilityTests(unittest.TestCase):
    def test_interview_token_requires_recorded_aptitude_pass(self) -> None:
        session_id = str(uuid4())
        expiry = datetime.now(timezone.utc) + timedelta(days=1)
        settings = SimpleNamespace(
            require_frappe_credentials=lambda: (
                "https://frappe.example",
                "key",
                "secret",
            )
        )
        session = {
            "id": session_id,
            "expires_at": expiry,
            "status": "invited",
            "aptitude_passed": False,
        }
        with (
            patch("app.services.ai_recruitment.get_settings", return_value=settings),
            patch("app.services.ai_recruitment.database.get_interview_session", return_value=session),
        ):
            token = _create_interview_token(session_id, expiry)
            with self.assertRaises(AIRecruitmentUnavailable):
                _verify_interview_token(token)

            session["aptitude_passed"] = True
            self.assertEqual(_verify_interview_token(token), session)


if __name__ == "__main__":
    unittest.main()
