"""Shared test fixtures and real FFmpeg audio generators."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

from app.transcription.engine import RawSegment, RawWord, TranscriptionResult


def make_sine_audio(dest: Path, *, duration: float = 2.0, fmt: str = "wav") -> Path:
    """Generate a valid synthetic audio file using ffmpeg."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg not available on PATH")

    cmd = [
        ffmpeg,
        "-y",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        f"sine=frequency=440:duration={duration}",
    ]
    if fmt == "mp3":
        cmd += ["-c:a", "libmp3lame", "-b:a", "128k"]
    else:
        cmd += ["-c:a", "pcm_s16le", "-ar", "44100", "-ac", "2"]
    cmd.append(str(dest))

    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"ffmpeg failed: {proc.stderr}"
    return dest


class FakeTranscriber:
    def __init__(
        self,
        *,
        result: TranscriptionResult | None = None,
        error: Exception | None = None,
    ) -> None:
        self._result = result
        self._error = error

    def transcribe(
        self,
        audio_path: Path,
        *,
        language: str | None = None,
        model_size: str = "small",
    ) -> TranscriptionResult:
        if self._error is not None:
            raise self._error
        if self._result is not None:
            return self._result
        return TranscriptionResult(
            language=language or "en",
            backend_name="fake_whisper",
            model_size=model_size,
            segments=[
                RawSegment(
                    text="Roses bloom in the midnight rain",
                    start=0.2,
                    end=1.8,
                    confidence=0.91,
                    words=[
                        RawWord("Roses", 0.2, 0.5, 0.94),
                        RawWord("bloom", 0.52, 0.8, 0.92),
                        RawWord("in", 0.82, 0.95, 0.90),
                        RawWord("the", 0.96, 1.1, 0.89),
                        RawWord("midnight", 1.12, 1.48, 0.91),
                        RawWord("rain", 1.5, 1.8, 0.93),
                    ],
                )
            ],
        )
