"""Word-level forced alignment (WhisperX) and LyricsDocument normalization."""

from __future__ import annotations

import importlib.util
import math
from pathlib import Path
from typing import Protocol

from app.schemas.lyrics import LyricLine, LyricsDocument, TimedWord
from app.transcription.engine import RawSegment, RawWord, TranscriptionResult


class WordAligner(Protocol):
    def align(
        self,
        audio_path: Path,
        result: TranscriptionResult,
    ) -> TranscriptionResult: ...


class WhisperXAligner:
    """Aligns transcribed segments against the original audio timeline using WhisperX.

    Falls back gracefully to the incoming transcription timestamps when whisperx
    or a language-specific alignment model is unavailable.
    """

    def __init__(self, device: str = "cpu") -> None:
        self._device = device

    @staticmethod
    def is_available() -> bool:
        return importlib.util.find_spec("whisperx") is not None

    def align(
        self,
        audio_path: Path,
        result: TranscriptionResult,
    ) -> TranscriptionResult:
        if not self.is_available() or not result.segments:
            return result

        from app.alignment.forced_aligner import check_cached_align_models

        lang = result.language or "en"
        cached = check_cached_align_models()
        if lang in cached and not cached[lang]:
            return result

        try:
            import whisperx  # type: ignore[import-not-found]

            align_model, metadata = whisperx.load_align_model(
                language_code=lang,
                device=self._device,
                model_cache_only=True,
            )
            audio = whisperx.load_audio(str(audio_path))
            raw_segments = [
                {"text": s.text, "start": s.start, "end": s.end}
                for s in result.segments
                if s.text.strip()
            ]
            aligned = whisperx.align(
                raw_segments,
                align_model,
                metadata,
                audio,
                self._device,
                return_char_alignments=False,
            )
            aligned_segments: list[RawSegment] = []
            for seg in aligned.get("segments") or []:
                words: list[RawWord] = []
                for w in seg.get("words") or []:
                    if "start" not in w or "end" not in w:
                        continue
                    words.append(
                        RawWord(
                            text=str(w.get("word", "")).strip(),
                            start=max(0.0, float(w["start"])),
                            end=max(float(w["start"]), float(w["end"])),
                            confidence=(
                                float(w["score"])
                                if w.get("score") is not None
                                else None
                            ),
                        )
                    )
                aligned_segments.append(
                    RawSegment(
                        text=str(seg.get("text", "")).strip(),
                        start=max(0.0, float(seg.get("start", 0.0))),
                        end=max(
                            float(seg.get("start", 0.0)),
                            float(seg.get("end", seg.get("start", 0.0))),
                        ),
                        words=words,
                    )
                )
            return TranscriptionResult(
                language=result.language,
                segments=aligned_segments,
                backend_name=f"{result.backend_name}+whisperx",
                model_size=result.model_size,
            )
        except Exception:
            # Graceful fallback: preserve transcription timestamps rather than failing the job
            return result


def estimate_proportional_words(
    text: str,
    start: float,
    end: float,
    *,
    line_index: int,
) -> list[TimedWord]:
    """Fallback word timing proportional to character length when alignment omits words."""
    tokens = [t for t in text.strip().split() if t]
    if not tokens:
        return []

    span = max(0.0, end - start)
    weights = [max(1, len(tok)) for tok in tokens]
    total_weight = sum(weights)

    words: list[TimedWord] = []
    cursor = start
    for idx, (tok, weight) in enumerate(zip(tokens, weights)):
        share = (span * weight / total_weight) if total_weight > 0 else 0.0
        w_start = round(cursor, 4)
        w_end = round(end if idx == len(tokens) - 1 else cursor + share, 4)
        w_end = max(w_start, w_end)
        words.append(
            TimedWord(
                id=f"l{line_index:03d}-w{idx:03d}",
                text=tok,
                start=w_start,
                end=w_end,
                confidence=None,
                uncertain=True,
                original_text=tok,
            )
        )
        cursor = w_end
    return words


def _clamp_ts(val: float, max_duration: float | None) -> float:
    if not math.isfinite(val) or val < 0.0:
        val = 0.0
    if max_duration is not None and val > max_duration:
        val = max_duration
    return round(val, 4)


def build_lyrics_document(
    doc_id: str,
    result: TranscriptionResult,
    *,
    duration: float | None = None,
    low_confidence_threshold: float = 0.55,
    extra_metadata: dict[str, str | int | float | bool] | None = None,
) -> LyricsDocument:
    """Normalize raw transcription/alignment output into a validated LyricsDocument."""
    sorted_segments = sorted(
        (s for s in result.segments if s.text.strip()),
        key=lambda s: (s.start, s.end),
    )

    lines: list[LyricLine] = []
    for line_idx, seg in enumerate(sorted_segments, start=1):
        line_start = _clamp_ts(seg.start, duration)
        line_end = max(line_start, _clamp_ts(seg.end, duration))
        clean_text = " ".join(seg.text.strip().split())

        if seg.words:
            sorted_words = sorted(
                (w for w in seg.words if w.text.strip()),
                key=lambda w: (w.start, w.end),
            )
            timed_words: list[TimedWord] = []
            for word_idx, rw in enumerate(sorted_words, start=1):
                w_start = _clamp_ts(rw.start, duration)
                w_end = max(w_start, _clamp_ts(rw.end, duration))
                conf = (
                    round(max(0.0, min(1.0, rw.confidence)), 4)
                    if rw.confidence is not None and math.isfinite(rw.confidence)
                    else None
                )
                is_uncertain = conf is not None and conf < low_confidence_threshold
                timed_words.append(
                    TimedWord(
                        id=f"l{line_idx:03d}-w{word_idx:03d}",
                        text=rw.text.strip(),
                        start=w_start,
                        end=w_end,
                        confidence=conf,
                        uncertain=is_uncertain,
                        original_text=rw.text.strip(),
                    )
                )
        else:
            timed_words = estimate_proportional_words(
                clean_text, line_start, line_end, line_index=line_idx
            )

        line_uncertain = (
            (seg.confidence is not None and seg.confidence < low_confidence_threshold)
            or (bool(timed_words) and all(w.uncertain for w in timed_words))
        )
        lines.append(
            LyricLine(
                id=f"line-{line_idx:03d}",
                start=line_start,
                end=line_end,
                text=clean_text,
                words=timed_words,
                uncertain=line_uncertain,
                original_text=clean_text,
            )
        )

    metadata: dict[str, str | int | float | bool] = {
        "backend": result.backend_name,
        "model_size": result.model_size,
    }
    if extra_metadata:
        metadata.update(extra_metadata)

    return LyricsDocument(
        id=doc_id,
        language=result.language,
        source="generated",
        lines=lines,
        version=1,
        duration=round(duration, 4) if duration is not None else None,
        metadata=metadata,
    )
