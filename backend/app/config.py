
import ipaddress
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class FrappeConfigurationError(Exception):
    pass


class SMTPConfigurationError(Exception):
    pass


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parent.parent / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    frappe_internal_url: str | None = None
    frappe_api_key: SecretStr | None = None
    frappe_api_secret: SecretStr | None = None
    database_url: SecretStr | None = None
    bff_internal_url: str = "http://127.0.0.1:3000"
    public_frontend_url: str = "http://localhost:5173"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = Field(
        default="llama3.2:1b",
        min_length=1,
        max_length=128,
        pattern=r"^\S+$",
    )
    ollama_timeout_seconds: float = Field(default=120, gt=0, le=300)
    careers_cors_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173"
    )
    smtp_host: str = Field(default="smtp-relay.brevo.com", min_length=1)
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: SecretStr | None = None
    smtp_password: SecretStr | None = None
    smtp_from_email: str | None = None
    smtp_from_name: str = Field(
        default="AI-HRMS Recruitment",
        min_length=1,
        max_length=128,
    )
    smtp_use_tls: bool = True

    @field_validator("frappe_internal_url")
    @classmethod
    def validate_frappe_internal_url(
        cls, value: str | None
    ) -> str | None:
        if value is None:
            return None

        parsed = urlsplit(value)

        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError(
                "FRAPPE_INTERNAL_URL must be an HTTP(S) URL without credentials, "
                "a query, or a fragment."
            )

        # Development: Allow HTTP for the configured Frappe server.
        # Production: Use HTTPS.
        return value.rstrip("/")

    @field_validator("database_url")
    @classmethod
    def validate_database_url(
        cls, value: SecretStr | None
    ) -> SecretStr | None:
        if value is None:
            return None

        parsed = urlsplit(value.get_secret_value())

        if (
            parsed.scheme not in {"postgres", "postgresql"}
            or not parsed.hostname
        ):
            raise ValueError(
                "DATABASE_URL must be a PostgreSQL connection URL."
            )

        return value

    @property
    def cors_origins(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.careers_cors_origins.split(",")
            if origin.strip()
        ]

    @field_validator("ollama_base_url")
    @classmethod
    def validate_ollama_base_url(cls, value: str) -> str:
        parsed = urlsplit(value)

        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
        ):
            raise ValueError(
                "OLLAMA_BASE_URL must be an HTTP(S) URL without credentials."
            )

        return value.rstrip("/")

    @field_validator("bff_internal_url", "public_frontend_url")
    @classmethod
    def validate_service_url(cls, value: str) -> str:
        parsed = urlsplit(value)

        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
        ):
            raise ValueError(
                "Service URL must be HTTP(S) without credentials."
            )

        return value.rstrip("/")

    def require_frappe_credentials(self) -> tuple[str, str, str]:
        if not self.frappe_internal_url:
            raise FrappeConfigurationError(
                "Frappe URL is not configured."
            )

        api_key = (
            self.frappe_api_key.get_secret_value()
            if self.frappe_api_key
            else ""
        )

        api_secret = (
            self.frappe_api_secret.get_secret_value()
            if self.frappe_api_secret
            else ""
        )

        if not api_key or not api_secret:
            raise FrappeConfigurationError(
                "Frappe credentials are not configured."
            )

        return (
            self.frappe_internal_url.rstrip("/"),
            api_key,
            api_secret,
        )

    def require_smtp_credentials(
        self,
    ) -> tuple[str, int, str, str, str, str, bool]:
        if not self.smtp_host.strip():
            raise SMTPConfigurationError("SMTP host is not configured.")

        username = (
            self.smtp_username.get_secret_value()
            if self.smtp_username
            else ""
        )
        password = (
            self.smtp_password.get_secret_value()
            if self.smtp_password
            else ""
        )
        if not username or not password:
            raise SMTPConfigurationError(
                "SMTP authentication credentials are not configured."
            )
        if not self.smtp_from_email:
            raise SMTPConfigurationError(
                "SMTP sender address is not configured."
            )

        return (
            self.smtp_host.strip(),
            self.smtp_port,
            username,
            password,
            self.smtp_from_email.strip(),
            self.smtp_from_name.strip(),
            self.smtp_use_tls,
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
