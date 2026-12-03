"""Audio validation, decoding, and optional vocal isolation."""

from app.audio_processing.media import (
    AudioMetadata,
    AudioValidationError,
    decode_to_mono_wav,
    ffmpeg_available,
    ffprobe_available,
    probe_audio_file,
)
from app.audio_processing.vocal_isolation import (
    demucs_available,
    isolate_vocals,
)

__all__ = [
    "AudioMetadata",
    "AudioValidationError",
    "decode_to_mono_wav",
    "demucs_available",
    "ffmpeg_available",
    "ffprobe_available",
    "isolate_vocals",
    "probe_audio_file",
]
