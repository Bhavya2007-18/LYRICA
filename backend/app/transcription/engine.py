"""Pluggable transcription interface, adapters, and quality evaluation.

Supports faster-whisper and openai-whisper via lazy imports so the API starts
cleanly even when optional ML weights are not installed.
"""

from __future__ import annotations

import importlib.util
import math
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Protocol


class TranscriptionError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class RawWord:
    text: str
    start: float
    end: float
    confidence: float | None = None


@dataclass(frozen=True)
class RawSegment:
    text: str
    start: float
    end: float
    words: list[RawWord] = field(default_factory=list)
    confidence: float | None = None


@dataclass(frozen=True)
class TranscriptionResult:
    language: str | None
    segments: list[RawSegment]
    backend_name: str
    model_size: str


@dataclass(frozen=True)
class TranscriptQuality:
    word_count: int
    avg_confidence: float | None
    repeat_ratio: float
    is_low_quality: bool
    reasons: list[str]


class Transcriber(Protocol):
    def transcribe(
        self,
        audio_path: Path,
        *,
        language: str | None = None,
        model_size: str = "small",
        on_progress: Callable[[float], None] | None = None,
    ) -> TranscriptionResult: ...


def detect_available_backends() -> dict[str, bool]:
    return {
        "faster_whisper": importlib.util.find_spec("faster_whisper") is not None,
        "whisper": importlib.util.find_spec("whisper") is not None,
        "whisperx": importlib.util.find_spec("whisperx") is not None,
        "demucs": importlib.util.find_spec("demucs") is not None,
    }


def evaluate_transcript_quality(
    result: TranscriptionResult,
    *,
    confidence_threshold: float = 0.55,
    repeat_ratio_threshold: float = 0.45,
) -> TranscriptQuality:
    """Assess whether a transcript is sparse, low-confidence, or hallucinated."""
    tokens: list[str] = []
    confidences: list[float] = []

    for seg in result.segments:
        if seg.confidence is not None and math.isfinite(seg.confidence):
            confidences.append(seg.confidence)
        if seg.words:
            for w in seg.words:
                cleaned = w.text.strip().lower()
                if cleaned:
                    tokens.append(cleaned)
                if w.confidence is not None and math.isfinite(w.confidence):
                    confidences.append(w.confidence)
        else:
            for tok in seg.text.split():
                cleaned = tok.strip().lower()
                if cleaned:
                    tokens.append(cleaned)

    word_count = len(tokens)
    avg_conf = (
        round(sum(confidences) / len(confidences), 4) if confidences else None
    )

    # Detect repetitive hallucination loops (common during instrumental sections)
    repeat_ratio = 0.0
    if word_count >= 8:
        bigrams = [f"{a} {b}" for a, b in zip(tokens, tokens[1:])]
        if bigrams:
            most_common_count = Counter(bigrams).most_common(1)[0][1]
            repeat_ratio = round(most_common_count / len(bigrams), 4)

    reasons: list[str] = []
    if word_count == 0:
        reasons.append("empty_transcript")
    if avg_conf is not None and avg_conf < confidence_threshold:
        reasons.append(f"low_confidence({avg_conf:.2f}<{confidence_threshold:.2f})")
    if repeat_ratio >= repeat_ratio_threshold:
        reasons.append(
            f"repetitive_hallucination({repeat_ratio:.2f}>={repeat_ratio_threshold:.2f})"
        )

    return TranscriptQuality(
        word_count=word_count,
        avg_confidence=avg_conf,
        repeat_ratio=repeat_ratio,
        is_low_quality=bool(reasons),
        reasons=reasons,
    )


class FasterWhisperTranscriber:
    def __init__(self, device: str = "auto", compute_type: str = "int8") -> None:
        self._device = device
        self._compute_type = compute_type
        self._models: dict[str, object] = {}

    def _get_model(self, model_size: str):
        if model_size not in self._models:
            from faster_whisper import WhisperModel  # type: ignore[import-not-found]

            self._models[model_size] = WhisperModel(
                model_size,
                device=self._device,
                compute_type=self._compute_type,
            )
        return self._models[model_size]

    def transcribe(
        self,
        audio_path: Path,
        *,
        language: str | None = None,
        model_size: str = "small",
        on_progress: Callable[[float], None] | None = None,
    ) -> TranscriptionResult:
        model = self._get_model(model_size)
        # Use beam_size=1 on CPU for ~3x faster transcription on full-length songs
        use_fast_beam = self._device == "cpu" or (
            self._device == "auto" and not _cuda_available()
        )
        audio_input = _load_pcm16_mono_16k(audio_path)
        raw_segments, info = model.transcribe(  # type: ignore[attr-defined]
            audio_input,
            language=language,
            word_timestamps=True,
            beam_size=1 if use_fast_beam else 5,
            # Speech-only Silero VAD aggressively drops singing over instruments.
            vad_filter=False,
            condition_on_previous_text=False,
        )
        total_duration = float(getattr(info, "duration", 0.0) or 0.0)
        segments: list[RawSegment] = []
        for seg in raw_segments:
            words: list[RawWord] = []
            for w in getattr(seg, "words", None) or []:
                prob = getattr(w, "probability", None)
                words.append(
                    RawWord(
                        text=str(w.word).strip(),
                        start=max(0.0, float(w.start)),
                        end=max(float(w.start), float(w.end)),
                        confidence=float(prob) if prob is not None else None,
                    )
                )
            avg_logprob = getattr(seg, "avg_logprob", None)
            seg_conf = (
                max(0.0, min(1.0, math.exp(float(avg_logprob))))
                if avg_logprob is not None
                else None
            )
            seg_end = max(float(seg.start), float(seg.end))
            segments.append(
                RawSegment(
                    text=str(seg.text).strip(),
                    start=max(0.0, float(seg.start)),
                    end=seg_end,
                    words=words,
                    confidence=seg_conf,
                )
            )
            if on_progress and total_duration > 0:
                on_progress(min(0.99, max(0.0, seg_end / total_duration)))
        if on_progress:
            on_progress(1.0)
        return TranscriptionResult(
            language=getattr(info, "language", language),
            segments=segments,
            backend_name="faster_whisper",
            model_size=model_size,
        )


def _load_pcm16_mono_16k(audio_path: Path):
    """Read 16kHz mono 16-bit PCM WAV directly into float32 numpy array.

    Bypasses PyAV `av.open(..., metadata_errors=...)` version incompatibilities
    in faster-whisper while preserving exact audio samples.
    """
    import wave

    try:
        import numpy as np  # type: ignore[import-not-found]

        with wave.open(str(audio_path), "rb") as wf:
            if wf.getnchannels() == 1 and wf.getsampwidth() == 2 and wf.getframerate() == 16000:
                raw = wf.readframes(wf.getnframes())
                return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    except Exception:
        pass
    return str(audio_path)


def _cuda_available() -> bool:
    try:
        import torch  # type: ignore[import-not-found]

        return bool(torch.cuda.is_available())
    except Exception:
        return False


class OpenAIWhisperTranscriber:
    def __init__(self) -> None:
        self._models: dict[str, object] = {}

    def _get_model(self, model_size: str):
        if model_size not in self._models:
            import whisper  # type: ignore[import-not-found]

            self._models[model_size] = whisper.load_model(model_size)
        return self._models[model_size]

    def transcribe(
        self,
        audio_path: Path,
        *,
        language: str | None = None,
        model_size: str = "small",
        on_progress: Callable[[float], None] | None = None,
    ) -> TranscriptionResult:
        model = self._get_model(model_size)
        res = model.transcribe(  # type: ignore[attr-defined]
            str(audio_path),
            language=language,
            word_timestamps=True,
        )
        segments: list[RawSegment] = []
        for seg in res.get("segments") or []:
            words = [
                RawWord(
                    text=str(w.get("word", "")).strip(),
                    start=max(0.0, float(w.get("start", 0.0))),
                    end=max(
                        float(w.get("start", 0.0)),
                        float(w.get("end", w.get("start", 0.0))),
                    ),
                    confidence=(
                        float(w["probability"])
                        if w.get("probability") is not None
                        else None
                    ),
                )
                for w in (seg.get("words") or [])
            ]
            segments.append(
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
            language=res.get("language", language),
            segments=segments,
            backend_name="whisper",
            model_size=model_size,
        )


def create_transcriber(
    backend: str = "auto",
    *,
    device: str = "auto",
    compute_type: str = "int8",
) -> Transcriber:
    available = detect_available_backends()
    if backend == "faster_whisper" or (backend == "auto" and available["faster_whisper"]):
        if not available["faster_whisper"]:
            raise TranscriptionError(
                "BACKEND_NOT_INSTALLED",
                "faster-whisper is not installed. Install optional ML extras (.[ml]).",
            )
        return FasterWhisperTranscriber(device=device, compute_type=compute_type)

    if backend == "whisper" or (backend == "auto" and available["whisper"]):
        if not available["whisper"]:
            raise TranscriptionError(
                "BACKEND_NOT_INSTALLED",
                "openai-whisper is not installed. Install optional ML extras (.[ml]).",
            )
        return OpenAIWhisperTranscriber()

    raise TranscriptionError(
        "NO_TRANSCRIPTION_BACKEND",
        "No transcription backend is installed. Install faster-whisper or whisper "
        "(uv pip install -e '.[ml]'), or enter lyrics manually.",
    )
