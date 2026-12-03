"""Shared Pydantic contracts for lyrics, jobs, and creative scene plans."""

from app.schemas.jobs import (
    HealthResponse,
    JobCreateOptions,
    JobDeleteResponse,
    JobResponse,
    JobStage,
    JobStatus,
    SafeError,
)
from app.schemas.lyrics import LyricLine, LyricsDocument, TimedWord
from app.schemas.scenes import (
    ALLOWED_ANCHORS,
    ALLOWED_ANIMATIONS,
    ALLOWED_ASSETS,
    ALLOWED_COMPOSITIONS,
    ALLOWED_MOODS,
    ALLOWED_TRANSITIONS,
    SceneElement,
    ScenePlan,
    ScenePlanRequest,
    ScenePlanResponse,
    ScenePlanValidationResult,
)

__all__ = [
    "ALLOWED_ANCHORS",
    "ALLOWED_ANIMATIONS",
    "ALLOWED_ASSETS",
    "ALLOWED_COMPOSITIONS",
    "ALLOWED_MOODS",
    "ALLOWED_TRANSITIONS",
    "HealthResponse",
    "JobCreateOptions",
    "JobDeleteResponse",
    "JobResponse",
    "JobStage",
    "JobStatus",
    "LyricLine",
    "LyricsDocument",
    "SafeError",
    "SceneElement",
    "ScenePlan",
    "ScenePlanRequest",
    "ScenePlanResponse",
    "ScenePlanValidationResult",
    "TimedWord",
]
