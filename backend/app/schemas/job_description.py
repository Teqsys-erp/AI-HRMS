from pydantic import BaseModel, ConfigDict, Field, model_validator


class JobDescriptionGenerationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    job_title: str = Field(min_length=1, max_length=140)
    department: str | None = Field(default=None, max_length=140)
    designation: str | None = Field(default=None, max_length=140)
    job_level: str = Field(min_length=1, max_length=40)
    location: str | None = Field(default=None, max_length=140)
    employment_type: str | None = Field(default=None, max_length=100)
    minimum_experience: int | None = Field(default=None, ge=0, le=80)
    maximum_experience: int | None = Field(default=None, ge=0, le=80)
    required_skills: str = Field(default="", max_length=4000)
    preferred_skills: str = Field(default="", max_length=4000)
    education_requirements: str = Field(default="", max_length=4000)
    salary_range: str = Field(default="", max_length=300)
    additional_requirements: str = Field(default="", max_length=5000)
    approved_what_we_offer: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def validate_experience_range(self) -> "JobDescriptionGenerationRequest":
        if (
            self.minimum_experience is not None
            and self.maximum_experience is not None
            and self.minimum_experience > self.maximum_experience
        ):
            raise ValueError(
                "Minimum experience cannot exceed maximum experience."
            )
        return self


class JobDescriptionGenerationResponse(BaseModel):
    job_description: str = Field(min_length=1, max_length=20000)
