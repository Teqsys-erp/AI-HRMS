import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routes.ai_recruitment import router as ai_recruitment_router
from app.routes.ai_job_description import router as ai_job_description_router
from app.routes.admin_email import router as admin_email_router
from app.routes.public_jobs import hr_router as hr_candidate_router
from app.routes.public_jobs import router as public_jobs_router
from app.routes.registration import router as registration_router
from app.services.ai_recruitment import (
    process_expired_aptitude_exams,
    process_pending_workflows,
)

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    workers = []
    if settings.database_url:
        workers = [
            asyncio.create_task(process_pending_workflows()),
            asyncio.create_task(process_expired_aptitude_exams()),
        ]
    try:
        yield
    finally:
        for worker in workers:
            worker.cancel()
        await asyncio.gather(*workers, return_exceptions=True)


app = FastAPI(
    title="AI-HRMS Public Careers API",
            docs_url="/docs",
            redoc_url="/redoc",
            openapi_url="/openapi.json",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Accept", "Content-Type", "Idempotency-Key"],
)
app.include_router(public_jobs_router)
app.include_router(hr_candidate_router)
app.include_router(registration_router)
app.include_router(ai_job_description_router)
app.include_router(ai_recruitment_router)
app.include_router(admin_email_router)
