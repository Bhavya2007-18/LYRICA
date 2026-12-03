"""Tests for FFmpeg audio validation, decoding, and isolated job storage cleanup."""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from app.audio_processing.media import (
    AudioValidationError,
    decode_to_mono_wav,
    probe_audio_file,
)
from app.services.storage import JobStorage
from tests.conftest import make_sine_audio


def test_probe_valid_wav_and_mp3_and_decode(tmp_path: Path) -> None:
    wav_file = make_sine_audio(tmp_path / "sample.wav", duration=1.5, fmt="wav")
    meta_wav = probe_audio_file(wav_file, max_duration_seconds=60.0)
    assert meta_wav.codec_name == "pcm_s16le"
    assert 1.3 <= meta_wav.duration <= 1.7

    mp3_file = make_sine_audio(tmp_path / "sample.mp3", duration=1.5, fmt="mp3")
    meta_mp3 = probe_audio_file(mp3_file, max_duration_seconds=60.0)
    assert meta_mp3.codec_name == "mp3"

    decoded = decode_to_mono_wav(mp3_file, tmp_path / "out_16k.wav")
    decoded_meta = probe_audio_file(decoded, max_duration_seconds=60.0)
    assert decoded_meta.sample_rate == 16000
    assert decoded_meta.channels == 1


def test_probe_rejects_spoofed_extension_and_exceeded_duration(tmp_path: Path) -> None:
    spoofed = tmp_path / "fake.mp3"
    spoofed.write_text("this is not audio data", encoding="utf-8")
    with pytest.raises(AudioValidationError) as exc_info:
        probe_audio_file(spoofed, max_duration_seconds=60.0)
    assert exc_info.value.code == "UNSUPPORTED_OR_CORRUPT_AUDIO"

    wav_file = make_sine_audio(tmp_path / "long.wav", duration=3.0, fmt="wav")
    with pytest.raises(AudioValidationError) as exc_dur:
        probe_audio_file(wav_file, max_duration_seconds=1.0)
    assert exc_dur.value.code == "DURATION_EXCEEDED"


def test_storage_cleanup_expired_and_delete(tmp_path: Path) -> None:
    storage = JobStorage(tmp_path / "jobs")
    old_dir = storage.create_job_dir("job_old")
    (old_dir / "file.bin").write_bytes(b"abc")
    fresh_dir = storage.create_job_dir("job_fresh")
    (fresh_dir / "file.bin").write_bytes(b"def")

    past = time.time() - 7200
    os.utime(old_dir, (past, past))

    removed = storage.cleanup_expired(ttl_seconds=3600)
    assert removed == 1
    assert not old_dir.exists()
    assert fresh_dir.exists()

    assert storage.delete_job_dir("job_fresh") is True
    assert not fresh_dir.exists()
