"""Durable /api/v1/songs endpoints: upload, SSE progress, audio Range streaming,
timeline v2, manual editing, partial re-alignment, user-lyrics alignment, export, and /ready.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import AsyncIterator

from fastapi import (
    APIRouter,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy import func, select

from app.alignment.forced_aligner import check_cached_align_models
from app.audio_processing.media import (
    AudioValidationError,
    ffmpeg_available,
    ffprobe_available,
    probe_audio_file,
)
from app.config import Settings
from app.db.models import LyricVersionRecord, ProcessingJobRecord, SongRecord
from app.db.session import Database
from app.schemas.jobs import SafeError
from app.schemas.lyrics import LyricsDocument
from app.schemas.songs import (
    AlignUserLyricsRequest,
    EditLyricsRequest,
    JobType,
    ProcessOptions,
    ProcessingJobResponse,
    ReadinessResponse,
    RealignRequest,
    SongCreateResponse,
    SongListResponse,
    SongResponse,
    StageEventRecord,
    TranscriptTextResponse,
)
from app.services.exporters import export_timeline
from app.services.object_storage import StorageBackend
from app.services.rate_limiter import SlidingWindowRateLimiter
from app.services.storage import UploadTooLargeError
from app.transcription.engine import detect_available_backends
from app.worker.runner import JobEventHub, SongWorker

router = APIRouter(prefix="/api/v1", tags=["songs-v2"])


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _db(request: Request) -> Database:
    return request.app.state.db


def _storage(request: Request) -> StorageBackend:
    return request.app.state.object_storage


def _worker(request: Request) -> SongWorker:
    return request.app.state.song_worker


def _hub(request: Request) -> JobEventHub:
    return request.app.state.event_hub


def _settings(request: Request) -> Settings:
    return request.app.state.settings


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


def _parse_title_artist(filename: str) -> tuple[str, str]:
    stem = Path(filename).stem.replace("_", " ").strip()
    parts = [p.strip() for p in stem.split(" - ") if p.strip()]
    if len(parts) >= 2:
        return " - ".join(parts[1:])[:250], parts[0][:250]
    return (stem[:250] or "Untitled Track"), "Local Audio"


def _job_to_response(job: ProcessingJobRecord) -> ProcessingJobResponse:
    stages_raw = json.loads(job.stages_json or "[]")
    warnings_raw = json.loads(job.warnings_json or "[]")
    return ProcessingJobResponse(
        job_id=job.id,
        song_id=job.song_id,
        type=job.type,
        status=job.status,
        stage=job.stage,
        stage_progress=round(job.stage_progress, 4),
        overall_progress=round(job.overall_progress, 4),
        attempt=job.attempt,
        stages=[StageEventRecord.model_validate(s) for s in stages_raw],
        warnings=list(warnings_raw),
        error=(
            SafeError(code=job.error_code, message=job.error_message)
            if job.error_code and job.error_message
            else None
        ),
        created_at=job.created_at,
        updated_at=job.updated_at,
        started_at=job.started_at,
        finished_at=job.finished_at,
    )


def _song_to_response(
    song: SongRecord,
    latest_job: ProcessingJobRecord | None = None,
) -> SongResponse:
    return SongResponse(
        id=song.id,
        title=song.title,
        artist=song.artist,
        original_filename=song.original_filename,
        mime=song.mime,
        file_size=song.file_size,
        duration_s=song.duration_s,
        sample_rate=song.sample_rate,
        channels=song.channels,
        codec=song.codec,
        status=song.status,
        latest_version=song.latest_version,
        granularity=song.granularity,
        language=song.language,
        audio_url=f"/api/v1/songs/{song.id}/audio",
        events_url=f"/api/v1/songs/{song.id}/events",
        timeline_url=f"/api/v1/songs/{song.id}/timeline",
        created_at=song.created_at,
        expires_at=song.expires_at,
        latest_job=_job_to_response(latest_job) if latest_job else None,
    )


async def _get_latest_job(
    session, song_id: str
) -> ProcessingJobRecord | None:
    stmt = (
        select(ProcessingJobRecord)
        .where(ProcessingJobRecord.song_id == song_id)
        .order_by(ProcessingJobRecord.created_at.desc())
        .limit(1)
    )
    return (await session.execute(stmt)).scalar_one_or_none()


async def _get_song_or_404(session, song_id: str) -> SongRecord:
    song = await session.get(SongRecord, song_id)
    if song is None or song.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "SONG_NOT_FOUND", "message": "Song not found."},
        )
    return song


@router.get("/ready", response_model=ReadinessResponse)
async def readiness_probe(request: Request) -> ReadinessResponse:
    settings = _settings(request)
    storage_ok = _storage(request).health_check()
    db_ok = True
    queued = 0
    running = 0
    try:
        async with _db(request).session_factory() as session:
            queued = int(
                (
                    await session.execute(
                        select(func.count()).select_from(ProcessingJobRecord).where(
                            ProcessingJobRecord.status == "queued"
                        )
                    )
                ).scalar_one()
            )
            running = int(
                (
                    await session.execute(
                        select(func.count()).select_from(ProcessingJobRecord).where(
                            ProcessingJobRecord.status == "processing"
                        )
                    )
                ).scalar_one()
            )
    except Exception:
        db_ok = False

    ff_ok = ffmpeg_available()
    fp_ok = ffprobe_available()
    backends = detect_available_backends()
    align_cache = check_cached_align_models()

    if not (db_ok and storage_ok):
        overall = "unavailable"
    elif ff_ok and fp_ok and (backends["faster_whisper"] or backends["whisper"]):
        overall = "ready"
    else:
        overall = "degraded"

    return ReadinessResponse(
        status=overall,  # type: ignore[arg-type]
        database=db_ok,
        storage=storage_ok,
        ffmpeg=ff_ok,
        ffprobe=fp_ok,
        ml_backends=backends,
        cached_align_models=align_cache,
        worker_mode="inline" if settings.run_inline_worker else "external",
        queued_jobs=queued,
        running_jobs=running,
        details={
            "max_upload_mb": settings.max_upload_mb,
            "max_duration_seconds": settings.max_duration_seconds,
            "whisper_model_size": settings.whisper_model_size,
        },
    )


@router.post(
    "/songs",
    response_model=SongCreateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def upload_and_create_song(
    request: Request,
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
    vocal_isolation: str = Form(default="auto"),
    model_size: str | None = Form(default=None),
    enable_alignment: bool = Form(default=True),
    auto_process: bool = Form(default=True),
) -> SongCreateResponse:
    _enforce_rate_limit(request)
    settings = _settings(request)
    storage = _storage(request)

    try:
        options = ProcessOptions(
            language=language.strip() if language else None,
            vocal_isolation=vocal_isolation,  # type: ignore[arg-type]
            model_size=model_size.strip() if model_size else None,
            enable_alignment=enable_alignment,
        )
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_OPTIONS", "message": exc.errors()[0].get("msg", "Invalid options.")},
        ) from exc

    song_id = f"sng_{uuid.uuid4().hex[:14]}"
    orig_name = Path(file.filename or "audio.mp3").name[:256]
    ext = Path(orig_name).suffix.lstrip(".") or "bin"

    try:
        storage_key, size_bytes = await storage.save_upload(
            song_id, file, ext=ext, max_bytes=settings.max_upload_bytes
        )
    except UploadTooLargeError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail={"code": "FILE_TOO_LARGE", "message": str(exc)},
        ) from exc

    audio_path = storage.resolve_path(storage_key)
    try:
        meta = await asyncio.to_thread(
            probe_audio_file,
            audio_path,
            max_duration_seconds=settings.max_duration_seconds,
        )
    except AudioValidationError as exc:
        storage.delete_prefix(f"songs/{song_id}")
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": exc.code, "message": exc.message},
        ) from exc

    fallback_title, fallback_artist = _parse_title_artist(orig_name)
    now = _utcnow()
    song = SongRecord(
        id=song_id,
        title=(meta.title or fallback_title)[:256],
        artist=(meta.artist or fallback_artist)[:256],
        original_filename=orig_name,
        mime=file.content_type or f"audio/{meta.codec_name}",
        file_size=size_bytes,
        duration_s=meta.duration,
        sample_rate=meta.sample_rate,
        channels=meta.channels,
        codec=meta.codec_name,
        storage_key_original=storage_key,
        status="queued" if auto_process else "uploaded",
        created_at=now,
        expires_at=now + timedelta(seconds=settings.song_retention_seconds),
    )
    job = ProcessingJobRecord(
        id=f"job_{uuid.uuid4().hex[:14]}",
        song_id=song_id,
        type=JobType.FULL.value,
        status="queued" if auto_process else "uploaded",
        stage="uploaded",
        options_json=options.model_dump_json(),
        created_at=now,
        updated_at=now,
    )

    async with _db(request).session_factory() as session:
        session.add(song)
        session.add(job)
        await session.commit()

    return SongCreateResponse(
        song=_song_to_response(song, job),
        job=_job_to_response(job),
    )


@router.get("/songs", response_model=SongListResponse)
async def list_songs(request: Request) -> SongListResponse:
    async with _db(request).session_factory() as session:
        stmt = (
            select(SongRecord)
            .where(SongRecord.deleted_at.is_(None))
            .order_by(SongRecord.created_at.desc())
            .limit(100)
        )
        songs = list((await session.execute(stmt)).scalars().all())
        items: list[SongResponse] = []
        for s in songs:
            latest = await _get_latest_job(session, s.id)
            items.append(_song_to_response(s, latest))
    return SongListResponse(songs=items, total=len(items))


@router.get("/songs/{song_id}", response_model=SongResponse)
async def get_song(song_id: str, request: Request) -> SongResponse:
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        latest = await _get_latest_job(session, song_id)
        return _song_to_response(song, latest)


@router.delete("/songs/{song_id}")
async def delete_song(song_id: str, request: Request) -> dict[str, object]:
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        jobs = list(
            (
                await session.execute(
                    select(ProcessingJobRecord).where(ProcessingJobRecord.song_id == song_id)
                )
            )
            .scalars()
            .all()
        )
        for j in jobs:
            if j.status in ("queued", "processing"):
                j.cancel_requested = True
                j.status = "cancelled"
                _worker(request).request_cancel(j.id)
        await session.delete(song)
        await session.commit()

    _storage(request).delete_prefix(f"songs/{song_id}")
    return {"song_id": song_id, "deleted": True}


@router.get("/songs/{song_id}/audio")
async def stream_song_audio(song_id: str, request: Request) -> Response:
    """Stream original uploaded audio with HTTP Range (206 Partial Content) support."""
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        storage_key = song.storage_key_original
        mime = song.mime or "audio/mpeg"

    storage = _storage(request)
    if not storage.exists(storage_key):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "AUDIO_NOT_FOUND", "message": "Stored audio file no longer exists."},
        )
    file_path = storage.resolve_path(storage_key)
    file_size = file_path.stat().st_size

    range_header = request.headers.get("range")
    start = 0
    end = file_size - 1
    status_code = status.HTTP_200_OK

    if range_header and range_header.startswith("bytes="):
        try:
            spec = range_header.replace("bytes=", "").split(",")[0].strip()
            s_str, e_str = spec.split("-", 1)
            start = int(s_str) if s_str else 0
            end = int(e_str) if e_str else file_size - 1
            start = max(0, min(start, file_size - 1))
            end = max(start, min(end, file_size - 1))
            status_code = status.HTTP_206_PARTIAL_CONTENT
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE,
                detail={"code": "INVALID_RANGE", "message": "Invalid byte range header."},
            )

    content_length = end - start + 1

    def _iter_file() -> ...:
        with file_path.open("rb") as f:
            f.seek(start)
            remaining = content_length
            while remaining > 0:
                chunk = f.read(min(65536, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(content_length),
    }
    if status_code == status.HTTP_206_PARTIAL_CONTENT:
        headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"

    return StreamingResponse(
        _iter_file(),
        status_code=status_code,
        media_type=mime,
        headers=headers,
    )


@router.post(
    "/songs/{song_id}/process",
    response_model=ProcessingJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def start_processing(
    song_id: str,
    request: Request,
    options: ProcessOptions | None = None,
) -> ProcessingJobResponse:
    opts = options or ProcessOptions()
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        now = _utcnow()
        job = ProcessingJobRecord(
            id=f"job_{uuid.uuid4().hex[:14]}",
            song_id=song.id,
            type=JobType.FULL.value,
            status="queued",
            stage="uploaded",
            options_json=opts.model_dump_json(),
            created_at=now,
            updated_at=now,
        )
        song.status = "queued"
        session.add(job)
        await session.commit()
        return _job_to_response(job)


@router.post(
    "/songs/{song_id}/retry",
    response_model=ProcessingJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def retry_song_processing(song_id: str, request: Request) -> ProcessingJobResponse:
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        prev = await _get_latest_job(session, song_id)
        now = _utcnow()
        job = ProcessingJobRecord(
            id=f"job_{uuid.uuid4().hex[:14]}",
            song_id=song.id,
            type=prev.type if prev else JobType.FULL.value,
            status="queued",
            stage="uploaded",
            options_json=prev.options_json if prev else "{}",
            attempt=(prev.attempt + 1) if prev else 1,
            created_at=now,
            updated_at=now,
        )
        song.status = "queued"
        session.add(job)
        await session.commit()
        return _job_to_response(job)


@router.post("/jobs/{job_id}/cancel", response_model=ProcessingJobResponse)
async def cancel_job(job_id: str, request: Request) -> ProcessingJobResponse:
    async with _db(request).session_factory() as session:
        job = await session.get(ProcessingJobRecord, job_id)
        if job is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "JOB_NOT_FOUND", "message": "Job not found."},
            )
        job.cancel_requested = True
        if job.status == "queued":
            job.status = "cancelled"
            job.stage = "cancelled"
            job.finished_at = _utcnow()
        _worker(request).request_cancel(job.id)
        await session.commit()
        return _job_to_response(job)


@router.get("/songs/{song_id}/progress", response_model=ProcessingJobResponse)
async def get_song_progress(song_id: str, request: Request) -> ProcessingJobResponse:
    async with _db(request).session_factory() as session:
        await _get_song_or_404(session, song_id)
        latest = await _get_latest_job(session, song_id)
        if latest is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "JOB_NOT_FOUND", "message": "No processing job found for song."},
            )
        return _job_to_response(latest)


@router.get("/songs/{song_id}/events")
async def stream_song_events(song_id: str, request: Request) -> StreamingResponse:
    """Server-Sent Events (SSE) live progress stream for a song's active job."""
    async with _db(request).session_factory() as session:
        await _get_song_or_404(session, song_id)
        latest = await _get_latest_job(session, song_id)

    hub = _hub(request)

    async def _gen() -> AsyncIterator[str]:
        q = hub.subscribe(song_id)
        try:
            # Always send current DB snapshot immediately on connect/reconnect
            if latest is not None:
                snap = _job_to_response(latest).model_dump(mode="json")
                ev_name = latest.status if latest.status in ("ready", "failed", "cancelled") else "progress"
                yield f"event: {ev_name}\ndata: {json.dumps(snap)}\n\n"
                if latest.status in ("ready", "failed", "cancelled"):
                    return

            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=15.0)
                    ev = msg.get("event", "progress")
                    yield f"event: {ev}\ndata: {json.dumps(msg)}\n\n"
                    if msg.get("status") in ("ready", "failed", "cancelled"):
                        break
                except asyncio.TimeoutError:
                    # Heartbeat + DB check in case external worker finished job
                    async with _db(request).session_factory() as session:
                        cur = await _get_latest_job(session, song_id)
                        if cur is not None:
                            snap = _job_to_response(cur).model_dump(mode="json")
                            ev_name = (
                                cur.status
                                if cur.status in ("ready", "failed", "cancelled")
                                else "progress"
                            )
                            yield f"event: {ev_name}\ndata: {json.dumps(snap)}\n\n"
                            if cur.status in ("ready", "failed", "cancelled"):
                                break
                        else:
                            yield ": keepalive\n\n"
        finally:
            hub.unsubscribe(song_id, q)

    return StreamingResponse(
        _gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


async def _load_timeline_or_404(
    session, song_id: str, version: int | None = None
) -> LyricsDocument:
    song = await _get_song_or_404(session, song_id)
    target_ver = version if version is not None else song.latest_version
    if target_ver <= 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TIMELINE_NOT_READY", "message": "No lyric timeline available yet."},
        )
    stmt = (
        select(LyricVersionRecord)
        .where(
            LyricVersionRecord.song_id == song_id,
            LyricVersionRecord.version == target_ver,
        )
        .limit(1)
    )
    lv = (await session.execute(stmt)).scalar_one_or_none()
    if lv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "VERSION_NOT_FOUND", "message": f"Lyric version {target_ver} not found."},
        )
    return LyricsDocument.model_validate_json(lv.timeline_json)


@router.get("/songs/{song_id}/timeline", response_model=LyricsDocument)
async def get_song_timeline(
    song_id: str,
    request: Request,
    version: int | None = Query(default=None, ge=1),
) -> LyricsDocument:
    async with _db(request).session_factory() as session:
        return await _load_timeline_or_404(session, song_id, version)


@router.get("/songs/{song_id}/transcript", response_model=TranscriptTextResponse)
async def get_song_transcript(
    song_id: str,
    request: Request,
    version: int | None = Query(default=None, ge=1),
) -> TranscriptTextResponse:
    async with _db(request).session_factory() as session:
        doc = await _load_timeline_or_404(session, song_id, version)
        return TranscriptTextResponse(
            song_id=song_id,
            version=doc.version,
            language=doc.language,
            text="\n".join(line.text for line in doc.lines),
        )


@router.put("/songs/{song_id}/lyrics", response_model=LyricsDocument)
async def update_song_lyrics(
    song_id: str,
    payload: EditLyricsRequest,
    request: Request,
) -> LyricsDocument:
    """Create a new edited LyricVersion without discarding previous history."""
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        next_ver = song.latest_version + 1
        updated = payload.timeline.model_copy(
            update={
                "schema_version": 2,
                "song_id": song.id,
                "version": next_ver,
                "source": "edited",
            }
        )
        session.add(
            LyricVersionRecord(
                id=f"lv_{uuid.uuid4().hex[:12]}",
                song_id=song.id,
                version=next_ver,
                source="edited",
                timeline_json=updated.model_dump_json(),
                parent_version=song.latest_version if song.latest_version > 0 else None,
                note=payload.note,
            )
        )
        song.latest_version = next_ver
        song.granularity = updated.granularity
        song.status = "ready"
        await session.commit()
        return updated


@router.post(
    "/songs/{song_id}/realign",
    response_model=ProcessingJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def realign_song_lyrics(
    song_id: str,
    payload: RealignRequest,
    request: Request,
) -> ProcessingJobResponse:
    """Schedule window-scoped re-alignment for edited lines against stored vocals."""
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        if song.latest_version <= 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "NO_LYRICS", "message": "No lyrics exist to re-align yet."},
            )
        opts_dict = ProcessOptions().model_dump()
        opts_dict["_realign_line_ids"] = (
            payload.line_ids if payload.scope == "lines" else []
        )
        now = _utcnow()
        job = ProcessingJobRecord(
            id=f"job_{uuid.uuid4().hex[:14]}",
            song_id=song.id,
            type=JobType.REALIGN.value,
            status="queued",
            stage="aligning",
            options_json=json.dumps(opts_dict),
            created_at=now,
            updated_at=now,
        )
        session.add(job)
        await session.commit()
        return _job_to_response(job)


@router.post(
    "/songs/{song_id}/align-lyrics",
    response_model=ProcessingJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def align_user_supplied_lyrics(
    song_id: str,
    payload: AlignUserLyricsRequest,
    request: Request,
) -> ProcessingJobResponse:
    """Align pasted official lyrics against existing ASR anchors & vocal audio."""
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        opts_dict = ProcessOptions(language=payload.language).model_dump()
        opts_dict["_user_lyrics_text"] = payload.text
        now = _utcnow()
        job = ProcessingJobRecord(
            id=f"job_{uuid.uuid4().hex[:14]}",
            song_id=song.id,
            type=JobType.ALIGN_USER_LYRICS.value,
            status="queued",
            stage="aligning",
            options_json=json.dumps(opts_dict),
            created_at=now,
            updated_at=now,
        )
        session.add(job)
        await session.commit()
        return _job_to_response(job)


@router.get("/songs/{song_id}/export")
async def export_song_lyrics(
    song_id: str,
    request: Request,
    format: str = Query(default="lrc", pattern=r"^(json|lrc|elrc|srt|vtt|ass)$"),
    version: int | None = Query(default=None, ge=1),
) -> Response:
    async with _db(request).session_factory() as session:
        song = await _get_song_or_404(session, song_id)
        doc = await _load_timeline_or_404(session, song_id, version)

    content, media_type, ext = export_timeline(doc, format)
    safe_name = "".join(ch if ch.isalnum() or ch in ("-", "_", " ") else "_" for ch in song.title).strip() or song.id
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}.{ext}"',
        },
    )
