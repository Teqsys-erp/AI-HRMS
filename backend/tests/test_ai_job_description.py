import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.ollama_job_description import (
    InvalidJobDescriptionResponse,
    OllamaModelUnavailable,
    _response_text,
)

VALID_DESCRIPTION = """## Job Overview
Role overview.

## About the Role
About the role.

## Responsibilities
- Deliver role-related work.

## Required Qualifications
- Required qualifications.

## Preferred Qualifications
- Preferred qualifications.

## What We Offer
Employer-approved offer details were not provided."""


class JobDescriptionGenerationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)
        self.payload = {
            "job_title": "Data Analyst",
            "department": "Analytics",
            "designation": "Data Analyst",
            "job_level": "Mid",
            "location": "Seattle",
            "employment_type": "Full-time",
            "minimum_experience": 2,
            "maximum_experience": 5,
            "required_skills": "SQL, Python",
            "preferred_skills": "Power BI",
            "education_requirements": "Bachelor's degree",
            "salary_range": "USD 80000 - 100000 / Year",
            "additional_requirements": "Occasional travel",
            "approved_what_we_offer": "Health coverage",
        }

    def test_endpoint_returns_generated_description_and_passes_all_fields(self) -> None:
        with patch(
            "app.routes.ai_job_description.generate_job_description",
            new=AsyncMock(return_value=VALID_DESCRIPTION),
        ) as generate:
            response = self.client.post(
                "/api/ai/job-description",
                json=self.payload,
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"job_description": VALID_DESCRIPTION},
        )
        request = generate.await_args.args[0]
        self.assertEqual(request.model_dump(), self.payload)

    def test_endpoint_rejects_an_invalid_experience_range(self) -> None:
        response = self.client.post(
            "/api/ai/job-description",
            json={
                **self.payload,
                "minimum_experience": 6,
                "maximum_experience": 3,
            },
        )

        self.assertEqual(response.status_code, 422)

    def test_endpoint_returns_clear_unavailable_status_for_missing_model(self) -> None:
        with patch(
            "app.routes.ai_job_description.generate_job_description",
            new=AsyncMock(side_effect=OllamaModelUnavailable()),
        ):
            response = self.client.post(
                "/api/ai/job-description",
                json=self.payload,
            )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json()["detail"],
            "The configured Ollama model is unavailable.",
        )

    def test_invalid_model_output_is_not_returned_as_success(self) -> None:
        with self.assertRaises(InvalidJobDescriptionResponse):
            _response_text({"response": "A description without required sections."})


if __name__ == "__main__":
    unittest.main()
