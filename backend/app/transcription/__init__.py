"""Transcription adapters and transcript quality evaluation."""

from app.transcription.engine import (
    RawSegment,
    RawWord,
    Transcriber,
    TranscriptionError,
    TranscriptionResult,
    TranscriptQuality,
    create_transcriber,
    detect_available_backends,
    evaluate_transcript_quality,
)

__all__ = [
    "RawSegment",
    "RawWord",
    "Transcriber",
    "TranscriptionError",
    "TranscriptionResult",
    "TranscriptQuality",
    "create_transcriber",
    "detect_available_backends",
    "evaluate_transcript_quality",
]
