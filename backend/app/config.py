"""Backend configuration and configurable processing limits."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="LYRICA_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    env: str = "development"
    temp_dir: Path = Field(default=Path("tmp/jobs"))
    storage_dir: Path = Field(default=Path("tmp/storage"))
    database_url: str = Field(default="")
    redis_url: str = Field(default="")
    run_inline_worker: bool = True
    worker_poll_interval_seconds: float = Field(default=0.4, ge=0.05, le=10.0)

    # Configurable audio & job limits
    max_upload_mb: int = Field(default=50, ge=1, le=500)
    max_duration_seconds: float = Field(default=900.0, gt=0.0, le=7200.0)
    max_concurrent_jobs: int = Field(default=2, ge=1, le=32)
    job_timeout_seconds: float = Field(default=600.0, gt=5.0, le=7200.0)
    retention_ttl_seconds: float = Field(default=3600.0, ge=10.0)
    song_retention_seconds: float = Field(default=7 * 24 * 3600.0, ge=60.0)
    cleanup_interval_seconds: float = Field(default=300.0, ge=5.0)
    max_job_attempts: int = Field(default=2, ge=1, le=5)

    # API rate limiting
    rate_limit_requests: int = Field(default=60, ge=1)
    rate_limit_window_seconds: float = Field(default=60.0, gt=0.0)

    # Transcription & alignment pipeline
    transcription_backend: str = Field(
        default="auto",
        description="auto | faster_whisper | whisper",
    )
    whisper_model_size: str = "small"
    whisper_device: str = "auto"
    whisper_compute_type: str = "int8"
    enable_whisperx_alignment: bool = True
    whisperx_cache_only: bool = True
    enable_vocal_isolation: bool = True
    vocal_isolation_confidence_threshold: float = Field(default=0.58, ge=0.0, le=1.0)
    hallucination_repeat_ratio_threshold: float = Field(default=0.42, ge=0.1, le=1.0)
    enable_refinement_pass: bool = True

    # Optional external LLM creative direction
    creative_llm_api_url: str = ""
    creative_llm_api_key: str = ""
    creative_llm_model: str = ""
    creative_llm_timeout_seconds: float = Field(default=25.0, gt=1.0)

    # Observability
    sentry_dsn: str = ""
    log_json: bool = False

    # CORS
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    @property
    def effective_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        db_path = (self.temp_dir.parent / "lyrica.db").resolve()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite+aiosqlite:///{db_path.as_posix()}"

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
