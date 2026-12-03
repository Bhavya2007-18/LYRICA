"""Versioned /api/v1 endpoints for LYRICA backend."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, File, Form, HTTPException, Request, UploadFile, status
from pydantic import ValidationError

from app.audio_processing.media import ffmpeg_available, ffprobe_available
from app.config import Settings
from app.creative.planner import generate_scene_plans, validate_scene_plans
from app.jobs.manager import JobManager
from app.schemas.jobs import (
    HealthResponse,
    JobCreateOptions,
    JobDeleteResponse,
    JobResponse,
    JobStatus,
)
from app.schemas.lyrics import LyricsDocument
from app.schemas.scenes import (
    ScenePlanRequest,
    ScenePlanResponse,
    ScenePlanValidationResult,
)
from app.services.rate_limiter import SlidingWindowRateLimiter
from app.services.storage import JobStorage, UploadTooLargeError
from app.transcription.engine import detect_available_backends

router = APIRouter(prefix="/api/v1", tags=["v1"])


def _get_settings(request: Request) -> Settings:
    return request.app.state.settings


def _get_job_manager(request: Request) -> JobManager:
    return request.app.state.job_manager


def _get_storage(request: Request) -> JobStorage:
    return request.app.state.storage


def _enforce_rate_limit(request: Request) -> None:
    limiter: SlidingWindowRateLimiter = request.app.state.rate_limiter
    client_host = request.client.host if request.client else "unknown"
    if not limiter.allow(client_host):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": "RATE_LIMIT_EXCEEDED",
                "message": "Too many requests. Please wait before retrying.",
            },
        )


@router.get("/health", response_model=HealthResponse)
async def health(request: Request) -> HealthResponse:
    settings = _get_settings(request)
    manager = _get_job_manager(request)
    return HealthResponse(
        status="ok",
        ffmpeg_available=ffmpeg_available(),
        ffprobe_available=ffprobe_available(),
        ml_backends=detect_available_backends(),
        limits={
            "max_upload_mb": settings.max_upload_mb,
            "max_duration_seconds": settings.max_duration_seconds,
            "max_concurrent_jobs": settings.max_concurrent_jobs,
            "job_timeout_seconds": settings.job_timeout_seconds,
            "retention_ttl_seconds": settings.retention_ttl_seconds,
        },
        active_jobs=manager.active_job_count,
    )


@router.post(
    "/transcription-jobs",
    response_model=JobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_transcription_job(
    request: Request,
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
    vocal_isolation: str = Form(default="auto"),
    model_size: str | None = Form(default=None),
) -> JobResponse:
    _enforce_rate_limit(request)
    settings = _get_settings(request)
    storage = _get_storage(request)
    manager = _get_job_manager(request)

    try:
        options = JobCreateOptions(
            language=language.strip() if language else None,
            vocal_isolation=vocal_isolation,
            model_size=model_size.strip() if model_size else None,
        )
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "INVALID_OPTIONS",
                "message": exc.errors()[0].get("msg", "Invalid processing options."),
            },
        ) from exc

    job_id = manager.create_job_id()
    try:
        saved_path = await storage.save_upload(
            job_id,
            file,
            max_bytes=settings.max_upload_bytes,
        )
    except UploadTooLargeError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail={"code": "FILE_TOO_LARGE", "message": str(exc)},
        ) from exc

    record = manager.submit_job(
        job_id=job_id,
        source_path=saved_path,
        options=options,
    )
    return record.to_response()


@router.get("/transcription-jobs/{job_id}", response_model=JobResponse)
async def get_transcription_job(job_id: str, request: Request) -> JobResponse:
    manager = _get_job_manager(request)
    record = manager.get_job(job_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "JOB_NOT_FOUND", "message": "Transcription job not found."},
        )
    return record.to_response()


@router.get("/transcription-jobs/{job_id}/result", response_model=LyricsDocument)
async def get_transcription_result(job_id: str, request: Request) -> LyricsDocument:
    manager = _get_job_manager(request)
    record = manager.get_job(job_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "JOB_NOT_FOUND", "message": "Transcription job not found."},
        )
    if record.status != JobStatus.COMPLETED or record.result is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "JOB_NOT_COMPLETED",
                "message": f"Job is currently '{record.status.value}' and has no completed result.",
            },
        )
    return record.result


@router.delete("/transcription-jobs/{job_id}", response_model=JobDeleteResponse)
async def delete_transcription_job(job_id: str, request: Request) -> JobDeleteResponse:
    manager = _get_job_manager(request)
    deleted = await manager.delete_job(job_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "JOB_NOT_FOUND", "message": "Transcription job not found."},
        )
    return JobDeleteResponse(
        job_id=job_id,
        deleted=True,
        message="Job and temporary audio data deleted.",
    )


@router.post("/lyrics/validate", response_model=LyricsDocument)
async def validate_lyrics_document(document: LyricsDocument) -> LyricsDocument:
    """Validate an edited or imported LyricsDocument against canonical timing rules."""
    return document


@router.post("/scene-plans", response_model=ScenePlanResponse)
async def create_scene_plans(
    payload: ScenePlanRequest, request: Request
) -> ScenePlanResponse:
    _enforce_rate_limit(request)
    settings = _get_settings(request)
    return await generate_scene_plans(
        payload.lyrics,
        settings,
        use_ai=payload.use_ai,
        preferred_mood=payload.preferred_mood,
    )


@router.post("/scene-plans/validate", response_model=ScenePlanValidationResult)
async def validate_untrusted_scene_plans(
    raw_plans: Any = Body(...),
) -> ScenePlanValidationResult:
    return validate_scene_plans(raw_plans)
