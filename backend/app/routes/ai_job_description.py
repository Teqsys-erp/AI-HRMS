from fastapi import APIRouter, HTTPException, status

from app.schemas.job_description import (
    JobDescriptionGenerationRequest,
    JobDescriptionGenerationResponse,
)
from app.services.ollama_job_description import (
    InvalidJobDescriptionResponse,
    OllamaModelUnavailable,
    OllamaUnavailable,
    generate_job_description,
)

router = APIRouter(prefix="/api/ai", tags=["AI assistance"])


@router.post(
    "/job-description",
    response_model=JobDescriptionGenerationResponse,
)
async def create_job_description(
    request: JobDescriptionGenerationRequest,
) -> JobDescriptionGenerationResponse:
    try:
        content = await generate_job_description(request)
    except OllamaModelUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The configured Ollama model is unavailable.",
        ) from error
    except OllamaUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error
    except InvalidJobDescriptionResponse as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Ollama returned an invalid job description. Please try again.",
        ) from error

    return JobDescriptionGenerationResponse(job_description=content)
