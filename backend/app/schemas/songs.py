"""Schemas for durable songs, processing jobs, SSE progress, and alignment edits."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.jobs import SafeError
from app.schemas.lyrics import LyricsDocument


class PipelineStage(str, Enum):
    UPLOADED = "uploaded"
    VALIDATING = "validating"
    PREPARING_AUDIO = "preparing_audio"
    SEPARATING_VOCALS = "separating_vocals"
    TRANSCRIBING = "transcribing"
    REFINING_TRANSCRIPT = "refining_transcript"
    ALIGNING = "aligning"
    REFINING_SYLLABLES = "refining_syllables"
    READY = "ready"
    FAILED = "failed"
    CANCELLED = "cancelled"


class JobType(str, Enum):
    FULL = "full"
    REALIGN = "realign"
    ALIGN_USER_LYRICS = "align_user_lyrics"


class StageEventRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stage: str
    status: Literal["pending", "running", "completed", "skipped", "failed"]
    reason: str | None = None
    progress: float = Field(default=0.0, ge=0.0, le=1.0)


class ProcessOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str | None = Field(default=None, max_length=16)
    vocal_isolation: Literal["auto", "always", "never"] = "auto"
    model_size: str | None = Field(
        default=None,
        pattern=r"^(tiny|base|small|medium|large-v2|large-v3|large-v3-turbo)$",
    )
    enable_alignment: bool = True
    enable_refinement: bool = True


class ProcessingJobResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job_id: str
    song_id: str
    type: str
    status: str
    stage: str
    stage_progress: float = Field(ge=0.0, le=1.0)
    overall_progress: float = Field(ge=0.0, le=1.0)
    attempt: int = 1
    stages: list[StageEventRecord] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    error: SafeError | None = None
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None


class SongResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    artist: str
    original_filename: str
    mime: str
    file_size: int
    duration_s: float
    sample_rate: int
    channels: int
    codec: str
    status: str
    latest_version: int = 0
    granularity: str | None = None
    language: str | None = None
    audio_url: str
    events_url: str
    timeline_url: str
    created_at: datetime
    expires_at: datetime
    latest_job: ProcessingJobResponse | None = None


class SongCreateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    song: SongResponse
    job: ProcessingJobResponse


class SongListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    songs: list[SongResponse]
    total: int


class EditLyricsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timeline: LyricsDocument
    note: str | None = Field(default=None, max_length=250)


class RealignRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scope: Literal["lines", "all"] = "lines"
    line_ids: list[str] = Field(default_factory=list)
    version: int | None = None


class AlignUserLyricsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=50000)
    language: str | None = Field(default=None, max_length=16)


class TranscriptTextResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    song_id: str
    version: int
    language: str | None = None
    text: str


class ReadinessResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ready", "degraded", "unavailable"]
    database: bool
    storage: bool
    ffmpeg: bool
    ffprobe: bool
    ml_backends: dict[str, bool]
    cached_align_models: dict[str, bool]
    worker_mode: str
    queued_jobs: int
    running_jobs: int
    details: dict[str, Any] = Field(default_factory=dict)
