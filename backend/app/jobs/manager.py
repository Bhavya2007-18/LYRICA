"""Background transcription job orchestrator and lifecycle state machine.

Enforces concurrency limits, timeouts, isolated temp-file cleanup, and
user-safe error responses (never leaking stack traces or server paths).
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.alignment.aligner import WhisperXAligner, WordAligner, build_lyrics_document
from app.audio_processing.media import (
    AudioValidationError,
    decode_to_mono_wav,
    probe_audio_file,
)
from app.audio_processing.vocal_isolation import demucs_available, isolate_vocals
from app.config import Settings
from app.schemas.jobs import JobCreateOptions, JobResponse, JobStage, JobStatus, SafeError
from app.schemas.lyrics import LyricsDocument
from app.services.storage import JobStorage
from app.transcription.engine import (
    Transcriber,
    TranscriptionError,
    create_transcriber,
    evaluate_transcript_quality,
)


logger = logging.getLogger("lyrica.jobs")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class JobRecord:
    job_id: str
    status: JobStatus
    stage: JobStage
    progress: float
    created_at: datetime
    updated_at: datetime
    expires_at: datetime
    options: JobCreateOptions
    source_path: Path
    result: LyricsDocument | None = None
    error: SafeError | None = None
    warnings: list[str] = field(default_factory=list)
    task: asyncio.Task[None] | None = None

    def to_response(self) -> JobResponse:
        return JobResponse(
            job_id=self.job_id,
            status=self.status,
            stage=self.stage,
            progress=round(self.progress, 3),
            created_at=self.created_at,
            updated_at=self.updated_at,
            expires_at=self.expires_at,
            result_url=(
                f"/api/v1/transcription-jobs/{self.job_id}/result"
                if self.status == JobStatus.COMPLETED
                else None
            ),
            error=self.error,
            warnings=list(self.warnings),
        )


class JobManager:
    def __init__(
        self,
        settings: Settings,
        storage: JobStorage,
        *,
        transcriber: Transcriber | None = None,
        aligner: WordAligner | None = None,
    ) -> None:
        self._settings = settings
        self._storage = storage
        self._transcriber = transcriber
        self._aligner: WordAligner = aligner or WhisperXAligner()
        self._jobs: dict[str, JobRecord] = {}
        self._semaphore = asyncio.Semaphore(settings.max_concurrent_jobs)
        self._cleanup_task: asyncio.Task[None] | None = None

    @property
    def active_job_count(self) -> int:
        return sum(
            1
            for j in self._jobs.values()
            if j.status in (JobStatus.QUEUED, JobStatus.PROCESSING)
        )

    def start_cleanup_loop(self) -> None:
        if self._cleanup_task is None or self._cleanup_task.done():
            self._cleanup_task = asyncio.create_task(self._cleanup_loop())

    async def shutdown(self) -> None:
        if self._cleanup_task and not self._cleanup_task.done():
            self._cleanup_task.cancel()
            try:
                await self._cleanup_task
            except asyncio.CancelledError:
                pass
        for record in list(self._jobs.values()):
            if record.task and not record.task.done():
                record.task.cancel()
        for record in list(self._jobs.values()):
            if record.task:
                try:
                    await record.task
                except asyncio.CancelledError:
                    pass

    async def _cleanup_loop(self) -> None:
        while True:
            await asyncio.sleep(self._settings.cleanup_interval_seconds)
            self.purge_expired()

    def purge_expired(self, *, now: datetime | None = None) -> int:
        current = now or _utcnow()
        removed = 0
        for job_id, record in list(self._jobs.items()):
            if record.expires_at <= current and record.status not in (
                JobStatus.QUEUED,
                JobStatus.PROCESSING,
            ):
                self._storage.delete_job_dir(job_id)
                self._jobs.pop(job_id, None)
                removed += 1
        self._storage.cleanup_expired(self._settings.retention_ttl_seconds)
        return removed

    def create_job_id(self) -> str:
        return f"job_{uuid.uuid4().hex[:16]}"

    def submit_job(
        self,
        *,
        job_id: str,
        source_path: Path,
        options: JobCreateOptions,
    ) -> JobRecord:
        now = _utcnow()
        record = JobRecord(
            job_id=job_id,
            status=JobStatus.QUEUED,
            stage=JobStage.QUEUED,
            progress=0.0,
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(seconds=self._settings.retention_ttl_seconds),
            options=options,
            source_path=source_path,
        )
        self._jobs[job_id] = record
        record.task = asyncio.create_task(self._run_job(record))
        return record

    def get_job(self, job_id: str) -> JobRecord | None:
        return self._jobs.get(job_id)

    async def delete_job(self, job_id: str) -> bool:
        record = self._jobs.get(job_id)
        if record is None:
            return self._storage.delete_job_dir(job_id)

        if record.task and not record.task.done():
            record.status = JobStatus.CANCELLED
            record.updated_at = _utcnow()
            record.task.cancel()
            try:
                await record.task
            except asyncio.CancelledError:
                pass

        self._storage.delete_job_dir(job_id)
        self._jobs.pop(job_id, None)
        return True

    def _update_stage(self, record: JobRecord, stage: JobStage, progress: float) -> None:
        record.stage = stage
        record.progress = max(0.0, min(1.0, progress))
        record.updated_at = _utcnow()

    def _fail(self, record: JobRecord, code: str, message: str) -> None:
        record.status = JobStatus.FAILED
        record.error = SafeError(code=code, message=message)
        record.updated_at = _utcnow()

    async def _run_job(self, record: JobRecord) -> None:
        try:
            async with self._semaphore:
                if record.status == JobStatus.CANCELLED:
                    return
                record.status = JobStatus.PROCESSING
                record.updated_at = _utcnow()
                await asyncio.wait_for(
                    self._execute_pipeline(record),
                    timeout=self._settings.job_timeout_seconds,
                )
        except asyncio.CancelledError:
            record.status = JobStatus.CANCELLED
            record.updated_at = _utcnow()
            raise
        except asyncio.TimeoutError:
            self._fail(
                record,
                "PROCESSING_TIMEOUT",
                "Audio processing timed out before completion.",
            )
        except AudioValidationError as exc:
            self._fail(record, exc.code, exc.message)
        except TranscriptionError as exc:
            self._fail(record, exc.code, exc.message)
        except Exception:
            logger.exception("Unhandled error in transcription job %s", record.job_id)
            # Never leak internal stack traces or filesystem paths
            self._fail(
                record,
                "INTERNAL_PROCESSING_ERROR",
                "An unexpected error occurred while processing the audio file.",
            )
        finally:
            # Delete raw uploaded audio once processing ends (result remains in memory until TTL/DELETE)
            self._storage.delete_job_dir(record.job_id)

    async def _execute_pipeline(self, record: JobRecord) -> None:
        # Stage 1: Validate & inspect uploaded audio via ffprobe
        self._update_stage(record, JobStage.VALIDATING, 0.1)
        metadata = await asyncio.to_thread(
            probe_audio_file,
            record.source_path,
            max_duration_seconds=self._settings.max_duration_seconds,
        )

        # Stage 2: Decode to 16kHz mono WAV
        self._update_stage(record, JobStage.DECODING, 0.25)
        wav_path = record.source_path.parent / "normalized_16k.wav"
        await asyncio.to_thread(decode_to_mono_wav, record.source_path, wav_path)

        # Stage 3: Transcribe original audio first (least expensive pipeline)
        self._update_stage(record, JobStage.TRANSCRIBING, 0.30)
        transcriber = self._transcriber or create_transcriber(
            self._settings.transcription_backend,
            device=self._settings.whisper_device,
            compute_type=self._settings.whisper_compute_type,
        )
        model_size = record.options.model_size or self._settings.whisper_model_size

        def _on_transcribe_progress(frac: float) -> None:
            self._update_stage(record, JobStage.TRANSCRIBING, 0.30 + frac * 0.48)

        def _call_transcribe(target: Path, with_progress: bool = True):
            kwargs: dict[str, object] = {
                "language": record.options.language,
                "model_size": model_size,
            }
            if with_progress:
                try:
                    return transcriber.transcribe(
                        target,
                        language=record.options.language,
                        model_size=model_size,
                        on_progress=_on_transcribe_progress,
                    )
                except TypeError:
                    pass
            return transcriber.transcribe(
                target,
                language=record.options.language,
                model_size=model_size,
            )

        transcript = await asyncio.to_thread(_call_transcribe, wav_path, True)

        quality = evaluate_transcript_quality(
            transcript,
            confidence_threshold=self._settings.vocal_isolation_confidence_threshold,
            repeat_ratio_threshold=self._settings.hallucination_repeat_ratio_threshold,
        )
        used_vocal_isolation = False

        # Stage 4: Optional Demucs vocal isolation when justified
        # Only auto-run Demucs on CPU if transcript is completely empty (Demucs on CPU is very slow)
        should_isolate = (
            record.options.vocal_isolation == "always"
            or (
                record.options.vocal_isolation == "auto"
                and self._settings.enable_vocal_isolation
                and quality.word_count == 0
            )
        )
        if should_isolate:
            if demucs_available():
                self._update_stage(record, JobStage.ISOLATING_VOCALS, 0.78)
                stems_dir = record.source_path.parent / "stems"
                vocals_wav = await asyncio.to_thread(
                    isolate_vocals, wav_path, stems_dir
                )
                if vocals_wav is not None:
                    retry_transcript = await asyncio.to_thread(
                        _call_transcribe, vocals_wav, False
                    )
                    retry_quality = evaluate_transcript_quality(
                        retry_transcript,
                        confidence_threshold=self._settings.vocal_isolation_confidence_threshold,
                        repeat_ratio_threshold=self._settings.hallucination_repeat_ratio_threshold,
                    )
                    if retry_quality.word_count >= quality.word_count and (
                        retry_quality.avg_confidence or 0.0
                    ) >= (quality.avg_confidence or 0.0):
                        transcript = retry_transcript
                        quality = retry_quality
                        used_vocal_isolation = True
            else:
                record.warnings.append(
                    "Vocal isolation was skipped because Demucs is not installed."
                )

        if quality.is_low_quality:
            record.warnings.append(
                "Transcript quality appears low ("
                + ", ".join(quality.reasons)
                + "); review and edit lyrics before playback."
            )

        # Stage 5: Align recognized words against the ORIGINAL audio timeline
        # faster-whisper already returns native word_timestamps=True; only run heavy
        # WhisperX forced alignment when explicitly enabled (avoids multi-hundred-MB downloads).
        self._update_stage(record, JobStage.ALIGNING, 0.85)
        if self._settings.enable_whisperx_alignment:
            aligned = await asyncio.to_thread(self._aligner.align, wav_path, transcript)
        else:
            aligned = transcript

        # Stage 6: Build and validate canonical LyricsDocument
        self._update_stage(record, JobStage.FINALIZING, 0.92)
        document = build_lyrics_document(
            doc_id=f"lyrics_{record.job_id}",
            result=aligned,
            duration=metadata.duration,
            low_confidence_threshold=self._settings.vocal_isolation_confidence_threshold,
            extra_metadata={
                "codec": metadata.codec_name,
                "sample_rate": metadata.sample_rate,
                "channels": metadata.channels,
                "vocal_isolation_used": used_vocal_isolation,
            },
        )
        record.result = document
        record.status = JobStatus.COMPLETED
        self._update_stage(record, JobStage.DONE, 1.0)
