"""Schemas for transcription job lifecycle and health diagnostics."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class JobStatus(str, Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class JobStage(str, Enum):
    QUEUED = "queued"
    VALIDATING = "validating"
    DECODING = "decoding"
    TRANSCRIBING = "transcribing"
    ISOLATING_VOCALS = "isolating_vocals"
    ALIGNING = "aligning"
    FINALIZING = "finalizing"
    DONE = "done"


class SafeError(BaseModel):
    """User-safe error payload — never includes server paths or stack traces."""

    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=1, max_length=64)
    message: str = Field(min_length=1, max_length=500)


class JobCreateOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str | None = Field(default=None, max_length=16)
    vocal_isolation: str = Field(
        default="auto",
        pattern=r"^(auto|always|never)$",
        description="auto: run only when transcript quality is low; always; never",
    )
    model_size: str | None = Field(
        default=None,
        pattern=r"^(tiny|base|small|medium|large-v2|large-v3)$",
    )


class JobResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job_id: str
    status: JobStatus
    stage: JobStage
    progress: float = Field(ge=0.0, le=1.0)
    created_at: datetime
    updated_at: datetime
    expires_at: datetime
    result_url: str | None = None
    error: SafeError | None = None
    warnings: list[str] = Field(default_factory=list)


class JobDeleteResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job_id: str
    deleted: bool
    message: str


class HealthResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str
    ffmpeg_available: bool
    ffprobe_available: bool
    ml_backends: dict[str, bool]
    limits: dict[str, Any]
    active_jobs: int
