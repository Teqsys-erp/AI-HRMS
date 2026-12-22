# AI-HRMS API

This FastAPI service exposes public Careers endpoints, generates job
descriptions, and processes candidate applications through the configured
local Ollama model. HR operations use the existing protected Next.js BFF
session boundary. This checkout contains a Vite React frontend and FastAPI
backend, but no Next.js application or BFF route source to modify. The Vite
development proxy forwards `/api` to FastAPI and `/bff` to the external BFF.

## Configure

1. Create a dedicated Frappe integration user with only the permissions needed
   for published Job Opening reads, Job Applicant reads/creation/update, private
   File creation and retrieval, and the approved Frappe email method.
2. Set `FRAPPE_INTERNAL_URL`, `FRAPPE_API_KEY`, and `FRAPPE_API_SECRET` in the
   backend process environment or in a local `backend/.env` file. Do not put
   credentials in frontend `VITE_` variables or send them through the browser.
   Use HTTPS in production; HTTP is accepted only for localhost development.
3. Set `CAREERS_CORS_ORIGINS` to the exact public frontend origins.
4. Copy the frontend `.env.example` to `.env.local` and set
   `VITE_CAREERS_API_BASE_URL` to this API's base URL.
5. Ensure Ollama is running at `OLLAMA_BASE_URL` and has the configured
   `OLLAMA_MODEL` installed. The current verified local model is
   `llama3.2:1b`. No Ollama credentials are required by the local service.
6. Configure `DATABASE_URL` with a PostgreSQL connection string in the backend
   environment. Never put database credentials in frontend variables.
7. Configure `BFF_INTERNAL_URL` to the trusted Next.js BFF origin so FastAPI can
   validate the browser's existing session using `/api/auth/session`. The BFF
   source is not modified. In production, the frontend and API must be deployed
   so the browser sends its BFF session cookie to this API (prefer a same-site
   reverse proxy).
8. Set `PUBLIC_FRONTEND_URL` to the public frontend origin used in interview
   invitation links.

Apply the schema before starting the API:

```powershell
psql "$env:DATABASE_URL" -f migrations/001_ai_recruitment.sql
psql "$env:DATABASE_URL" -f migrations/002_aptitude_exam.sql
psql "$env:DATABASE_URL" -f migrations/003_recruitment_criteria.sql
psql "$env:DATABASE_URL" -f migrations/004_assessment_invitation_delivery_retry.sql
psql "$env:DATABASE_URL" -f migrations/005_recruitment_stage.sql
psql "$env:DATABASE_URL" -f migrations/006_automated_recruitment_stages.sql
psql "$env:DATABASE_URL" -f migrations/007_resume_screening_status.sql
psql "$env:DATABASE_URL" -f migrations/008_email_delivery_history.sql
psql "$env:DATABASE_URL" -f migrations/009_workflow_and_email_recovery.sql
psql "$env:DATABASE_URL" -f migrations/010_resume_screening_integrity.sql
```

The public API returns only records whose Frappe `publish` field is true and
whose `status` is `Open`. It exposes an allowlist of public job fields and
rechecks visibility for detail requests. Frappe credentials are sent only in a
server-side `Authorization` header; session cookies and SIDs are not used.
Candidates submit applications with
`POST /api/public/jobs/{job_id}/applications` using multipart fields
`full_name`, `email`, `mobile`, optional candidate details, `cover_letter`,
`consent`, and `resume`, plus a UUID `Idempotency-Key` header. The API creates
a Frappe Job Applicant, links `job_title` to the Job Opening ID, checks email
and normalized phone against existing candidates before creation, and uploads
the resume as a private attachment. A repeat submission for the same candidate
and opening reuses the saved applicant and reports
`application_status` as `existing` so a previously unqueued workflow can be
resumed without creating a duplicate or sending a second confirmation email.
The current Frappe schema
has no separate Job Application DocType, so a candidate already linked to a
different opening receives a conflict response; the integration does not
overwrite the existing `job_title` or create a duplicate Job Applicant.

Authorized HR users can use
`POST /api/hr/recruitment/job-openings/{job_id}/applications` with the same
multipart fields. This route verifies the existing BFF session and HR role,
confirms the selected Job Opening exists (including draft or closed openings),
and saves through the same Frappe Job Applicant and private-resume workflow.
The integration maps the applicant name, email, normalized 10-digit phone,
selected Job Opening ID (`job_title`), and supported personal fields to the
configured Job Applicant schema. The current payload expects these site-specific
fields to exist and have compatible field types/options:
`custom_first_name`, `custom_last_name`, `custom_gender`,
`custom_marital_status`, and `custom_date_of_birth`; supported additional
fields include `custom_qualification`, `custom_experience_years`,
`custom_current_location`, `custom_skill`, `custom_mobile_number_1`, and
`custom_mobile_number_2`.
The Applied Candidates section updates recruitment stages through
`PUT /api/hr/recruitment/job-openings/{job_id}/applications/{applicant_id}/status`.
The API verifies the applicant's linked Job Opening before updating the
Frappe `custom_application_status` field. Configure that field's Select options
to include `Applied`, `Shortlisted`, `Interviewed`, and `Offer` on the deployed
Frappe site.
Public applications use the existing `Website Listing` Job Applicant
Source; HR manual applications use the existing `Walk In` source because no
`Manual/HR` source record is configured. The resume is uploaded as a private
Frappe File and its private URL is written to and verified in
`resume_attachment`; AI retrieval additionally verifies File privacy and its
link to the expected Job Applicant before reading it with authenticated
server-side access.
Frappe validation errors are returned explicitly rather than silently
dropped, and successful responses include the actual Frappe applicant ID.
Confirm the required custom fields, their options, the Job Applicant status
options, and the `resume_attachment` Attach field against the deployed site's
DocType metadata. This workspace has no Frappe DocType export or Error Log, so
the instance's actual schema and any historical HTTP 500 traceback cannot be
verified from source alone.
The created application uses the existing `Open` status and can be queued for
the normal AI recruitment workflow. HR review uses the authenticated BFF route
`GET /api/portal/recruitment/job-applicants?page=1&pageSize=100`; this public
FastAPI service does not expose HR application records or private resume files.
The `POST /api/ai/job-description` endpoint accepts job details and returns a
generated Markdown description. It does not create or publish a Frappe record.
Ollama failures and malformed model output return explicit errors; generated
content must be reviewed before saving.

PostgreSQL persists job criteria, screening evidence, aptitude sessions and
answers, interview sessions and answers, email delivery records and attempts,
HR decisions, audit events, and final evaluations. Public and HR-created
applications share the same workflow queue after Frappe confirms the private
resume upload. If PostgreSQL is unavailable or queueing fails, the API returns
503 rather than reporting a successful submission; retrying with the same
email and job reuses the saved Frappe application and attempts to queue it.
Stale workflow claims are retried up to the configured limit, then marked
failed/Needs HR Review instead of remaining indefinitely in `processing`.
SMTP responses and individual email attempts are stored for profile history.
SMTP acceptance is not reported as delivery; only recorded provider delivery
evidence can produce the `Delivered` status.

Resume matching scores use the percentage of unique required job skills backed
by verified resume evidence, rounded to the nearest integer from 0 to 100.
Screening with no verifiable skill, project, or certification evidence has no
score and is routed to HR review rather than being treated as a zero-score
rejection. Completed rejections, eligible screenings, and HR reviews are stored
as distinct workflow outcomes; only completed eligible/rejected screenings
trigger the corresponding candidate email.

The Job Postings create/edit workflow saves required skills, optional
education/experience criteria, resume-match threshold (85% by default), online
assessment threshold (70%), interview threshold (70%), question counts (20
MCQs and 2 coding prompts), Python coding language, resume-based interviews,
and final recommendation thresholds per job in PostgreSQL. The `/interviews`
page is reserved for interview management and recommendations. Candidates
below a saved job threshold do not pass that recruitment round.

Eligible candidates receive an assessment invitation only after the resume
score and configured experience/education requirements pass. The invitation
uses the saved per-job question counts and passing percentage, and links to the
existing candidate aptitude page. The current engine defaults to 20 MCQs, 2
Python coding questions, a normalized 0-100% assessment score, and a 70%
passing threshold; these settings do not match a requested 23-question, 50-mark,
20/50 assessment format. The assessment engine has not been changed to force
that format. Delivery retries are offered only after the provider confirms the
previous email was not delivered; SMTP retry is allowed only after a confirmed
non-delivery response. Uncertain SMTP outcomes are not resent automatically to
avoid duplicate messages.

Qualified candidates receive the configured number of role-specific MCQs and
coding prompts. The backend stores answers and calculates MCQ and total
assessment results. Candidate Python source is stored but is never executed by
FastAPI; until isolated coding scoring is integrated, the total assessment
score remains pending and the candidate cannot pass the assessment or become
interview-eligible. Exam and interview tokens are candidate-specific, expiring,
and stored as hashes. Invitation emails are idempotent; SMTP acceptance is
stored separately from final delivery, and the per-attempt provider response is
available in the candidate profile.

Interview questions and evaluations use the configured Ollama model. Answers,
scores, evidence, and recommendations are stored in PostgreSQL. The final
report combines resume screening, skill matches, aptitude results, and
interview evaluation. HR can view the protected candidate pipeline and resume,
and record an accept/reject decision with remarks. Acceptance is rejected
unless the candidate passes the saved resume, assessment, and interview
thresholds for that job. Decision maker, timestamp, and audit events are
retained. AI recommendations are advisory; HR retains final hiring authority.

HR endpoints require a verified BFF session and an HR role:

- `GET /api/hr/ai-recruitment/jobs/{job_id}/criteria`
- `PUT /api/hr/ai-recruitment/jobs/{job_id}/criteria`
- `GET /api/hr/ai-recruitment/recommendations`
- `GET /api/hr/ai-recruitment/recommendations/{workflow_id}`
- `GET /api/hr/ai-recruitment/interviews/overview`
- `POST /api/hr/ai-recruitment/workflows/{workflow_id}/interview/start`
- `GET /api/hr/ai-recruitment/workflows`
- `GET /api/hr/ai-recruitment/workflows/{workflow_id}`
- `GET /api/hr/ai-recruitment/workflows/{workflow_id}/resume`
- `POST /api/hr/ai-recruitment/workflows/{workflow_id}/assessment-invitation/retry`
- `PUT /api/hr/ai-recruitment/workflows/{workflow_id}/decision`

Candidate aptitude endpoints use the private, expiring invitation token:

- `POST /api/candidate/aptitude/start`
- `POST /api/candidate/aptitude/answers`
- `POST /api/candidate/aptitude/coding-answers`
- `POST /api/candidate/aptitude/submit`

Candidate interview endpoints use a separate private, expiring invitation
token and reject candidates without a recorded aptitude pass:

- `POST /api/candidate/interviews/start`
- `POST /api/candidate/interviews/answers`

Resume screening supports PDF and DOCX text extraction. A legacy DOC resume
remains stored in Frappe but cannot be screened by this parser; the workflow
records the parser limitation and routes the candidate to HR review instead of
leaving the application in an automatic retry loop. Protected characteristics
and contact details are excluded or redacted where detected, and evidence must
match quoted resume/answer text. Model output may still be incomplete and is
advisory, not a hiring decision.

Resume uploads are limited to 200 MiB by the frontend and API. The API accepts
multipart uploads and forwards them as multipart to Frappe without Base64
encoding. Configure every deployment proxy/load balancer to allow at least
201 MiB request bodies and sufficiently long upload/read timeouts. Configure
the Frappe site/global maximum file size to at least 200 MiB as well. This
repository contains no Nginx, Next.js BFF, or Frappe server configuration, so
those external limits must be set and confirmed by the deployment operator;
the application-side limit alone does not establish end-to-end 200 MiB support.

## Run locally

From this directory, install `requirements.txt`, then run:

```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The service fails a Careers request with a clear 503 response when Frappe
credentials are not configured, and returns a gateway error if Frappe cannot be
reached. These conditions are not treated as an empty job list.
Live end-to-end screening/interview verification requires a configured
PostgreSQL database, an approved staging candidate/application, and working
Frappe outgoing email. No candidate record is fabricated.

## Tests

From this directory, run:

```powershell
python -m unittest discover -s tests
```
