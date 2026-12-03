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

    # Configurable audio & job limits (04_AUDIO_LYRICS_PIPELINE.md §3)
    max_upload_mb: int = Field(default=50, ge=1, le=500)
    max_duration_seconds: float = Field(default=900.0, gt=0.0, le=7200.0)
    max_concurrent_jobs: int = Field(default=2, ge=1, le=32)
    job_timeout_seconds: float = Field(default=600.0, gt=5.0, le=7200.0)
    retention_ttl_seconds: float = Field(default=3600.0, ge=10.0)
    cleanup_interval_seconds: float = Field(default=300.0, ge=5.0)

    # API rate limiting
    rate_limit_requests: int = Field(default=30, ge=1)
    rate_limit_window_seconds: float = Field(default=60.0, gt=0.0)

    # Transcription & alignment pipeline
    transcription_backend: str = Field(
        default="auto",
        description="auto | faster_whisper | whisper",
    )
    whisper_model_size: str = "small"
    whisper_device: str = "auto"
    whisper_compute_type: str = "int8"
    enable_vocal_isolation: bool = True
    vocal_isolation_confidence_threshold: float = Field(default=0.55, ge=0.0, le=1.0)
    hallucination_repeat_ratio_threshold: float = Field(default=0.45, ge=0.1, le=1.0)

    # Optional external LLM creative direction
    creative_llm_api_url: str = ""
    creative_llm_api_key: str = ""
    creative_llm_model: str = ""
    creative_llm_timeout_seconds: float = Field(default=25.0, gt=1.0)

    # CORS
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
