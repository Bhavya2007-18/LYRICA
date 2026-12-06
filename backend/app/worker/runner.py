"""Background processing worker for LYRICA songs & alignment jobs.

Runs either as an isolated standalone process (`python -m app.worker.runner`)
or as a managed background task in single-command local development
(`LYRICA_RUN_INLINE_WORKER=true`).
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import socket
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app.alignment.forced_aligner import CacheAwareForcedAligner
from app.audio_processing.media import AudioValidationError
from app.config import Settings, get_settings
from app.db.models import (
    ArtifactRecord,
    LyricVersionRecord,
    ProcessingJobRecord,
    SongRecord,
)
from app.db.session import Database
from app.pipeline.orchestrator import (
    JobCancelledError,
    PipelineContext,
    PipelineRunner,
)
from app.schemas.lyrics import LyricsDocument
from app.schemas.songs import ProcessOptions, StageEventRecord
from app.services.object_storage import LocalStorageBackend, StorageBackend
from app.transcription.engine import Transcriber, TranscriptionError

logger = logging.getLogger("lyrica.worker")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class JobEventHub:
    """Lightweight pub/sub hub for SSE streaming to connected browsers."""

    def __init__(self) -> None:
        self._subs: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}

    def subscribe(self, song_id: str) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=64)
        self._subs.setdefault(song_id, set()).add(q)
        return q

    def unsubscribe(self, song_id: str, q: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subs.get(song_id)
        if subs:
            subs.discard(q)
            if not subs:
                self._subs.pop(song_id, None)

    def publish(self, song_id: str, payload: dict[str, Any]) -> None:
        for q in list(self._subs.get(song_id, ())):
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                try:
                    q.get_nowait()
                    q.put_nowait(payload)
                except Exception:
                    pass


class SongWorker:
    def __init__(
        self,
        settings: Settings,
        db: Database,
        storage: StorageBackend,
        event_hub: JobEventHub,
        *,
        transcriber: Transcriber | None = None,
        aligner: CacheAwareForcedAligner | None = None,
    ) -> None:
        self._settings = settings
        self._db = db
        self._storage = storage
        self._hub = event_hub
        self._runner = PipelineRunner(
            settings,
            storage,
            transcriber=transcriber,
            aligner=aligner,
        )
        self._worker_id = f"{socket.gethostname()}:{os.getpid()}"
        self._semaphore = asyncio.Semaphore(settings.max_concurrent_jobs)
        self._active_tasks: set[asyncio.Task[None]] = set()
        self._cancelled_jobs: set[str] = set()
        self._poll_task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()

    def request_cancel(self, job_id: str) -> None:
        self._cancelled_jobs.add(job_id)

    def start(self) -> None:
        if self._poll_task is None or self._poll_task.done():
            self._stop_event.clear()
            self._poll_task = asyncio.create_task(self._poll_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._poll_task and not self._poll_task.done():
            self._poll_task.cancel()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass
        for task in list(self._active_tasks):
            task.cancel()
        if self._active_tasks:
            await asyncio.gather(*self._active_tasks, return_exceptions=True)

    async def _poll_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                claimed = await self._claim_next_job()
                if claimed is not None:
                    task = asyncio.create_task(self._execute_job(claimed))
                    self._active_tasks.add(task)
                    task.add_done_callback(self._active_tasks.discard)
                    continue
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Worker poll error")

            try:
                await asyncio.wait_for(
                    self._stop_event.wait(),
                    timeout=self._settings.worker_poll_interval_seconds,
                )
            except asyncio.TimeoutError:
                pass

    async def _claim_next_job(self) -> str | None:
        if len(self._active_tasks) >= self._settings.max_concurrent_jobs:
            return None
        async with self._db.session_factory() as session:
            stmt = (
                select(ProcessingJobRecord)
                .where(ProcessingJobRecord.status == "queued")
                .order_by(ProcessingJobRecord.created_at.asc())
                .limit(1)
            )
            job = (await session.execute(stmt)).scalar_one_or_none()
            if job is None:
                return None
            if job.cancel_requested:
                job.status = "cancelled"
                job.stage = "cancelled"
                job.finished_at = _utcnow()
                await session.commit()
                return None

            job.status = "processing"
            job.stage = "preparing_audio"
            job.worker_id = self._worker_id
            job.started_at = _utcnow()
            job.updated_at = _utcnow()
            await session.commit()
            return job.id

    async def _execute_job(self, job_id: str) -> None:
        async with self._semaphore:
            loop = asyncio.get_running_loop()
            song_id = ""
            try:
                async with self._db.session_factory() as session:
                    job = await session.get(ProcessingJobRecord, job_id)
                    if job is None:
                        return
                    song = await session.get(SongRecord, job.song_id)
                    if song is None or song.deleted_at is not None:
                        job.status = "cancelled"
                        job.finished_at = _utcnow()
                        await session.commit()
                        return
                    song_id = song.id

                    raw_opts = json.loads(job.options_json or "{}")
                    realign_ids = set(raw_opts.pop("_realign_line_ids", []))
                    user_text = raw_opts.pop("_user_lyrics_text", None)
                    options = ProcessOptions.model_validate(raw_opts)

                    # Fetch latest lyric version & stored artifacts if present
                    existing_doc: LyricsDocument | None = None
                    if song.latest_version > 0:
                        lv_stmt = (
                            select(LyricVersionRecord)
                            .where(
                                LyricVersionRecord.song_id == song.id,
                                LyricVersionRecord.version == song.latest_version,
                            )
                            .limit(1)
                        )
                        lv = (await session.execute(lv_stmt)).scalar_one_or_none()
                        if lv is not None:
                            existing_doc = LyricsDocument.model_validate_json(lv.timeline_json)

                    art_stmt = select(ArtifactRecord).where(ArtifactRecord.song_id == song.id)
                    artifacts = list((await session.execute(art_stmt)).scalars().all())
                    existing_16k: Path | None = None
                    existing_vocals: Path | None = None
                    for art in artifacts:
                        if art.kind == "normalized_16k" and self._storage.exists(art.storage_key):
                            existing_16k = self._storage.resolve_path(art.storage_key)
                        elif art.kind == "vocals_stem" and self._storage.exists(art.storage_key):
                            existing_vocals = self._storage.resolve_path(art.storage_key)

                    ctx = PipelineContext(
                        song_id=song.id,
                        job_id=job.id,
                        job_type=job.type,
                        original_audio_path=self._storage.resolve_path(song.storage_key_original),
                        duration_s=song.duration_s,
                        codec=song.codec,
                        sample_rate=song.sample_rate,
                        channels=song.channels,
                        options=options,
                        existing_doc=existing_doc,
                        realign_line_ids=realign_ids,
                        user_lyrics_text=user_text,
                        existing_vocals_path=existing_vocals,
                        existing_16k_path=existing_16k,
                    )

                def _on_update(
                    stage: str,
                    stage_prog: float,
                    overall_prog: float,
                    stages: list[StageEventRecord],
                    warnings: list[str],
                ) -> None:
                    payload = {
                        "event": "progress",
                        "job_id": job_id,
                        "song_id": song_id,
                        "status": "processing",
                        "stage": stage,
                        "stage_progress": stage_prog,
                        "overall_progress": overall_prog,
                        "stages": [s.model_dump() for s in stages],
                        "warnings": warnings,
                    }
                    self._hub.publish(song_id, payload)
                    asyncio.run_coroutine_threadsafe(
                        self._persist_progress(
                            job_id, stage, stage_prog, overall_prog, stages, warnings
                        ),
                        loop,
                    )

                def _is_cancelled() -> bool:
                    return job_id in self._cancelled_jobs

                result = await asyncio.wait_for(
                    self._runner.run(ctx, on_update=_on_update, is_cancelled=_is_cancelled),
                    timeout=self._settings.job_timeout_seconds,
                )

                # Persist resulting LyricVersionRecord, Artifacts, and mark Ready
                async with self._db.session_factory() as session:
                    job = await session.get(ProcessingJobRecord, job_id)
                    song = await session.get(SongRecord, song_id)
                    if job is None or song is None:
                        return

                    if result.normalized_wav_key:
                        session.add(
                            ArtifactRecord(
                                id=f"art_{uuid.uuid4().hex[:12]}",
                                song_id=song.id,
                                kind="normalized_16k",
                                storage_key=result.normalized_wav_key,
                            )
                        )
                    if result.vocals_wav_key:
                        session.add(
                            ArtifactRecord(
                                id=f"art_{uuid.uuid4().hex[:12]}",
                                song_id=song.id,
                                kind="vocals_stem",
                                storage_key=result.vocals_wav_key,
                                model_name="htdemucs",
                            )
                        )

                    session.add(
                        LyricVersionRecord(
                            id=f"lv_{uuid.uuid4().hex[:12]}",
                            song_id=song.id,
                            version=result.timeline.version,
                            source=result.timeline.source,
                            timeline_json=result.timeline.model_dump_json(),
                            parent_version=(
                                result.timeline.version - 1
                                if result.timeline.version > 1
                                else None
                            ),
                        )
                    )

                    song.status = "ready"
                    song.latest_version = result.timeline.version
                    song.granularity = result.timeline.granularity
                    song.language = result.timeline.language

                    job.status = "ready"
                    job.stage = "ready"
                    job.stage_progress = 1.0
                    job.overall_progress = 1.0
                    job.stages_json = json.dumps([s.model_dump() for s in result.stages])
                    job.warnings_json = json.dumps(result.warnings)
                    job.finished_at = _utcnow()
                    job.updated_at = _utcnow()
                    await session.commit()

                self._hub.publish(
                    song_id,
                    {
                        "event": "ready",
                        "job_id": job_id,
                        "song_id": song_id,
                        "status": "ready",
                        "stage": "ready",
                        "stage_progress": 1.0,
                        "overall_progress": 1.0,
                        "version": result.timeline.version,
                        "granularity": result.timeline.granularity,
                        "stages": [s.model_dump() for s in result.stages],
                        "warnings": result.warnings,
                    },
                )
            except (JobCancelledError, asyncio.CancelledError):
                await self._mark_terminal(job_id, song_id, "cancelled", None, None)
            except asyncio.TimeoutError:
                await self._mark_terminal(
                    job_id,
                    song_id,
                    "failed",
                    "PROCESSING_TIMEOUT",
                    "Audio processing timed out before completion.",
                )
            except (AudioValidationError, TranscriptionError) as exc:
                await self._mark_terminal(job_id, song_id, "failed", exc.code, exc.message)
            except Exception:
                logger.exception("Unhandled error in song job %s", job_id)
                await self._mark_terminal(
                    job_id,
                    song_id,
                    "failed",
                    "INTERNAL_PROCESSING_ERROR",
                    "An unexpected error occurred while processing this song.",
                )
            finally:
                self._cancelled_jobs.discard(job_id)

    async def _persist_progress(
        self,
        job_id: str,
        stage: str,
        stage_prog: float,
        overall_prog: float,
        stages: list[StageEventRecord],
        warnings: list[str],
    ) -> None:
        try:
            async with self._db.session_factory() as session:
                job = await session.get(ProcessingJobRecord, job_id)
                if job is None or job.status in ("ready", "failed", "cancelled"):
                    return
                if job.cancel_requested:
                    self._cancelled_jobs.add(job_id)
                job.stage = stage
                job.stage_progress = stage_prog
                job.overall_progress = overall_prog
                job.stages_json = json.dumps([s.model_dump() for s in stages])
                job.warnings_json = json.dumps(warnings)
                job.updated_at = _utcnow()
                await session.commit()
        except Exception:
            pass

    async def _mark_terminal(
        self,
        job_id: str,
        song_id: str,
        status: str,
        error_code: str | None,
        error_message: str | None,
    ) -> None:
        async with self._db.session_factory() as session:
            job = await session.get(ProcessingJobRecord, job_id)
            if job is not None:
                job.status = status
                job.stage = status
                job.error_code = error_code
                job.error_message = error_message
                job.finished_at = _utcnow()
                job.updated_at = _utcnow()
                song_id = song_id or job.song_id
            if song_id:
                song = await session.get(SongRecord, song_id)
                if song is not None and song.latest_version == 0:
                    song.status = status
            await session.commit()

        if song_id:
            self._hub.publish(
                song_id,
                {
                    "event": status,
                    "job_id": job_id,
                    "song_id": song_id,
                    "status": status,
                    "stage": status,
                    "error": (
                        {"code": error_code, "message": error_message}
                        if error_code and error_message
                        else None
                    ),
                },
            )


async def run_standalone_worker() -> None:
    """Entrypoint for running a dedicated worker container: `python -m app.worker.runner`."""
    settings = get_settings()
    db = Database(settings.effective_database_url)
    await db.init_schema()
    storage = LocalStorageBackend(settings.storage_dir)
    hub = JobEventHub()
    worker = SongWorker(settings, db, storage, hub)
    logger.info("Starting standalone LYRICA worker on %s", settings.effective_database_url)
    worker.start()
    try:
        while True:
            await asyncio.sleep(3600)
    except (KeyboardInterrupt, asyncio.CancelledError):
        await worker.stop()
        await db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(run_standalone_worker())
