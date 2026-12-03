"""FFmpeg/ffprobe-backed audio inspection and normalization.

Validates actual container and codec streams rather than trusting filenames
or client MIME headers (02_SYSTEM_ARCHITECTURE.md §11, 04_AUDIO_LYRICS_PIPELINE.md §3).
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

# Supported audio codecs corresponding to MP3, WAV, FLAC, and M4A containers
ALLOWED_AUDIO_CODECS: frozenset[str] = frozenset(
    {
        "mp3",
        "mp3float",
        "pcm_s16le",
        "pcm_s16be",
        "pcm_s24le",
        "pcm_s24be",
        "pcm_s32le",
        "pcm_f32le",
        "pcm_u8",
        "flac",
        "aac",
        "alac",
    }
)

ALLOWED_FORMAT_TOKENS: frozenset[str] = frozenset(
    {"mp3", "wav", "flac", "mp4", "m4a", "mov"}
)


class AudioValidationError(Exception):
    """Raised when an uploaded file fails codec, format, or duration checks."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class AudioMetadata:
    duration: float
    sample_rate: int
    channels: int
    codec_name: str
    format_name: str
    title: str | None = None
    artist: str | None = None


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None


def ffprobe_available() -> bool:
    return shutil.which("ffprobe") is not None


def probe_audio_file(
    file_path: Path,
    *,
    max_duration_seconds: float,
    timeout_seconds: float = 15.0,
) -> AudioMetadata:
    """Inspect an audio file with ffprobe and validate codec, format, and duration."""
    if not file_path.is_file() or file_path.stat().st_size == 0:
        raise AudioValidationError("EMPTY_FILE", "Uploaded audio file is empty.")

    ffprobe_bin = shutil.which("ffprobe")
    if not ffprobe_bin:
        raise AudioValidationError(
            "FFPROBE_UNAVAILABLE",
            "Audio inspection tool is unavailable on the server.",
        )

    cmd = [
        ffprobe_bin,
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-print_format",
        "json",
        str(file_path),
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise AudioValidationError(
            "PROBE_TIMEOUT", "Audio inspection timed out."
        ) from exc

    if proc.returncode != 0:
        raise AudioValidationError(
            "UNSUPPORTED_OR_CORRUPT_AUDIO",
            "File could not be decoded as a valid audio track.",
        )

    try:
        payload = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise AudioValidationError(
            "PROBE_PARSE_ERROR", "Unable to read audio metadata."
        ) from exc

    streams = payload.get("streams") or []
    audio_streams = [s for s in streams if s.get("codec_type") == "audio"]
    if not audio_streams:
        raise AudioValidationError(
            "NO_AUDIO_STREAM", "Uploaded file does not contain an audio stream."
        )

    stream = audio_streams[0]
    fmt = payload.get("format") or {}

    codec_name = str(stream.get("codec_name") or "").lower()
    format_name = str(fmt.get("format_name") or "").lower()
    format_tokens = {tok.strip() for tok in format_name.split(",") if tok.strip()}

    if codec_name not in ALLOWED_AUDIO_CODECS:
        raise AudioValidationError(
            "UNSUPPORTED_CODEC",
            f"Audio codec '{codec_name or 'unknown'}' is not supported. "
            "Supported formats: MP3, WAV, FLAC, M4A.",
        )

    if format_tokens and not (format_tokens & ALLOWED_FORMAT_TOKENS):
        raise AudioValidationError(
            "UNSUPPORTED_FORMAT",
            "Audio container is not supported. Supported formats: MP3, WAV, FLAC, M4A.",
        )

    raw_duration = fmt.get("duration") or stream.get("duration")
    try:
        duration = float(raw_duration)
    except (TypeError, ValueError) as exc:
        raise AudioValidationError(
            "INVALID_DURATION", "Could not determine audio track duration."
        ) from exc

    if not math.isfinite(duration) or duration <= 0.0:
        raise AudioValidationError(
            "INVALID_DURATION", "Audio duration must be greater than zero."
        )

    if duration > max_duration_seconds:
        raise AudioValidationError(
            "DURATION_EXCEEDED",
            f"Audio duration ({duration:.1f}s) exceeds maximum allowed "
            f"({max_duration_seconds:.0f}s).",
        )

    sample_rate = int(stream.get("sample_rate") or 0)
    channels = int(stream.get("channels") or 0)
    tags = {str(k).lower(): str(v) for k, v in (fmt.get("tags") or {}).items()}

    return AudioMetadata(
        duration=round(duration, 4),
        sample_rate=sample_rate,
        channels=channels,
        codec_name=codec_name,
        format_name=format_name,
        title=tags.get("title"),
        artist=tags.get("artist"),
    )


def decode_to_mono_wav(
    source_path: Path,
    dest_path: Path,
    *,
    sample_rate: int = 16000,
    timeout_seconds: float = 120.0,
) -> Path:
    """Decode validated audio to 16kHz mono PCM WAV for transcription."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise AudioValidationError(
            "FFMPEG_UNAVAILABLE", "Audio decoder is unavailable on the server."
        )

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_bin,
        "-y",
        "-v",
        "error",
        "-i",
        str(source_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-c:a",
        "pcm_s16le",
        str(dest_path),
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise AudioValidationError(
            "DECODE_TIMEOUT", "Audio decoding timed out."
        ) from exc

    if proc.returncode != 0 or not dest_path.is_file() or dest_path.stat().st_size == 0:
        raise AudioValidationError(
            "DECODE_FAILED", "Failed to decode uploaded audio file."
        )

    return dest_path
