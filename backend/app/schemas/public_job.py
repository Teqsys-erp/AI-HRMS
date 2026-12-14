from pydantic import BaseModel


class PublicJobSummary(BaseModel):
    id: str
    title: str
    company: str
    designation: str | None = None
    department: str | None = None
    location: str | None = None
    employment_type: str | None = None
    posted_on: str | None = None
    closes_on: str | None = None
    experience: str | None = None
    description: str | None = None


class PublicJobDetails(PublicJobSummary):
    salary_min: float | None = None
    salary_max: float | None = None
    currency: str | None = None
    salary_per: str | None = None
    publish_salary_range: bool = False
