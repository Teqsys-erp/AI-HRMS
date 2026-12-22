from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.config import get_settings
from app.services.assessment_scoring import calculate_assessment_score


class DatabaseUnavailable(Exception):
    pass


class CandidateNotEligibleForShortlist(Exception):
    pass


def connect_database() -> psycopg.Connection:
    database_url = get_settings().database_url
    if database_url is None or not database_url.get_secret_value().strip():
        raise DatabaseUnavailable("AI recruitment storage is not configured.")
    try:
        return psycopg.connect(
            database_url.get_secret_value(),
            connect_timeout=5,
            row_factory=dict_row,
        )
    except psycopg.Error as error:
        raise DatabaseUnavailable(
            "AI recruitment storage is temporarily unavailable."
        ) from error


def save_job_criteria(
    *,
    job_id: str,
    criteria: dict[str, Any],
    updated_by: str,
) -> dict[str, Any]:
    with connect_database() as conn:
        conn.execute(
            """
            INSERT INTO ai_job_criteria (
                job_id, required_skills, minimum_experience_years,
                required_education, resume_score_threshold,
                aptitude_passing_percentage, interview_passing_percentage,
                mcq_question_count, coding_question_count, coding_language,
                enable_resume_based_interview, final_recommendation_thresholds,
                enabled, updated_by
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, TRUE, %s)
            ON CONFLICT (job_id) DO UPDATE SET
                required_skills = EXCLUDED.required_skills,
                minimum_experience_years = EXCLUDED.minimum_experience_years,
                required_education = EXCLUDED.required_education,
                resume_score_threshold = EXCLUDED.resume_score_threshold,
                aptitude_passing_percentage = EXCLUDED.aptitude_passing_percentage,
                interview_passing_percentage =
                    EXCLUDED.interview_passing_percentage,
                mcq_question_count = EXCLUDED.mcq_question_count,
                coding_question_count = EXCLUDED.coding_question_count,
                coding_language = EXCLUDED.coding_language,
                enable_resume_based_interview =
                    EXCLUDED.enable_resume_based_interview,
                final_recommendation_thresholds =
                    EXCLUDED.final_recommendation_thresholds,
                enabled = TRUE,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            """,
            (
                job_id,
                Jsonb(criteria["required_skills"]),
                criteria.get("minimum_experience_years"),
                criteria.get("required_education"),
                criteria["resume_score_threshold"],
                criteria.get("aptitude_passing_percentage", 70),
                criteria.get("interview_passing_percentage", 70),
                criteria.get("mcq_question_count", 20),
                criteria.get("coding_question_count", 2),
                criteria.get("coding_language", "Python"),
                criteria.get("enable_resume_based_interview", True),
                Jsonb(criteria["final_recommendation_thresholds"]),
                updated_by,
            ),
        )
        conn.execute(
            """
            UPDATE ai_recruitment_workflows
            SET status = 'pending', error_code = NULL, updated_at = now()
            WHERE job_id = %s AND status = 'needs_hr_review'
              AND error_code = 'job_criteria_not_configured'
            """,
            (job_id,),
        )
        conn.commit()
    return {"job_id": job_id, **criteria, "enabled": True}


def get_job_criteria(job_id: str) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            "SELECT * FROM ai_job_criteria WHERE job_id = %s AND enabled = TRUE",
            (job_id,),
        ).fetchone()
    return dict(row) if row else None


def create_aptitude_session(
    *,
    session_id: str,
    workflow_id: str,
    token_hash: str,
    questions: list[dict[str, Any]],
    expires_at: datetime,
    duration_seconds: int,
    coding_questions: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    with connect_database() as conn:
        with conn.transaction():
            conn.execute(
                """
                INSERT INTO ai_aptitude_sessions (
                    id, workflow_id, token_hash, status, questions,
                    coding_questions, duration_seconds, expires_at
                ) VALUES (%s, %s, %s, 'pending_invitation', %s, %s, %s, %s)
                ON CONFLICT (workflow_id) DO NOTHING
                """,
                (
                    session_id,
                    workflow_id,
                    token_hash,
                    Jsonb(questions),
                    Jsonb(coding_questions or []),
                    duration_seconds,
                    expires_at,
                ),
            )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'aptitude_pending_invitation',
                    recruitment_stage = 'Shortlisted for Aptitude',
                    updated_at = now()
                WHERE id = %s AND status IN ('processing', 'aptitude_pending_invitation')
                """,
                (workflow_id,),
            )
            row = conn.execute(
                """
                SELECT s.*, w.id AS workflow_id, w.application_id, w.job_id,
                       w.job_snapshot
                FROM ai_aptitude_sessions s
                JOIN ai_recruitment_workflows w ON w.id = s.workflow_id
                WHERE s.workflow_id = %s
                """,
                (workflow_id,),
            ).fetchone()
    if not row:
        raise DatabaseUnavailable("The aptitude session could not be saved.")
    return dict(row)


def get_aptitude_session_for_workflow(
    workflow_id: str,
) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            """
            SELECT s.*, w.id AS workflow_id, w.application_id, w.job_id,
                   w.job_snapshot
            FROM ai_aptitude_sessions s
            JOIN ai_recruitment_workflows w ON w.id = s.workflow_id
            WHERE s.workflow_id = %s
            """,
            (workflow_id,),
        ).fetchone()
    return dict(row) if row else None


def get_aptitude_session(token_hash: str) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            """
            SELECT s.*, w.id AS workflow_id, w.application_id, w.job_id,
                   w.job_snapshot, w.status AS workflow_status,
                   COALESCE(c.aptitude_passing_percentage, 60)
                       AS aptitude_passing_percentage
            FROM ai_aptitude_sessions s
            JOIN ai_recruitment_workflows w ON w.id = s.workflow_id
            LEFT JOIN ai_job_criteria c ON c.job_id = w.job_id
            WHERE s.token_hash = %s
            """,
            (token_hash,),
        ).fetchone()
    return dict(row) if row else None


def get_aptitude_session_by_id(session_id: str) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            """
            SELECT s.*, w.id AS workflow_id, w.application_id, w.job_id,
                   w.job_snapshot
            FROM ai_aptitude_sessions s
            JOIN ai_recruitment_workflows w ON w.id = s.workflow_id
            WHERE s.id = %s
            """,
            (session_id,),
        ).fetchone()
    return dict(row) if row else None


def list_expired_aptitude_sessions(limit: int = 50) -> list[str]:
    with connect_database() as conn:
        rows = conn.execute(
            """
            SELECT id
            FROM ai_aptitude_sessions
            WHERE status = 'in_progress'
              AND started_at + duration_seconds * interval '1 second' <= now()
            ORDER BY started_at
            LIMIT %s
            """,
            (limit,),
        ).fetchall()
    return [str(row["id"]) for row in rows]


def start_aptitude_exam(session_id: str) -> bool:
    with connect_database() as conn:
        with conn.transaction():
            row = conn.execute(
                """
                UPDATE ai_aptitude_sessions
                SET status = 'in_progress', started_at = COALESCE(started_at, now())
                WHERE id = %s AND status IN ('invited', 'in_progress')
                  AND expires_at > now()
                  AND (
                    started_at IS NULL
                    OR started_at + duration_seconds * interval '1 second' > now()
                  )
                RETURNING workflow_id
                """,
                (session_id,),
            ).fetchone()
            if not row:
                conn.execute(
                    """
                    UPDATE ai_aptitude_sessions
                    SET status = 'expired'
                    WHERE id = %s AND status IN ('invited', 'in_progress')
                      AND (
                        expires_at <= now()
                        OR started_at + duration_seconds * interval '1 second' <= now()
                      )
                    """,
                    (session_id,),
                )
                return False
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'aptitude_in_progress',
                    recruitment_stage = 'Aptitude In Progress',
                    updated_at = now()
                WHERE id = %s AND status IN ('aptitude_invited', 'aptitude_in_progress')
                """,
                (row["workflow_id"],),
            )
        return True


def save_aptitude_answer(
    *,
    session_id: str,
    question_id: str,
    selected_option: int,
) -> bool:
    with connect_database() as conn:
        result = conn.execute(
            """
            INSERT INTO ai_aptitude_answers (
                id, session_id, question_id, selected_option
            )
            SELECT %s, s.id, %s, %s
            FROM ai_aptitude_sessions s
            WHERE s.id = %s AND s.status = 'in_progress'
              AND s.started_at + s.duration_seconds * interval '1 second' > now()
            ON CONFLICT (session_id, question_id) DO UPDATE
            SET selected_option = EXCLUDED.selected_option, updated_at = now()
            """,
            (str(uuid4()), question_id, selected_option, session_id),
        )
        conn.commit()
    return result.rowcount == 1


def get_aptitude_answers(session_id: str) -> dict[str, int]:
    with connect_database() as conn:
        rows = conn.execute(
            """
            SELECT question_id, selected_option
            FROM ai_aptitude_answers
            WHERE session_id = %s
            """,
            (session_id,),
        ).fetchall()
    return {
        str(row["question_id"]): int(row["selected_option"])
        for row in rows
    }


def save_coding_submission(
    *,
    session_id: str,
    question_id: str,
    language: str,
    source_code: str,
) -> bool:
    with connect_database() as conn:
        result = conn.execute(
            """
            INSERT INTO ai_coding_submissions (
                id, session_id, question_id, language, source_code
            )
            SELECT %s, s.id, %s, %s, %s
            FROM ai_aptitude_sessions s
            WHERE s.id = %s AND s.status = 'in_progress'
              AND s.started_at + s.duration_seconds * interval '1 second' > now()
            ON CONFLICT (session_id, question_id) DO UPDATE
            SET language = EXCLUDED.language,
                source_code = EXCLUDED.source_code,
                status = 'pending_execution',
                score = NULL,
                evaluation = '{}'::jsonb,
                updated_at = now()
            """,
            (
                str(uuid4()),
                question_id,
                language,
                source_code,
                session_id,
            ),
        )
        conn.commit()
    return result.rowcount == 1


def get_coding_submissions(session_id: str) -> dict[str, dict[str, Any]]:
    with connect_database() as conn:
        rows = conn.execute(
            """
            SELECT question_id, language, source_code, status, score
            FROM ai_coding_submissions
            WHERE session_id = %s
            """,
            (session_id,),
        ).fetchall()
    return {str(row["question_id"]): dict(row) for row in rows}


def submit_aptitude_exam(session_id: str) -> dict[str, Any] | None:
    with connect_database() as conn:
        with conn.transaction():
            session = conn.execute(
                """
                SELECT s.id, s.workflow_id, s.status, s.questions,
                       s.coding_questions, s.started_at, s.duration_seconds,
                       w.job_id, COALESCE(c.aptitude_passing_percentage, 70)
                           AS passing_percentage
                FROM ai_aptitude_sessions s
                JOIN ai_recruitment_workflows w ON w.id = s.workflow_id
                LEFT JOIN ai_job_criteria c ON c.job_id = w.job_id
                WHERE s.id = %s
                FOR UPDATE OF s
                """,
                (session_id,),
            ).fetchone()
            if not session:
                return None
            if session["status"] == "completed":
                return {
                    "score": session["score"],
                    "mcq_score": session["score"],
                    "mcq_percentage": session["percentage"],
                    "percentage": session["total_score"] or session["percentage"],
                    "total_score": session["total_score"],
                    "passed": session["total_passed"]
                    if session["total_passed"] is not None
                    else session["passed"],
                    "status": "completed",
                    "workflow_id": str(session["workflow_id"]),
                }
            if session["status"] not in {"in_progress", "awaiting_code_scoring"}:
                return None

            answers = conn.execute(
                """
                SELECT question_id, selected_option
                FROM ai_aptitude_answers WHERE session_id = %s
                """,
                (session_id,),
            ).fetchall()
            answer_map = {
                str(row["question_id"]): int(row["selected_option"])
                for row in answers
            }
            questions = session["questions"]
            score = sum(
                answer_map.get(str(question["id"])) == int(question["correct_option"])
                for question in questions
            )
            mcq_percentage = round(score * 100 / len(questions), 2)
            coding_questions = session["coding_questions"] or []
            coding_rows = conn.execute(
                """
                SELECT question_id, status, score
                FROM ai_coding_submissions WHERE session_id = %s
                """,
                (session_id,),
            ).fetchall()
            coding_results = {
                str(row["question_id"]): row for row in coding_rows
            }
            if any(
                str(question["id"]) not in coding_results
                for question in coding_questions
            ):
                if (
                    session["status"] == "in_progress"
                    and session["started_at"] is not None
                    and session["started_at"]
                    + timedelta(
                        seconds=int(session["duration_seconds"])
                    )
                    <= datetime.now(session["started_at"].tzinfo)
                ):
                    conn.execute(
                        """
                        UPDATE ai_aptitude_sessions SET status = 'failed'
                        WHERE id = %s
                        """,
                        (session_id,),
                    )
                    conn.execute(
                        """
                        UPDATE ai_recruitment_workflows
                        SET status = 'assessment_failed',
                            recruitment_stage = 'Aptitude Failed',
                            updated_at = now()
                        WHERE id = %s
                        """,
                        (session["workflow_id"],),
                    )
                    return {
                        "status": "failed",
                        "score": score,
                        "mcq_score": score,
                        "mcq_percentage": mcq_percentage,
                        "percentage": None,
                        "total_score": None,
                        "passed": False,
                        "workflow_id": str(session["workflow_id"]),
                    }
                return None
            coding_scores = [
                int(coding_results[str(question["id"])]["score"])
                if coding_results[str(question["id"])]["status"] == "scored"
                and coding_results[str(question["id"])]["score"] is not None
                else None
                for question in coding_questions
            ]
            total_score = calculate_assessment_score(
                mcq_score=score,
                mcq_count=len(questions),
                coding_scores=coding_scores,
                coding_count=len(coding_questions),
            )
            awaiting_code_scoring = bool(coding_questions) and total_score is None
            passed = (
                total_score >= float(session["passing_percentage"])
                if total_score is not None
                else None
            )
            next_session_status = (
                "awaiting_code_scoring"
                if awaiting_code_scoring
                else "completed"
            )
            next_workflow_status = (
                "assessment_pending_scoring"
                if awaiting_code_scoring
                else "aptitude_passed"
                if passed
                else "aptitude_failed"
            )
            conn.execute(
                """
                UPDATE ai_aptitude_sessions
                SET status = %s, submitted_at = now(), score = %s,
                    percentage = %s, passed = %s, total_score = %s,
                    total_passed = %s
                WHERE id = %s
                """,
                (
                    next_session_status,
                    score,
                    mcq_percentage,
                    passed,
                    total_score,
                    passed,
                    session_id,
                ),
            )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = %s,
                    recruitment_stage = %s,
                    updated_at = now()
                WHERE id = %s
                """,
                (
                    next_workflow_status,
                    (
                        "Aptitude In Progress"
                        if awaiting_code_scoring
                        else "Aptitude Passed"
                        if passed
                        else "Aptitude Failed"
                    ),
                    session["workflow_id"],
                ),
            )
            conn.execute(
                """
                INSERT INTO ai_recruitment_audit (
                    id, workflow_id, actor, action, details
                ) VALUES (%s, %s, 'candidate', 'aptitude_submitted', %s)
                """,
                (
                    str(uuid4()),
                    session["workflow_id"],
                    Jsonb(
                        {
                            "mcq_score": score,
                            "mcq_percentage": mcq_percentage,
                            "total_score": total_score,
                            "passed": passed,
                            "status": next_session_status,
                        }
                    ),
                ),
            )
    return {
        "score": score,
        "mcq_score": score,
        "mcq_percentage": mcq_percentage,
        "percentage": total_score if total_score is not None else None,
        "total_score": total_score,
        "passed": passed,
        "status": next_session_status,
        "workflow_id": str(session["workflow_id"]),
    }


def mark_aptitude_invited(session_id: str) -> bool:
    with connect_database() as conn:
        with conn.transaction():
            row = conn.execute(
                """
                UPDATE ai_aptitude_sessions
                SET status = 'invited'
                WHERE id = %s AND status = 'pending_invitation'
                RETURNING workflow_id
                """,
                (session_id,),
            ).fetchone()
            if not row:
                return False
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'aptitude_invited',
                    recruitment_stage = 'Shortlisted for Aptitude',
                    updated_at = now()
                WHERE id = %s AND status = 'aptitude_pending_invitation'
                """,
                (row["workflow_id"],),
            )
            conn.execute(
                """
                INSERT INTO ai_recruitment_audit (
                    id, workflow_id, actor, action, details
                ) VALUES (%s, %s, 'system', 'aptitude_invited', '{}'::jsonb)
                """,
                (str(uuid4()), row["workflow_id"]),
            )
        return True


def mark_aptitude_invitation_failed(session_id: str) -> None:
    with connect_database() as conn:
        with conn.transaction():
            conn.execute(
                """
                UPDATE ai_aptitude_sessions
                SET status = 'failed'
                WHERE id = %s AND status = 'pending_invitation'
                """,
                (session_id,),
            )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'needs_hr_review',
                    recruitment_stage = 'HR Review',
                    error_code = 'aptitude_invitation_delivery_failed',
                    updated_at = now()
                WHERE id = (
                    SELECT workflow_id FROM ai_aptitude_sessions WHERE id = %s
                )
                """,
                (session_id,),
            )


def prepare_aptitude_invitation_retry(
    *,
    session_id: str,
    application_id: str,
    provider_reference: str,
    delivered: bool,
) -> bool:
    with connect_database() as conn:
        with conn.transaction():
            session = conn.execute(
                """
                SELECT workflow_id FROM ai_aptitude_sessions
                WHERE id = %s AND status = 'failed' AND expires_at > now()
                FOR UPDATE
                """,
                (session_id,),
            ).fetchone()
            if not session:
                return False
            if delivered:
                delivery = conn.execute(
                    """
                    UPDATE ai_recruitment_email_deliveries
                    SET status = 'sent', provider_reference = %s,
                        error_code = NULL, sent_at = now()
                    WHERE application_id = %s
                      AND email_type = 'aptitude_invitation' AND status = 'failed'
                    RETURNING id
                    """,
                    (provider_reference, application_id),
                ).fetchone()
            else:
                delivery = conn.execute(
                    """
                    UPDATE ai_recruitment_email_deliveries
                    SET status = 'failed', provider_reference = %s,
                        error_code = 'provider_confirmed_not_delivered',
                        sent_at = NULL
                    WHERE application_id = %s
                      AND email_type = 'aptitude_invitation'
                      AND status = 'failed' AND retry_count < 2
                    RETURNING id
                    """,
                    (provider_reference, application_id),
                ).fetchone()
            if not delivery:
                return False
            conn.execute(
                """
                UPDATE ai_aptitude_sessions
                SET status = 'pending_invitation'
                WHERE id = %s
                """,
                (session_id,),
            )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'aptitude_pending_invitation',
                    recruitment_stage = 'Shortlisted for Aptitude',
                    error_code = NULL,
                    updated_at = now()
                WHERE id = %s AND status = 'needs_hr_review'
                """,
                (session["workflow_id"],),
            )
        return True


def claim_email_delivery(
    *,
    application_id: str,
    workflow_id: str | None,
    email_type: str,
    recipient_email: str | None = None,
    subject: str | None = None,
    provider_reference: str | None = None,
) -> bool:
    if workflow_id is None:
        return False
    with connect_database() as conn:
        with conn.transaction():
            conn.execute(
                """
                INSERT INTO ai_recruitment_email_deliveries (
                    id, application_id, workflow_id, email_type, status,
                    recipient_email, subject, provider_reference
                ) VALUES (%s, %s, %s, %s, 'pending', %s, %s, %s)
                ON CONFLICT (workflow_id, email_type)
                    WHERE workflow_id IS NOT NULL DO NOTHING
                """,
                (
                    str(uuid4()),
                    application_id,
                    workflow_id,
                    email_type,
                    recipient_email,
                    subject,
                    provider_reference,
                ),
            )
            claimed = conn.execute(
                """
                UPDATE ai_recruitment_email_deliveries
                SET status = 'sending', retry_count = retry_count + 1,
                    error_code = NULL,
                    provider_response = NULL,
                    recipient_email = COALESCE(%s, recipient_email),
                    subject = COALESCE(%s, subject),
                    provider_reference = COALESCE(%s, provider_reference),
                    provider_status = NULL
                WHERE workflow_id = %s AND email_type = %s
                  AND (
                    status = 'pending'
                    OR (
                        status = 'failed'
                        AND error_code = 'provider_confirmed_not_delivered'
                        AND retry_count < 2
                    )
                  )
                RETURNING id, retry_count
                """,
                (
                    recipient_email,
                    subject,
                    provider_reference,
                    workflow_id,
                    email_type,
                ),
            ).fetchone()
            if claimed:
                conn.execute(
                    """
                    INSERT INTO ai_recruitment_email_attempts (
                        id, delivery_id, attempt_number, status
                    ) VALUES (%s, %s, %s, 'sending')
                    """,
                    (
                        str(uuid4()),
                        claimed["id"],
                        claimed["retry_count"],
                    ),
                )
    return claimed is not None


def get_email_delivery(
    *,
    workflow_id: str,
    email_type: str,
) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            """
            SELECT status, provider_reference, provider_status, error_code,
                   provider_response, recipient_email, subject, sent_at,
                   retry_count
            FROM ai_recruitment_email_deliveries
            WHERE workflow_id = %s AND email_type = %s
            """,
            (workflow_id, email_type),
        ).fetchone()
    return dict(row) if row else None


def finish_email_delivery(
    *,
    workflow_id: str,
    email_type: str,
    provider_reference: str | None = None,
    error_code: str | None = None,
    provider_status: str | None = None,
    provider_response: str | None = None,
) -> None:
    delivered = error_code is None
    with connect_database() as conn:
        with conn.transaction():
            row = conn.execute(
                """
                UPDATE ai_recruitment_email_deliveries
                SET status = %s,
                    provider_reference = COALESCE(%s, provider_reference),
                    provider_status = COALESCE(%s, provider_status),
                    provider_response = COALESCE(%s, provider_response),
                    error_code = %s,
                    sent_at = CASE WHEN %s THEN now() ELSE NULL END
                WHERE workflow_id = %s AND email_type = %s
                  AND status = 'sending'
                RETURNING id, retry_count
                """,
                (
                    "sent" if delivered else "failed",
                    provider_reference,
                    provider_status,
                    provider_response,
                    error_code,
                    delivered,
                    workflow_id,
                    email_type,
                ),
            ).fetchone()
            if row:
                conn.execute(
                    """
                    UPDATE ai_recruitment_email_attempts
                    SET status = %s,
                        provider_reference = COALESCE(%s, provider_reference),
                        provider_status = COALESCE(%s, provider_status),
                        provider_response = COALESCE(%s, provider_response),
                        error_code = %s,
                        completed_at = now()
                    WHERE delivery_id = %s AND attempt_number = %s
                      AND status = 'sending'
                    """,
                    (
                        "accepted" if delivered else "failed",
                        provider_reference,
                        provider_status,
                        provider_response,
                        error_code,
                        row["id"],
                        row["retry_count"],
                    ),
                )


def reconcile_stale_email_deliveries(
    stale_after_seconds: int = 120,
) -> int:
    with connect_database() as conn:
        with conn.transaction():
            rows = conn.execute(
                """
                UPDATE ai_recruitment_email_deliveries d
                SET status = 'failed',
                    error_code = 'provider_unconfirmed',
                    sent_at = NULL
                WHERE d.status = 'sending'
                  AND EXISTS (
                      SELECT 1
                      FROM ai_recruitment_email_attempts a
                      WHERE a.delivery_id = d.id
                        AND a.status = 'sending'
                        AND a.started_at < now() - (%s * interval '1 second')
                  )
                RETURNING d.id, d.retry_count
                """,
                (stale_after_seconds,),
            ).fetchall()
            for row in rows:
                conn.execute(
                    """
                    UPDATE ai_recruitment_email_attempts
                    SET status = 'failed',
                        error_code = 'provider_unconfirmed',
                        completed_at = now()
                    WHERE delivery_id = %s AND attempt_number = %s
                      AND status = 'sending'
                    """,
                    (row["id"], row["retry_count"]),
                )
    return len(rows)


def queue_workflow(
    *,
    applicant_id: str,
    job_id: str,
    job_snapshot: dict[str, Any],
    resume_file_url: str | None = None,
) -> str:
    workflow_id = str(uuid4())
    with connect_database() as conn:
        created = conn.execute(
            """
            INSERT INTO ai_recruitment_workflows (
                id, application_id, job_id, job_snapshot, status,
                resume_file_url
            ) VALUES (%s, %s, %s, %s, 'pending', %s)
            ON CONFLICT (application_id, job_id) DO NOTHING
            RETURNING id
            """,
            (
                workflow_id,
                applicant_id,
                job_id,
                Jsonb(job_snapshot),
                resume_file_url,
            ),
        ).fetchone()
        row = conn.execute(
            """
            SELECT id, job_id FROM ai_recruitment_workflows
            WHERE application_id = %s AND job_id = %s
            """,
            (applicant_id, job_id),
        ).fetchone()
        if not row:
            raise DatabaseUnavailable(
                "The workflow for this job application could not be saved."
            )
        if resume_file_url:
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET resume_file_url = COALESCE(resume_file_url, %s),
                    updated_at = now()
                WHERE id = %s
                """,
                (resume_file_url, row["id"]),
            )
        if created:
            conn.execute(
                """
                INSERT INTO ai_recruitment_audit (
                    id, workflow_id, actor, action, details
                ) VALUES (%s, %s, 'system', 'application_received', %s)
                """,
                (
                    str(uuid4()),
                    row["id"],
                    Jsonb({"job_id": job_id}),
                ),
            )
        conn.commit()
    return str(row["id"])


def reconcile_workflow_job(
    *,
    workflow_id: str,
    actual_job_id: str,
    job_snapshot: dict[str, Any],
) -> bool:
    with connect_database() as conn:
        row = conn.execute(
            """
            UPDATE ai_recruitment_workflows
            SET job_id = %s, job_snapshot = %s,
                status = 'pending', screening_status = 'pending',
                resume_score = NULL, matched_skills = '[]'::jsonb,
                missing_skills = '[]'::jsonb,
                screening_reasons = '[]'::jsonb,
                screening_evidence = '{}'::jsonb,
                screening_completed_at = NULL, error_code = NULL,
                retry_count = 0, updated_at = now()
            WHERE id = %s
              AND resume_score IS NULL
              AND status IN ('pending', 'failed', 'needs_hr_review')
            RETURNING id
            """,
            (actual_job_id, Jsonb(job_snapshot), workflow_id),
        ).fetchone()
        if row:
            conn.execute(
                """
                INSERT INTO ai_recruitment_audit (
                    id, workflow_id, actor, action, details
                ) VALUES (%s, %s, 'system', 'workflow_job_reconciled', %s)
                """,
                (
                    str(uuid4()),
                    workflow_id,
                    Jsonb(
                        {
                            "actual_job_id": actual_job_id,
                            "job_title": job_snapshot.get("title"),
                        }
                    ),
                ),
            )
        conn.commit()
    return row is not None


def get_workflow_id_for_application(
    applicant_id: str,
    job_id: str | None = None,
) -> str | None:
    with connect_database() as conn:
        row = conn.execute(
            """
            SELECT id FROM ai_recruitment_workflows
            WHERE application_id = %s
              AND (%s IS NULL OR job_id = %s)
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (applicant_id, job_id, job_id),
        ).fetchone()
    return str(row["id"]) if row else None


def claim_workflow() -> dict[str, Any] | None:
    with connect_database() as conn:
        with conn.transaction():
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'failed',
                    screening_status = CASE
                        WHEN resume_score IS NULL THEN 'needs_hr_review'
                        ELSE screening_status
                    END,
                    recruitment_stage = CASE
                        WHEN resume_score IS NULL THEN 'HR Review'
                        ELSE recruitment_stage
                    END,
                    error_code = COALESCE(
                        error_code,
                        'workflow_retry_limit_exhausted'
                    ),
                    last_error_detail = COALESCE(
                        last_error_detail,
                        'Automated screening retries were exhausted.'
                    ),
                    screening_reasons = CASE
                        WHEN resume_score IS NULL
                          AND screening_reasons = '[]'::jsonb
                        THEN jsonb_build_array(
                            'Automated screening retries were exhausted; '
                            'HR review is required.'
                        )
                        ELSE screening_reasons
                    END,
                    updated_at = now()
                WHERE status = 'processing'
                  AND retry_count >= 3
                  AND updated_at < now() - interval '6 minutes'
                """
            )
            row = conn.execute(
                """
                SELECT id, application_id, job_id, job_snapshot,
                       resume_file_url
                FROM ai_recruitment_workflows
                WHERE retry_count < 3
                  AND NOT EXISTS (
                      SELECT 1 FROM ai_recruitment_decisions decision
                      WHERE decision.workflow_id = ai_recruitment_workflows.id
                  )
                  AND (
                    (status = 'pending' AND next_attempt_at <= now())
                    OR (status = 'failed' AND next_attempt_at <= now())
                    OR (status = 'processing' AND updated_at < now() - interval '6 minutes')
                    OR (
                        status = 'needs_hr_review'
                        AND error_code IN (
                            'job_criteria_derivation_failed',
                            'job_link_reconciliation_failed'
                        )
                        AND updated_at < now() - interval '30 seconds'
                    )
                )
                ORDER BY created_at
                LIMIT 1
                FOR UPDATE SKIP LOCKED
                """
            ).fetchone()
            if not row:
                return None
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'processing', retry_count = retry_count + 1,
                    screening_status = CASE
                        WHEN resume_score IS NULL THEN 'pending'
                        ELSE screening_status
                    END,
                    screening_completed_at = CASE
                        WHEN resume_score IS NULL THEN NULL
                        ELSE screening_completed_at
                    END,
                    next_attempt_at = now(), updated_at = now()
                WHERE id = %s
                """,
                (row["id"],),
            )
        return dict(row)


def save_screening_result(
    *,
    workflow_id: str,
    resume_score: int,
    matched_skills: list[dict[str, str]],
    missing_skills: list[str],
    screening_reasons: list[str],
    screening_evidence: dict[str, Any],
    eligible_for_interview: bool,
    screening_status: str,
) -> None:
    if (
        isinstance(resume_score, bool)
        or not isinstance(resume_score, int)
        or not 0 <= resume_score <= 100
    ):
        raise ValueError("Resume screening score must be an integer from 0 to 100.")
    if eligible_for_interview != (screening_status == "shortlisted"):
        raise ValueError("Resume screening status and eligibility do not match.")

    workflow_status_and_stage = {
        "shortlisted": ("processing", "Shortlisted for Aptitude"),
        "rejected": ("completed", "Not Qualified for Aptitude"),
        "needs_hr_review": ("needs_hr_review", "HR Review"),
    }.get(screening_status)
    if workflow_status_and_stage is None:
        raise ValueError("Resume screening returned an unsupported status.")

    with connect_database() as conn:
        conn.execute(
            """
            UPDATE ai_recruitment_workflows
            SET status = %s, resume_score = %s,
                matched_skills = %s, missing_skills = %s,
                screening_reasons = %s, screening_evidence = %s,
                recruitment_stage = %s, screening_status = %s,
                screening_completed_at = now(),
                error_code = NULL, last_error_detail = NULL,
                next_attempt_at = now(),
                updated_at = now()
            WHERE id = %s
            """,
            (
                workflow_status_and_stage[0],
                resume_score,
                Jsonb(matched_skills),
                Jsonb(missing_skills),
                Jsonb(screening_reasons),
                Jsonb(screening_evidence),
                workflow_status_and_stage[1],
                screening_status,
                workflow_id,
            ),
        )
        conn.execute(
            """
            INSERT INTO ai_recruitment_audit (
                id, workflow_id, actor, action, details
            ) VALUES (%s, %s, 'system', 'resume_screened', %s)
            """,
            (
                str(uuid4()),
                workflow_id,
                Jsonb(
                    {
                        "resume_score": resume_score,
                        "eligible_for_aptitude": eligible_for_interview,
                    }
                ),
            ),
        )
        conn.commit()


def mark_needs_hr_review(
    workflow_id: str,
    reason: str,
    *,
    error_code: str | None = None,
) -> None:
    with connect_database() as conn:
        conn.execute(
            """
            UPDATE ai_recruitment_workflows
            SET status = 'needs_hr_review',
                recruitment_stage = 'HR Review',
                screening_status = 'needs_hr_review',
                screening_completed_at = CASE
                    WHEN resume_score IS NULL THEN NULL
                    ELSE now()
                END,
                error_code = %s,
                last_error_detail = %s,
                screening_reasons = CASE
                    WHEN resume_score IS NULL THEN %s
                    ELSE screening_reasons
                END,
                updated_at = now()
            WHERE id = %s
            """,
            (
                (error_code or reason)[:80],
                reason[:500],
                Jsonb([reason]),
                workflow_id,
            ),
        )
        conn.commit()


def get_interview_session_for_workflow(
    workflow_id: str,
) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            "SELECT * FROM ai_interview_sessions WHERE workflow_id = %s",
            (workflow_id,),
        ).fetchone()
    return dict(row) if row else None


def create_interview_session(
    *,
    session_id: str,
    workflow_id: str,
    token_hash: str,
    questions: list[dict[str, str]],
    expires_at: datetime,
) -> dict[str, Any]:
    with connect_database() as conn:
        with conn.transaction():
            existing = conn.execute(
                """
                SELECT * FROM ai_interview_sessions
                WHERE workflow_id = %s
                """,
                (workflow_id,),
            ).fetchone()
            if existing:
                session_id = str(existing["id"])
                conn.execute(
                    """
                    UPDATE ai_interview_sessions
                    SET status = 'invited'
                    WHERE id = %s AND status = 'failed'
                    """,
                    (session_id,),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO ai_interview_sessions (
                        id, workflow_id, token_hash, status, questions, expires_at
                    ) VALUES (%s, %s, %s, 'invited', %s, %s)
                    """,
                    (
                        session_id,
                        workflow_id,
                        token_hash,
                        Jsonb(questions),
                        expires_at,
                    ),
                )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'invited',
                    recruitment_stage = 'Shortlisted for AI Interview',
                    updated_at = now()
                WHERE id = %s
                """,
                (workflow_id,),
            )
        row = conn.execute(
            "SELECT * FROM ai_interview_sessions WHERE id = %s",
            (session_id,),
        ).fetchone()
    if not row:
        raise DatabaseUnavailable("The interview session could not be saved.")
    return dict(row)


def mark_session_invitation_failed(session_id: str) -> None:
    with connect_database() as conn:
        with conn.transaction():
            conn.execute(
                "UPDATE ai_interview_sessions SET status = 'failed' WHERE id = %s",
                (session_id,),
            )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'failed',
                    recruitment_stage = 'HR Review',
                    error_code = 'invitation_delivery_failed',
                    updated_at = now()
                WHERE id = (
                    SELECT workflow_id FROM ai_interview_sessions WHERE id = %s
                )
                """,
                (session_id,),
            )


def get_interview_session(token_hash: str) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            """
            SELECT s.*, w.id AS workflow_id, w.application_id, w.job_id,
                   w.job_snapshot, w.screening_evidence,
                   EXISTS (
                       SELECT 1 FROM ai_aptitude_sessions a
                       WHERE a.workflow_id = w.id AND a.passed = TRUE
                   ) AS aptitude_passed
            FROM ai_interview_sessions s
            JOIN ai_recruitment_workflows w ON w.id = s.workflow_id
            WHERE s.token_hash = %s
            """,
            (token_hash,),
        ).fetchone()
    return dict(row) if row else None


def start_interview(session_id: str) -> None:
    with connect_database() as conn:
        conn.execute(
            """
            UPDATE ai_interview_sessions
            SET status = 'in_progress', started_at = COALESCE(started_at, now())
            WHERE id = %s AND status = 'invited'
            """,
            (session_id,),
        )
        conn.execute(
            """
            UPDATE ai_recruitment_workflows
            SET status = 'in_progress', updated_at = now()
            WHERE id = (
                SELECT workflow_id FROM ai_interview_sessions WHERE id = %s
            ) AND status = 'invited'
            """,
            (session_id,),
        )
        conn.commit()


def save_interview_answer(
    *,
    session_id: str,
    question_id: str,
    question: str,
    category: str,
    answer: str,
) -> None:
    with connect_database() as conn:
        conn.execute(
            """
            INSERT INTO ai_interview_answers (
                id, session_id, question_id, question, category, answer
            ) VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (session_id, question_id) DO NOTHING
            """,
            (str(uuid4()), session_id, question_id, question, category, answer),
        )
        conn.commit()


def append_interview_question(
    *,
    session_id: str,
    question: dict[str, Any],
) -> bool:
    with connect_database() as conn:
        with conn.transaction():
            row = conn.execute(
                """
                SELECT questions FROM ai_interview_sessions
                WHERE id = %s AND status = 'in_progress'
                FOR UPDATE
                """,
                (session_id,),
            ).fetchone()
            if not row:
                return False
            questions = row["questions"]
            if (
                len(questions) >= 8
                or any(item.get("id") == question["id"] for item in questions)
                or any(
                    item.get("parent_question_id")
                    == question.get("parent_question_id")
                    for item in questions
                    if question.get("parent_question_id")
                )
            ):
                return False
            conn.execute(
                """
                UPDATE ai_interview_sessions
                SET questions = questions || jsonb_build_array(%s::jsonb)
                WHERE id = %s
                """,
                (Jsonb(question), session_id),
            )
    return True


def get_interview_answers(session_id: str) -> list[dict[str, Any]]:
    with connect_database() as conn:
        rows = conn.execute(
            """
            SELECT question_id, question, category, answer, score, evaluation
            FROM ai_interview_answers
            WHERE session_id = %s
            ORDER BY created_at, question_id
            """,
            (session_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def save_final_evaluation(
    *,
    session_id: str,
    workflow_id: str,
    interview_score: int,
    final_score: int,
    recommendation: str,
    evaluation: dict[str, Any],
    answer_evaluations: list[dict[str, Any]],
) -> None:
    with connect_database() as conn:
        with conn.transaction():
            for item in answer_evaluations:
                conn.execute(
                    """
                    UPDATE ai_interview_answers
                    SET score = %s, evaluation = %s
                    WHERE session_id = %s AND question_id = %s
                    """,
                    (
                        item["score"],
                        item["evaluation"],
                        session_id,
                        item["question_id"],
                    ),
                )
            conn.execute(
                """
                UPDATE ai_interview_sessions
                SET status = 'completed', completed_at = now(),
                    interview_score = %s, evaluation = %s
                WHERE id = %s
                """,
                (interview_score, Jsonb(evaluation), session_id),
            )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'completed',
                    recruitment_stage = 'AI Interview Completed',
                    final_score = %s,
                    recommendation = %s, evaluation = %s,
                    completed_at = now(), updated_at = now()
                WHERE id = %s
                """,
                (
                    final_score,
                    recommendation,
                    Jsonb(evaluation),
                    workflow_id,
                ),
            )
            conn.execute(
                """
                INSERT INTO ai_recruitment_audit (
                    id, workflow_id, actor, action, details
                ) VALUES (%s, %s, 'system', 'ai_evaluation_completed', %s)
                """,
                (
                    str(uuid4()),
                    workflow_id,
                    Jsonb(
                        {
                            "interview_score": interview_score,
                            "final_score": final_score,
                            "recommendation": recommendation,
                            "human_review_required": True,
                        }
                    ),
                ),
            )


_TOTAL_SCORE_SELECT = """
    round(
        (
            COALESCE(w.resume_score, 0)::numeric
            + COALESCE(a.total_score, a.percentage, 0)::numeric
            + COALESCE(i.interview_score, 0)::numeric
        ) / NULLIF(
            (w.resume_score IS NOT NULL)::int
            + (COALESCE(a.total_score, a.percentage) IS NOT NULL)::int
            + (i.interview_score IS NOT NULL)::int,
            0
        ),
        0
    ) AS total_score
"""


def list_recruitment_workflows(limit: int = 100) -> list[dict[str, Any]]:
    with connect_database() as conn:
        rows = conn.execute(
            f"""
            SELECT w.id, w.application_id, w.job_id, w.job_snapshot,
                   w.resume_file_url,
                   w.status, w.recruitment_stage, w.resume_score,
                   w.screening_status, w.screening_completed_at,
                   w.matched_skills, w.missing_skills,
                   w.screening_reasons, w.screening_evidence, w.error_code
                       AS workflow_error_code, w.last_error_detail
                       AS workflow_error_detail, w.final_score,
                   {_TOTAL_SCORE_SELECT},
                   w.recommendation, w.evaluation, w.created_at, w.updated_at,
                   a.status AS aptitude_status, a.score AS aptitude_score,
                   a.percentage AS aptitude_percentage,
                   ed.status AS assessment_invitation_status,
                   ed.error_code AS assessment_invitation_error,
                   ed.provider_status AS assessment_invitation_provider_status,
                   app_email.status AS application_confirmation_status,
                   app_email.error_code AS application_confirmation_error,
                   app_email.provider_status
                       AS application_confirmation_provider_status,
                   re.status AS resume_email_status,
                   re.error_code AS resume_email_error,
                   re.provider_status AS resume_email_provider_status,
                   COALESCE(a.total_score, a.percentage) AS assessment_score,
                   COALESCE(a.total_passed, a.passed) AS assessment_passed,
                   (
                       SELECT round(avg(cs.score)::numeric, 2)
                       FROM ai_coding_submissions cs
                       WHERE cs.session_id = a.id AND cs.status = 'scored'
                   ) AS coding_score,
                   a.passed AS aptitude_passed,
                   i.status AS interview_status, i.interview_score,
                   i.evaluation AS interview_evaluation,
                   d.decision, d.decision_maker, d.remarks AS decision_remarks,
                   d.decided_at
            FROM ai_recruitment_workflows w
            LEFT JOIN ai_aptitude_sessions a ON a.workflow_id = w.id
            LEFT JOIN ai_recruitment_email_deliveries ed
              ON ed.workflow_id = w.id
             AND ed.email_type = 'aptitude_invitation'
            LEFT JOIN ai_recruitment_email_deliveries app_email
              ON app_email.workflow_id = w.id
             AND app_email.email_type = 'application_confirmation'
            LEFT JOIN ai_recruitment_email_deliveries re
              ON re.workflow_id = w.id
             AND re.email_type = 'resume_rejection'
            LEFT JOIN ai_interview_sessions i ON i.workflow_id = w.id
            LEFT JOIN ai_recruitment_decisions d ON d.workflow_id = w.id
            ORDER BY w.created_at DESC
            LIMIT %s
            """,
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]


_ELIGIBLE_INTERVIEW_CTE = """
    WITH eligible AS (
        SELECT w.id AS workflow_id, w.application_id, w.job_id,
               w.job_snapshot, w.status AS workflow_status, w.resume_score,
               a.score AS mcq_score, a.percentage AS mcq_percentage,
               COALESCE(a.total_score, a.percentage) AS assessment_score,
               COALESCE(a.total_passed, a.passed) AS assessment_passed,
               (
                   SELECT round(avg(cs.score)::numeric, 2)
                   FROM ai_coding_submissions cs
                   WHERE cs.session_id = a.id AND cs.status = 'scored'
               ) AS coding_score,
               i.id AS interview_session_id, i.status AS interview_status,
               i.interview_score,
               CASE WHEN i.status = 'completed'
                    THEN i.interview_score >= c.interview_passing_percentage
                    ELSE NULL
               END AS interview_passed,
               c.interview_passing_percentage,
               w.recommendation, w.final_score, w.completed_at
        FROM ai_recruitment_workflows w
        JOIN ai_job_criteria c ON c.job_id = w.job_id AND c.enabled = TRUE
        JOIN ai_aptitude_sessions a ON a.workflow_id = w.id
        LEFT JOIN ai_interview_sessions i ON i.workflow_id = w.id
        LEFT JOIN ai_recruitment_decisions d ON d.workflow_id = w.id
        WHERE w.resume_score >= c.resume_score_threshold
          AND COALESCE(a.total_passed, a.passed) = TRUE
          AND COALESCE(a.total_score, a.percentage)
              >= c.aptitude_passing_percentage
          AND d.workflow_id IS NULL
    )
"""


def get_interview_overview(limit: int = 100) -> dict[str, Any]:
    with connect_database() as conn:
        counts = conn.execute(
            _ELIGIBLE_INTERVIEW_CTE
            + """
            SELECT count(*) AS eligible_candidates,
                   count(*) FILTER (
                       WHERE interview_status IS NULL
                          OR interview_status IN ('invited', 'in_progress')
                   ) AS pending_interviews,
                   count(*) FILTER (
                       WHERE interview_status = 'completed'
                   ) AS completed_interviews,
                   count(*) FILTER (
                       WHERE interview_passed = TRUE
                   ) AS passed_interviews,
                   count(*) FILTER (
                       WHERE interview_passed = FALSE
                   ) AS failed_interviews
            FROM eligible
            """
        ).fetchone()
        candidates = conn.execute(
            _ELIGIBLE_INTERVIEW_CTE
            + """
            SELECT * FROM eligible
            ORDER BY interview_status NULLS FIRST, workflow_id
            LIMIT %s
            """,
            (limit,),
        ).fetchall()
    return {
        "counts": dict(counts),
        "candidates": [dict(row) for row in candidates],
    }


def get_eligible_interview_workflow(workflow_id: UUID) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            _ELIGIBLE_INTERVIEW_CTE
            + """
            SELECT * FROM eligible WHERE workflow_id = %s
            """,
            (workflow_id,),
        ).fetchone()
    return dict(row) if row else None


def get_recruitment_workflow(workflow_id: UUID) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            f"""
            SELECT w.id, w.application_id, w.job_id, w.job_snapshot,
                   w.resume_file_url,
                   w.status, w.recruitment_stage, w.resume_score,
                   w.screening_status, w.screening_completed_at,
                   w.matched_skills, w.missing_skills,
                   w.screening_reasons, w.screening_evidence, w.error_code
                       AS workflow_error_code, w.last_error_detail
                       AS workflow_error_detail, w.final_score,
                   {_TOTAL_SCORE_SELECT},
                   w.recommendation, w.evaluation, w.created_at, w.updated_at,
                   a.id AS aptitude_session_id, a.status AS aptitude_status,
                   a.score AS aptitude_score, a.percentage AS aptitude_percentage,
                   ed.status AS assessment_invitation_status,
                   ed.error_code AS assessment_invitation_error,
                   ed.provider_status AS assessment_invitation_provider_status,
                   app_email.status AS application_confirmation_status,
                   app_email.error_code AS application_confirmation_error,
                   app_email.provider_status
                       AS application_confirmation_provider_status,
                   re.status AS resume_email_status,
                   re.error_code AS resume_email_error,
                   re.provider_status AS resume_email_provider_status,
                   COALESCE(a.total_score, a.percentage) AS assessment_score,
                   COALESCE(a.total_passed, a.passed) AS assessment_passed,
                   (
                       SELECT round(avg(cs.score)::numeric, 2)
                       FROM ai_coding_submissions cs
                       WHERE cs.session_id = a.id AND cs.status = 'scored'
                   ) AS coding_score,
                   a.passed AS aptitude_passed, a.submitted_at AS aptitude_submitted_at,
                   i.id AS interview_session_id, i.status AS interview_status,
                   i.interview_score, i.evaluation AS interview_evaluation,
                   d.decision, d.decision_maker, d.remarks AS decision_remarks,
                   d.decided_at,
                   COALESCE(
                       (
                           SELECT jsonb_agg(
                               jsonb_build_object(
                                   'email_type', eh.email_type,
                                   'recipient_email', eh.recipient_email,
                                   'subject', eh.subject,
                                   'status', eh.status,
                                   'provider_status', eh.provider_status,
                                   'provider_reference', eh.provider_reference,
                                   'provider_response', eh.provider_response,
                                   'error_code', eh.error_code,
                                   'sent_at', eh.sent_at,
                                   'retry_count', eh.retry_count,
                                   'attempt_history', COALESCE(
                                       (
                                           SELECT jsonb_agg(
                                               jsonb_build_object(
                                                   'attempt_number', ea.attempt_number,
                                                   'status', ea.status,
                                                   'provider_status', ea.provider_status,
                                                   'provider_reference', ea.provider_reference,
                                                   'provider_response', ea.provider_response,
                                                   'error_code', ea.error_code,
                                                   'started_at', ea.started_at,
                                                   'completed_at', ea.completed_at
                                               ) ORDER BY ea.attempt_number
                                           )
                                           FROM ai_recruitment_email_attempts ea
                                           WHERE ea.delivery_id = eh.id
                                       ),
                                       '[]'::jsonb
                                   )
                               ) ORDER BY eh.created_at
                           )
                           FROM ai_recruitment_email_deliveries eh
                           WHERE eh.workflow_id = w.id
                             AND eh.email_type IN (
                                 'application_confirmation',
                                 'aptitude_invitation',
                                 'resume_rejection',
                                 'final_status_accepted',
                                 'final_status_rejected'
                             )
                       ),
                       '[]'::jsonb
                   ) AS email_history
            FROM ai_recruitment_workflows w
            LEFT JOIN ai_aptitude_sessions a ON a.workflow_id = w.id
            LEFT JOIN ai_recruitment_email_deliveries ed
              ON ed.workflow_id = w.id
             AND ed.email_type = 'aptitude_invitation'
            LEFT JOIN ai_recruitment_email_deliveries app_email
              ON app_email.workflow_id = w.id
             AND app_email.email_type = 'application_confirmation'
            LEFT JOIN ai_recruitment_email_deliveries re
              ON re.workflow_id = w.id
             AND re.email_type = 'resume_rejection'
            LEFT JOIN ai_interview_sessions i ON i.workflow_id = w.id
            LEFT JOIN ai_recruitment_decisions d ON d.workflow_id = w.id
            WHERE w.id = %s
            """,
            (workflow_id,),
        ).fetchone()
    return dict(row) if row else None


def save_recruitment_decision(
    *,
    workflow_id: UUID,
    decision: str,
    decision_maker: str,
    remarks: str,
) -> dict[str, Any] | None:
    with connect_database() as conn:
        with conn.transaction():
            workflow = conn.execute(
                """
                SELECT application_id, job_id FROM ai_recruitment_workflows
                WHERE id = %s FOR UPDATE
                """,
                (workflow_id,),
            ).fetchone()
            if not workflow:
                return None
            if decision == "accepted":
                eligible = conn.execute(
                    """
                    SELECT 1
                    FROM ai_recruitment_workflows w
                    JOIN ai_job_criteria c
                      ON c.job_id = w.job_id AND c.enabled = TRUE
                    JOIN ai_aptitude_sessions a ON a.workflow_id = w.id
                    JOIN ai_interview_sessions i ON i.workflow_id = w.id
                    WHERE w.id = %s
                      AND w.resume_score >= c.resume_score_threshold
                      AND COALESCE(a.total_passed, a.passed) = TRUE
                      AND COALESCE(a.total_score, a.percentage)
                          >= c.aptitude_passing_percentage
                      AND i.status = 'completed'
                      AND i.interview_score >= c.interview_passing_percentage
                    """,
                    (workflow_id,),
                ).fetchone()
                if not eligible:
                    raise CandidateNotEligibleForShortlist(
                        "Candidate must pass the configured resume, assessment, "
                        "and interview thresholds before HR can accept them."
                    )
            row = conn.execute(
                """
                INSERT INTO ai_recruitment_decisions (
                    workflow_id, application_id, job_id, decision,
                    decision_maker, remarks
                ) VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (workflow_id) DO UPDATE SET
                    decision = EXCLUDED.decision,
                    decision_maker = EXCLUDED.decision_maker,
                    remarks = EXCLUDED.remarks,
                    decided_at = now()
                RETURNING workflow_id, application_id, job_id, decision,
                          decision_maker, remarks AS decision_remarks, decided_at
                """,
                (
                    workflow_id,
                    workflow["application_id"],
                    workflow["job_id"],
                    decision,
                    decision_maker,
                    remarks,
                ),
            ).fetchone()
            conn.execute(
                """
                INSERT INTO ai_recruitment_audit (
                    id, workflow_id, actor, action, details
                ) VALUES (%s, %s, %s, 'hr_decision_recorded', %s)
                """,
                (
                    str(uuid4()),
                    workflow_id,
                    decision_maker,
                    Jsonb({"decision": decision, "remarks": remarks}),
                ),
            )
            conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET recruitment_stage = %s, updated_at = now()
                WHERE id = %s
                """,
                (
                    "Accepted" if decision == "accepted" else "Rejected",
                    workflow_id,
                ),
            )
    return dict(row) if row else None


def list_recruitment_audit(workflow_id: UUID) -> list[dict[str, Any]]:
    with connect_database() as conn:
        rows = conn.execute(
            """
            SELECT actor, action, details, created_at
            FROM ai_recruitment_audit
            WHERE workflow_id = %s
            ORDER BY created_at DESC
            LIMIT 200
            """,
            (workflow_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def record_recruitment_audit(
    *,
    workflow_id: UUID,
    actor: str,
    action: str,
    details: dict[str, Any] | None = None,
) -> None:
    with connect_database() as conn:
        conn.execute(
            """
            INSERT INTO ai_recruitment_audit (
                id, workflow_id, actor, action, details
            ) VALUES (%s, %s, %s, %s, %s)
            """,
            (
                str(uuid4()),
                workflow_id,
                actor,
                action,
                Jsonb(details or {}),
            ),
        )
        conn.commit()


def record_recruitment_stage_change(
    *,
    workflow_id: UUID,
    actor: str,
    action: str,
    previous_status: str,
    new_status: str,
    details: dict[str, Any] | None = None,
) -> None:
    with connect_database() as conn:
        with conn.transaction():
            result = conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET recruitment_stage = %s, updated_at = now()
                WHERE id = %s
                """,
                (new_status, workflow_id),
            )
            if result.rowcount != 1:
                raise DatabaseUnavailable(
                    "The candidate recruitment workflow could not be updated."
                )
            conn.execute(
                """
                INSERT INTO ai_recruitment_audit (
                    id, workflow_id, actor, action, details
                ) VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    str(uuid4()),
                    workflow_id,
                    actor,
                    action,
                    Jsonb(
                        details
                        or {
                            "previous_status": previous_status,
                            "new_status": new_status,
                        }
                    ),
                ),
            )


def set_workflow_failed(
    workflow_id: str,
    error_code: str,
    error_detail: str,
) -> bool:
    safe_code = error_code[:80]
    with connect_database() as conn:
        row = conn.execute(
            """
            UPDATE ai_recruitment_workflows
            SET status = CASE WHEN retry_count < 3 THEN 'pending' ELSE 'failed' END,
                screening_status = CASE
                    WHEN resume_score IS NULL AND retry_count < 3 THEN 'pending'
                    WHEN resume_score IS NULL THEN 'needs_hr_review'
                    ELSE screening_status
                END,
                recruitment_stage = CASE
                    WHEN resume_score IS NULL AND retry_count < 3
                        THEN 'Resume Screening'
                    WHEN resume_score IS NULL THEN 'HR Review'
                    ELSE recruitment_stage
                END,
                screening_completed_at = CASE
                    WHEN resume_score IS NULL THEN NULL
                    ELSE screening_completed_at
                END,
                screening_reasons = CASE
                    WHEN resume_score IS NULL AND retry_count >= 3
                    THEN jsonb_build_array(
                        'Automated screening did not complete; HR review is required.'
                    )
                    ELSE screening_reasons
                END,
                error_code = %s,
                last_error_detail = %s,
                next_attempt_at = CASE
                    WHEN retry_count < 3 THEN now() + make_interval(
                        secs => LEAST(
                            30 * power(2, GREATEST(retry_count - 1, 0)),
                            300
                        )::int
                    )
                    ELSE now()
                END,
                updated_at = now()
            WHERE id = %s
            RETURNING (
                resume_score IS NULL AND retry_count >= 3
            ) AS screening_incomplete
            """,
            (safe_code, error_detail[:500], workflow_id),
        ).fetchone()
        conn.commit()
    return bool(row and row["screening_incomplete"])


def retry_screening_workflow(workflow_id: UUID) -> bool:
    with connect_database() as conn:
        with conn.transaction():
            row = conn.execute(
                """
                UPDATE ai_recruitment_workflows
                SET status = 'pending',
                    screening_status = 'pending',
                    recruitment_stage = 'Resume Screening',
                    resume_score = NULL,
                    matched_skills = '[]'::jsonb,
                    missing_skills = '[]'::jsonb,
                    screening_reasons = '[]'::jsonb,
                    screening_evidence = '{}'::jsonb,
                    screening_completed_at = NULL,
                    error_code = NULL,
                    last_error_detail = NULL,
                    retry_count = 0,
                    next_attempt_at = now(),
                    updated_at = now()
                WHERE id = %s
                  AND status IN ('failed', 'needs_hr_review')
                  AND NOT EXISTS (
                      SELECT 1 FROM ai_recruitment_decisions decision
                      WHERE decision.workflow_id = ai_recruitment_workflows.id
                  )
                RETURNING id
                """,
                (workflow_id,),
            ).fetchone()
    return row is not None


def list_completed_workflows(limit: int = 50) -> list[dict[str, Any]]:
    with connect_database() as conn:
        rows = conn.execute(
            """
            SELECT w.id, w.application_id, w.job_id, w.job_snapshot,
                   w.resume_score, w.final_score, w.recommendation,
                   w.completed_at, w.matched_skills, w.missing_skills,
                   w.screening_reasons, w.evaluation, s.status AS interview_status,
                   s.interview_score,
                   s.evaluation AS interview_evaluation,
                   a.score AS aptitude_score, a.percentage AS aptitude_percentage,
                   COALESCE(a.total_score, a.percentage) AS assessment_score,
                   COALESCE(a.total_passed, a.passed) AS assessment_passed,
                   (
                       SELECT round(avg(cs.score)::numeric, 2)
                       FROM ai_coding_submissions cs
                       WHERE cs.session_id = a.id AND cs.status = 'scored'
                   ) AS coding_score,
                   a.passed AS aptitude_passed, d.decision
            FROM ai_recruitment_workflows w
            JOIN ai_interview_sessions s ON s.workflow_id = w.id
            JOIN ai_aptitude_sessions a ON a.workflow_id = w.id
            LEFT JOIN ai_recruitment_decisions d ON d.workflow_id = w.id
            WHERE w.status = 'completed' AND s.status = 'completed'
            ORDER BY w.completed_at DESC
            LIMIT %s
            """,
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]


def get_completed_workflow(workflow_id: UUID) -> dict[str, Any] | None:
    with connect_database() as conn:
        row = conn.execute(
            """
            SELECT w.*, s.id AS session_id, s.interview_score,
                   s.evaluation AS interview_evaluation,
                   a.score AS aptitude_score, a.percentage AS aptitude_percentage,
                   COALESCE(a.total_score, a.percentage) AS assessment_score,
                   COALESCE(a.total_passed, a.passed) AS assessment_passed,
                   a.total_score, a.total_passed, a.passed AS aptitude_passed
            FROM ai_recruitment_workflows w
            JOIN ai_interview_sessions s ON s.workflow_id = w.id
            JOIN ai_aptitude_sessions a ON a.workflow_id = w.id
            WHERE w.id = %s AND w.status = 'completed'
              AND s.status = 'completed'
            """,
            (workflow_id,),
        ).fetchone()
    return dict(row) if row else None


def completed_interview_transcript(session_id: str) -> list[dict[str, str]]:
    with connect_database() as conn:
        rows = conn.execute(
            """
            SELECT question, category, answer, evaluation
            FROM ai_interview_answers
            WHERE session_id = %s AND score IS NOT NULL
            ORDER BY created_at, question_id
            """,
            (session_id,),
        ).fetchall()
    return [
        {
            "question": str(row["question"]),
            "category": str(row["category"]),
            "answer": str(row["answer"]),
            "evaluation": str(row["evaluation"] or ""),
        }
        for row in rows
    ]
