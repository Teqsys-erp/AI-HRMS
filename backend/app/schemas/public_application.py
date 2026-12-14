import re
from datetime import date
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator


EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_PATTERN = re.compile(r"^\+?[0-9][0-9 .()\-]{6,19}$")
EXPERIENCE_PATTERN = re.compile(r"^(?:0|[1-9]\d?)(?:\.\d{1,2})?$")
GENDER_OPTIONS = {"Male", "Female", "Other", "Perfer not to say"}
MARITAL_STATUS_OPTIONS = {
    "Single",
    "Married",
    "Divorced",
    "Widowed",
    "Perfer not to say",
}
EDUCATION_OPTIONS = {
    "SSC / 10th Pass",
    "HSC / 12th Pass",
    "B.E",
    "ITI",
    "Diploma",
    "Graduate",
    "Post Graduate",
    "Doctorate / Ph.D.",
    "Professional Certification",
}


class PublicApplicationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=2, max_length=140)
    email: str = Field(min_length=3, max_length=254)
    mobile: str = Field(min_length=7, max_length=20)
    alternate_phone_number: str = Field(default="", max_length=20)
    cover_letter: str = Field(default="", max_length=5000)
    date_of_birth: date
    gender: str = Field(min_length=1, max_length=50)
    marital_status: str = Field(min_length=1, max_length=50)
    education: str = Field(default="", max_length=100)
    experience_years: str = Field(default="", max_length=8)
    current_location: str = Field(default="", max_length=140)
    address: str = Field(default="", max_length=500)
    skills: str = Field(default="", max_length=3000)
    linkedin_url: str = Field(default="", max_length=500)
    portfolio_url: str = Field(default="", max_length=500)
    consent: bool

    @field_validator(
        "cover_letter",
        "current_location",
        "address",
        "skills",
        "education",
    )
    @classmethod
    def trim_optional_text(cls, value: str) -> str:
        return value.strip()

    @field_validator("full_name")
    @classmethod
    def require_first_and_last_name(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized.split()) < 2:
            raise ValueError("Enter both a first and last name.")
        return normalized

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized

    @field_validator("mobile")
    @classmethod
    def validate_mobile(cls, value: str) -> str:
        normalized = value.strip()
        if not PHONE_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid mobile number.")
        return normalized

    @field_validator("alternate_phone_number")
    @classmethod
    def validate_alternate_phone(cls, value: str) -> str:
        normalized = value.strip()
        if normalized and not PHONE_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid alternate contact number.")
        return normalized

    @field_validator("date_of_birth")
    @classmethod
    def validate_date_of_birth(cls, value: date) -> date:
        if value >= date.today():
            raise ValueError("Date of birth must be in the past.")
        return value

    @field_validator("gender")
    @classmethod
    def validate_gender(cls, value: str) -> str:
        if not value:
            return value
        if value not in GENDER_OPTIONS:
            raise ValueError("Select a valid gender option.")
        return value

    @field_validator("marital_status")
    @classmethod
    def validate_marital_status(cls, value: str) -> str:
        if not value:
            return value
        if value not in MARITAL_STATUS_OPTIONS:
            raise ValueError("Select a valid marital status.")
        return value

    @field_validator("education")
    @classmethod
    def validate_education(cls, value: str) -> str:
        if not value:
            return value
        if value not in EDUCATION_OPTIONS:
            raise ValueError("Select a valid education option.")
        return value

    @field_validator("experience_years")
    @classmethod
    def validate_experience(cls, value: str) -> str:
        normalized = value.strip()
        if normalized and not EXPERIENCE_PATTERN.fullmatch(normalized):
            raise ValueError("Experience must be a non-negative number of years.")
        return normalized

    @field_validator("linkedin_url", "portfolio_url")
    @classmethod
    def validate_optional_url(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            return ""
        parsed = urlsplit(normalized)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Enter a valid URL beginning with http:// or https://.")
        if parsed.username or parsed.password:
            raise ValueError("URLs must not contain credentials.")
        return normalized

    @field_validator("consent")
    @classmethod
    def require_consent(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Consent is required to submit an application.")
        return value
