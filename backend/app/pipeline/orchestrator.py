"""Two-stage singing-aware recognition + forced alignment pipeline (Stages A-G).

Emits real weighted progress from underlying model callbacks (no fake timers),
checks cooperative cancellation, and persists versioned LyricsDocument v2 timelines.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Callable

from app.alignment.forced_aligner import (
    CacheAwareForcedAligner,
    build_aligned_lines,
)
from app.alignment.syllabifier import DefaultSyllabifier, detect_script
from app.alignment.user_align import (
    align_user_text_to_asr_anchors,
    realign_selected_lines,
)
from app.audio_processing.energy import (
    compute_energy_envelope,
    detect_sections,
)
from app.audio_processing.media import decode_to_mono_wav
from app.audio_processing.vocal_isolation import demucs_available, isolate_vocals
from app.config import Settings
from app.schemas.lyrics import (
    AlignmentMetadata,
    LanguageInfo,
    LyricsDocument,
)
from app.schemas.songs import ProcessOptions, StageEventRecord
from app.services.object_storage import StorageBackend
from app.transcription.engine import (
    Transcriber,
    TranscriptionResult,
    create_transcriber,
    evaluate_transcript_quality,
)
from app.transcription.refinement import refine_transcript

STAGE_ORDER: tuple[tuple[str, float], ...] = (
    ("preparing_audio", 0.05),
    ("separating_vocals", 0.20),
    ("transcribing", 0.30),
    ("refining_transcript", 0.10),
    ("aligning", 0.25),
    ("refining_syllables", 0.08),
    ("ready", 0.02),
)


class JobCancelledError(Exception):
    pass


@dataclass
class PipelineContext:
    song_id: str
    job_id: str
    job_type: str
    original_audio_path: Path
    duration_s: float
    codec: str
    sample_rate: int
    channels: int
    options: ProcessOptions
    existing_doc: LyricsDocument | None = None
    realign_line_ids: set[str] = field(default_factory=set)
    user_lyrics_text: str | None = None
    existing_vocals_path: Path | None = None
    existing_16k_path: Path | None = None


@dataclass
class PipelineResult:
    timeline: LyricsDocument
    warnings: list[str]
    stages: list[StageEventRecord]
    normalized_wav_key: str | None = None
    vocals_wav_key: str | None = None


class PipelineRunner:
    def __init__(
        self,
        settings: Settings,
        storage: StorageBackend,
        *,
        transcriber: Transcriber | None = None,
        aligner: CacheAwareForcedAligner | None = None,
    ) -> None:
        self._settings = settings
        self._storage = storage
        self._transcriber = transcriber
        self._aligner = aligner

    def _get_aligner(self) -> CacheAwareForcedAligner:
        if self._aligner is not None:
            return self._aligner
        device = "cpu" if self._settings.whisper_device in ("auto", "cpu") else self._settings.whisper_device
        return CacheAwareForcedAligner(
            device=device,
            cache_only=self._settings.whisperx_cache_only,
            enabled=self._settings.enable_whisperx_alignment,
        )

    async def run(
        self,
        ctx: PipelineContext,
        *,
        on_update: Callable[[str, float, float, list[StageEventRecord], list[str]], None],
        is_cancelled: Callable[[], bool],
    ) -> PipelineResult:
        stages = [
            StageEventRecord(stage=name, status="pending", progress=0.0)
            for name, _ in STAGE_ORDER
        ]
        weights = {name: w for name, w in STAGE_ORDER}
        stage_idx = {name: i for i, (name, _) in enumerate(STAGE_ORDER)}
        warnings: list[str] = []

        def _overall() -> float:
            total = 0.0
            for st in stages:
                w = weights[st.stage]
                if st.status in ("completed", "skipped"):
                    total += w
                elif st.status == "running":
                    total += w * st.progress
            return round(min(1.0, max(0.0, total)), 4)

        def _check_cancel() -> None:
            if is_cancelled():
                raise JobCancelledError("Job cancelled by user")

        def _set_stage(
            name: str,
            status: str,
            progress: float = 0.0,
            reason: str | None = None,
        ) -> None:
            idx = stage_idx[name]
            stages[idx] = StageEventRecord(
                stage=name,
                status=status,  # type: ignore[arg-type]
                progress=round(min(1.0, max(0.0, progress)), 4),
                reason=reason,
            )
            on_update(name, progress, _overall(), list(stages), list(warnings))

        with TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)

            # ── Stage A: Prepare audio ────────────────────────────────────────
            _check_cancel()
            _set_stage("preparing_audio", "running", 0.1)
            normalized_key: str | None = None
            if ctx.existing_16k_path and ctx.existing_16k_path.is_file():
                wav_16k = ctx.existing_16k_path
            else:
                local_16k = tmp_dir / "asr_16k_mono.wav"
                await asyncio.to_thread(decode_to_mono_wav, ctx.original_audio_path, local_16k)
                normalized_key = f"songs/{ctx.song_id}/artifacts/asr_16k_mono.wav"
                self._storage.put_file(normalized_key, local_16k)
                wav_16k = self._storage.resolve_path(normalized_key)

            envelope = await asyncio.to_thread(compute_energy_envelope, wav_16k)
            _set_stage("preparing_audio", "completed", 1.0)

            # Fast-path for partial per-line re-alignment
            if ctx.job_type == "realign" and ctx.existing_doc is not None:
                _set_stage("separating_vocals", "skipped", 1.0, "Using stored audio for re-alignment")
                _set_stage("transcribing", "skipped", 1.0, "Re-aligning edited lyrics only")
                _set_stage("refining_transcript", "skipped", 1.0, "User-edited lines preserved")
                _check_cancel()
                _set_stage("aligning", "running", 0.2)
                target_wav = (
                    ctx.existing_vocals_path
                    if ctx.existing_vocals_path and ctx.existing_vocals_path.is_file()
                    else wav_16k
                )
                aligner = self._get_aligner()
                realigned_doc, rw = await asyncio.to_thread(
                    realign_selected_lines,
                    target_wav,
                    ctx.existing_doc,
                    ctx.realign_line_ids,
                    aligner=aligner,
                    envelope=envelope,
                    duration=ctx.duration_s,
                )
                warnings.extend(rw)
                _set_stage("aligning", "completed", 1.0)
                _set_stage("refining_syllables", "completed", 1.0)
                _set_stage("ready", "completed", 1.0)
                return PipelineResult(
                    timeline=realigned_doc,
                    warnings=warnings,
                    stages=stages,
                    normalized_wav_key=normalized_key,
                )

            # Fast-path for aligning user-supplied official lyrics
            if ctx.job_type == "align_user_lyrics" and ctx.user_lyrics_text:
                _set_stage("separating_vocals", "skipped", 1.0, "Using stored audio")
                _set_stage("transcribing", "skipped", 1.0, "Aligning user-supplied lyrics")
                _set_stage("refining_transcript", "skipped", 1.0, "Official user text preserved")
                _check_cancel()
                _set_stage("aligning", "running", 0.15)
                target_wav = (
                    ctx.existing_vocals_path
                    if ctx.existing_vocals_path and ctx.existing_vocals_path.is_file()
                    else wav_16k
                )
                anchor_segments = align_user_text_to_asr_anchors(
                    ctx.user_lyrics_text,
                    ctx.existing_doc,
                    duration=ctx.duration_s,
                )
                user_res = TranscriptionResult(
                    language=ctx.options.language or (ctx.existing_doc.language if ctx.existing_doc else None),
                    segments=anchor_segments,
                    backend_name="user_lyrics",
                    model_size="manual",
                )
                aligner = self._get_aligner()
                aligned = await asyncio.to_thread(
                    aligner.align_segments,
                    target_wav,
                    user_res,
                    on_progress=lambda p: _set_stage("aligning", "running", p),
                )
                warnings.extend(aligned.warnings)
                _set_stage("aligning", "completed", 1.0)

                _set_stage("refining_syllables", "running", 0.3)
                lines, gran = await asyncio.to_thread(
                    build_aligned_lines,
                    aligned,
                    duration=ctx.duration_s,
                    language=user_res.language,
                    envelope=envelope,
                    low_confidence_threshold=self._settings.vocal_isolation_confidence_threshold,
                    syllabifier=DefaultSyllabifier(),
                )
                sections = detect_sections(envelope, [(l.start, l.end) for l in lines])
                all_text = " ".join(l.text for l in lines)
                next_ver = (ctx.existing_doc.version + 1) if ctx.existing_doc else 1
                doc = LyricsDocument(
                    schema_version=2,
                    id=f"lyrics_{ctx.song_id}_v{next_ver}",
                    song_id=ctx.song_id,
                    language=user_res.language,
                    language_info=LanguageInfo(
                        primary=user_res.language,
                        detected=[user_res.language] if user_res.language else [],
                        script=detect_script(all_text),
                    ),
                    granularity=gran,
                    source="user_lyrics",
                    lines=lines,
                    sections=sections,
                    alignment=AlignmentMetadata(
                        asr_model="user_lyrics",
                        align_model=aligned.align_model_used,
                        separation="stored" if ctx.existing_vocals_path else "none",
                        device=self._settings.whisper_device,
                        notes=list(dict.fromkeys(warnings)),
                    ),
                    version=next_ver,
                    duration=ctx.duration_s,
                )
                _set_stage("refining_syllables", "completed", 1.0)
                _set_stage("ready", "completed", 1.0)
                return PipelineResult(
                    timeline=doc,
                    warnings=warnings,
                    stages=stages,
                    normalized_wav_key=normalized_key,
                )

            # ── Full Pipeline (Stages B → G) ──────────────────────────────────
            _check_cancel()
            vocals_wav: Path | None = (
                ctx.existing_vocals_path
                if ctx.existing_vocals_path and ctx.existing_vocals_path.is_file()
                else None
            )
            vocals_key: str | None = None
            separation_label = "none"

            # Stage B: Vocal isolation (only upfront when vocal_isolation == 'always')
            if ctx.options.vocal_isolation == "always":
                if demucs_available():
                    _set_stage("separating_vocals", "running", 0.1)
                    stems_dir = tmp_dir / "stems"
                    iso = await asyncio.to_thread(isolate_vocals, wav_16k, stems_dir)
                    if iso is not None and iso.is_file():
                        vocals_key = f"songs/{ctx.song_id}/artifacts/vocals.wav"
                        self._storage.put_file(vocals_key, iso)
                        vocals_wav = self._storage.resolve_path(vocals_key)
                        separation_label = "htdemucs"
                        _set_stage("separating_vocals", "completed", 1.0)
                    else:
                        warnings.append("Demucs vocal isolation failed; proceeding with original mix.")
                        _set_stage("separating_vocals", "skipped", 1.0, "Demucs failed; using original mix")
                else:
                    warnings.append("Demucs is not installed; skipping vocal isolation.")
                    _set_stage("separating_vocals", "skipped", 1.0, "Demucs not installed")
            elif ctx.options.vocal_isolation == "never":
                _set_stage("separating_vocals", "skipped", 1.0, "Disabled by request")
            else:
                _set_stage("separating_vocals", "skipped", 1.0, "Deferred unless mix quality is low")

            # Stage C: Recognition
            _check_cancel()
            _set_stage("transcribing", "running", 0.02)
            transcriber = self._transcriber or create_transcriber(
                self._settings.transcription_backend,
                device=self._settings.whisper_device,
                compute_type=self._settings.whisper_compute_type,
            )
            model_size = ctx.options.model_size or self._settings.whisper_model_size
            asr_audio = vocals_wav or wav_16k

            def _on_asr_prog(frac: float) -> None:
                _check_cancel()
                _set_stage("transcribing", "running", frac)

            def _run_asr(target: Path, with_cb: bool = True) -> TranscriptionResult:
                if with_cb:
                    try:
                        return transcriber.transcribe(
                            target,
                            language=ctx.options.language,
                            model_size=model_size,
                            on_progress=_on_asr_prog,
                        )
                    except TypeError:
                        pass
                return transcriber.transcribe(
                    target,
                    language=ctx.options.language,
                    model_size=model_size,
                )

            transcript = await asyncio.to_thread(_run_asr, asr_audio, True)
            quality = evaluate_transcript_quality(
                transcript,
                confidence_threshold=self._settings.vocal_isolation_confidence_threshold,
                repeat_ratio_threshold=self._settings.hallucination_repeat_ratio_threshold,
            )

            # Auto vocal-isolation retry if mix returned empty transcript and Demucs is available
            if (
                ctx.options.vocal_isolation == "auto"
                and self._settings.enable_vocal_isolation
                and vocals_wav is None
                and quality.word_count == 0
                and demucs_available()
            ):
                _check_cancel()
                _set_stage("separating_vocals", "running", 0.2, "Retrying with isolated vocals")
                iso = await asyncio.to_thread(isolate_vocals, wav_16k, tmp_dir / "stems")
                if iso is not None and iso.is_file():
                    vocals_key = f"songs/{ctx.song_id}/artifacts/vocals.wav"
                    self._storage.put_file(vocals_key, iso)
                    vocals_wav = self._storage.resolve_path(vocals_key)
                    separation_label = "htdemucs"
                    _set_stage("separating_vocals", "completed", 1.0)
                    retry_t = await asyncio.to_thread(_run_asr, vocals_wav, False)
                    if retry_t.segments:
                        transcript = retry_t
                        quality = evaluate_transcript_quality(transcript)
                else:
                    _set_stage("separating_vocals", "skipped", 1.0, "Demucs retry produced no stem")

            _set_stage("transcribing", "completed", 1.0)

            # Stage D: Transcript refinement
            _check_cancel()
            chorus_flags: dict[int, str] = {}
            if ctx.options.enable_refinement and self._settings.enable_refinement_pass:
                _set_stage("refining_transcript", "running", 0.2)
                ref = await asyncio.to_thread(
                    refine_transcript,
                    vocals_wav or wav_16k,
                    transcript,
                    envelope=envelope,
                    transcriber=transcriber if self._transcriber is None else None,
                    model_size=model_size,
                )
                transcript = ref.result
                chorus_flags = ref.chorus_flags
                warnings.extend(ref.warnings)
                _set_stage("refining_transcript", "completed", 1.0)
            else:
                _set_stage("refining_transcript", "skipped", 1.0, "Refinement disabled")

            # Stage E: Forced alignment
            _check_cancel()
            align_target = vocals_wav or wav_16k
            if ctx.options.enable_alignment and self._settings.enable_whisperx_alignment:
                _set_stage("aligning", "running", 0.05)
                aligner = self._get_aligner()
                aligned = await asyncio.to_thread(
                    aligner.align_segments,
                    align_target,
                    transcript,
                    on_progress=lambda p: _set_stage("aligning", "running", p),
                )
                warnings.extend(aligned.warnings)
                if aligned.align_model_used == "asr_native":
                    _set_stage(
                        "aligning",
                        "skipped",
                        1.0,
                        "Alignment model not cached; using ASR word timing",
                    )
                else:
                    _set_stage("aligning", "completed", 1.0)
            else:
                from app.alignment.forced_aligner import (
                    AlignedWordChars,
                    ForcedAlignmentOutput,
                )

                aligned = ForcedAlignmentOutput(
                    segments=[
                        (
                            seg,
                            [
                                AlignedWordChars(
                                    text=w.text,
                                    start=w.start,
                                    end=w.end,
                                    score=w.confidence,
                                    source="asr_word",
                                )
                                for w in seg.words
                                if w.text.strip()
                            ],
                        )
                        for seg in transcript.segments
                    ],
                    align_model_used="asr_native",
                    granularity="word",
                )
                _set_stage("aligning", "skipped", 1.0, "Forced alignment disabled")

            # Stage F: Syllable refinement & section detection
            _check_cancel()
            _set_stage("refining_syllables", "running", 0.25)
            align_env = (
                await asyncio.to_thread(compute_energy_envelope, vocals_wav)
                if vocals_wav is not None
                else envelope
            )
            lines, granularity = await asyncio.to_thread(
                build_aligned_lines,
                aligned,
                duration=ctx.duration_s,
                language=transcript.language,
                envelope=align_env,
                low_confidence_threshold=self._settings.vocal_isolation_confidence_threshold,
                syllabifier=DefaultSyllabifier(),
            )

            # Attach chorus consistency flags from Stage D
            for idx, flag_text in chorus_flags.items():
                if 0 <= idx < len(lines):
                    lines[idx].flags.append(flag_text)

            sections = detect_sections(align_env, [(l.start, l.end) for l in lines])
            all_text = " ".join(l.text for l in lines)
            script = detect_script(all_text)
            detected_langs = [transcript.language] if transcript.language else []
            if script == "Deva+Latn" and "en" not in detected_langs:
                detected_langs.append("en")

            next_version = (ctx.existing_doc.version + 1) if ctx.existing_doc else 1
            unique_warnings = list(dict.fromkeys(warnings))
            doc = LyricsDocument(
                schema_version=2,
                id=f"lyrics_{ctx.song_id}_v{next_version}",
                song_id=ctx.song_id,
                language=transcript.language,
                language_info=LanguageInfo(
                    primary=transcript.language,
                    detected=detected_langs,
                    script=script,
                ),
                granularity=granularity,
                source="generated",
                lines=lines,
                sections=sections,
                alignment=AlignmentMetadata(
                    asr_model=f"{transcript.backend_name}:{transcript.model_size}",
                    align_model=aligned.align_model_used,
                    separation=separation_label,
                    device=self._settings.whisper_device,
                    notes=unique_warnings,
                ),
                version=next_version,
                duration=ctx.duration_s,
                metadata={
                    "codec": ctx.codec,
                    "sample_rate": ctx.sample_rate,
                    "channels": ctx.channels,
                    "vocal_isolation_used": separation_label != "none",
                },
            )
            _set_stage("refining_syllables", "completed", 1.0)
            _set_stage("ready", "completed", 1.0)
            return PipelineResult(
                timeline=doc,
                warnings=unique_warnings,
                stages=stages,
                normalized_wav_key=normalized_key,
                vocals_wav_key=vocals_key,
            )
