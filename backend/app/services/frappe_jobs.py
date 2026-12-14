import json
from collections.abc import Mapping
from typing import Any
from urllib.parse import quote

import httpx

from app.config import FrappeConfigurationError, get_settings
from app.schemas.public_job import PublicJobDetails, PublicJobSummary

FRAPPE_JOB_OPENING_RESOURCE = "/api/resource/Job Opening"
PAGE_SIZE = 100
PUBLIC_JOB_FIELDS = [
    "name",
    "job_title",
    "company",
    "designation",
    "department",
    "location",
    "employment_type",
    "posted_on",
    "closes_on",
    "custom_min_experience",
    "custom_max_experience",
    "lower_range",
    "upper_range",
    "currency",
    "salary_per",
    "publish_salary_range",
    "description",
    "publish",
    "status",
]
PUBLIC_JOB_FILTERS = [
    ["publish", "=", 1],
    ["status", "=", "Open"],
]


class FrappeJobsUnavailable(Exception):
    pass


def is_public_opening(record: Mapping[str, Any]) -> bool:
    published = record.get("publish")
    is_published = published is True or published == 1 or published == "1"
    return is_published and record.get("status") == "Open"


def filter_public_openings(
    records: list[Mapping[str, Any]],
) -> list[Mapping[str, Any]]:
    return [record for record in records if is_public_opening(record)]


def _optional_text(record: Mapping[str, Any], field: str) -> str | None:
    value = record.get(field)
    if not isinstance(value, str):
        return None
    normalized = value.strip()
    return normalized or None


def _summary(record: Mapping[str, Any]) -> PublicJobSummary | None:
    name = _optional_text(record, "name")
    title = _optional_text(record, "job_title")
    company = _optional_text(record, "company")
    if not name or not title or not company:
        return None

    minimum = record.get("custom_min_experience")
    maximum = record.get("custom_max_experience")
    experience = None
    if isinstance(minimum, int) and isinstance(maximum, int):
        experience = f"{minimum}-{maximum} years"
    elif isinstance(minimum, int):
        experience = f"{minimum}+ years"
    elif isinstance(maximum, int):
        experience = f"Up to {maximum} years"

    return PublicJobSummary(
        id=name,
        title=title,
        company=company,
        designation=_optional_text(record, "designation"),
        department=_optional_text(record, "department"),
        location=_optional_text(record, "location"),
        employment_type=_optional_text(record, "employment_type"),
        posted_on=_optional_text(record, "posted_on"),
        closes_on=_optional_text(record, "closes_on"),
        experience=experience,
        description=_optional_text(record, "description"),
    )


def _details(record: Mapping[str, Any]) -> PublicJobDetails | None:
    summary = _summary(record)
    if not summary:
        return None

    def optional_number(field: str) -> float | None:
        value = record.get(field)
        if isinstance(value, bool):
            return None
        if isinstance(value, (int, float)):
            return float(value)
        if isinstance(value, str):
            try:
                return float(value.strip())
            except ValueError:
                return None
        return None

    publish_salary_range = record.get("publish_salary_range")
    salary_visible = (
        publish_salary_range is True
        or publish_salary_range == 1
        or publish_salary_range == "1"
    )
    return PublicJobDetails(
        **summary.model_dump(),
        salary_min=optional_number("lower_range"),
        salary_max=optional_number("upper_range"),
        currency=_optional_text(record, "currency"),
        salary_per=_optional_text(record, "salary_per"),
        publish_salary_range=salary_visible,
    )


def _response_records(payload: Any) -> list[Mapping[str, Any]]:
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise FrappeJobsUnavailable("Unexpected Frappe response.")
    return [
        record
        for record in payload["data"]
        if isinstance(record, Mapping)
    ]


async def list_public_jobs() -> list[PublicJobSummary]:
    try:
        base_url, api_key, api_secret = (
            get_settings().require_frappe_credentials()
        )
    except FrappeConfigurationError:
        raise

    headers = {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }
    results: list[PublicJobSummary] = []
    offset = 0

    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(10.0),
        ) as client:
            while True:
                response = await client.get(
                    FRAPPE_JOB_OPENING_RESOURCE,
                    params={
                        "fields": json.dumps(PUBLIC_JOB_FIELDS),
                        "filters": json.dumps(PUBLIC_JOB_FILTERS),
                        "limit_start": str(offset),
                        "limit_page_length": str(PAGE_SIZE),
                        "order_by": "posted_on desc",
                    },
                )
                response.raise_for_status()
                records = _response_records(response.json())
                visible_records = filter_public_openings(records)

                for record in visible_records:
                    summary = _summary(record)
                    if summary:
                        results.append(summary)

                if len(records) < PAGE_SIZE:
                    break
                offset += PAGE_SIZE
    except FrappeConfigurationError:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeJobsUnavailable(
            "Could not retrieve public job openings."
        ) from None

    return results


async def get_public_job(job_id: str) -> PublicJobDetails | None:
    try:
        base_url, api_key, api_secret = (
            get_settings().require_frappe_credentials()
        )
    except FrappeConfigurationError:
        raise

    headers = {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(10.0),
        ) as client:
            response = await client.get(
                f"{FRAPPE_JOB_OPENING_RESOURCE}/{quote(job_id, safe='')}",
            )
            if response.status_code == httpx.codes.NOT_FOUND:
                return None
            response.raise_for_status()
            record = _response_records(
                {"data": [response.json().get("data")]}
            )
    except FrappeConfigurationError:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeJobsUnavailable(
            "Could not retrieve the public job opening."
        ) from None

    if len(record) != 1 or not is_public_opening(record[0]):
        return None
    return _details(record[0])


async def get_hr_job_snapshot(job_id: str) -> dict[str, str] | None:
    try:
        base_url, api_key, api_secret = (
            get_settings().require_frappe_credentials()
        )
    except FrappeConfigurationError:
        raise

    headers = {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(10.0),
        ) as client:
            response = await client.get(
                f"{FRAPPE_JOB_OPENING_RESOURCE}/{quote(job_id, safe='')}",
            )
            if response.status_code == httpx.codes.NOT_FOUND:
                return False
            response.raise_for_status()
            payload = response.json()
    except FrappeConfigurationError:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeJobsUnavailable(
            "Could not verify the selected job opening."
        ) from None

    record = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(record, Mapping) or record.get("name") != job_id:
        return None
    return {
        "name": job_id,
        "title": str(record.get("job_title") or ""),
        "description": str(record.get("description") or ""),
        "company": str(record.get("company") or ""),
        "designation": str(record.get("designation") or ""),
        "location": str(record.get("location") or ""),
    }
