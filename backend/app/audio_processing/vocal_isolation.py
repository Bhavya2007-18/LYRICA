"""Optional Demucs vocal isolation wrapper.

Invoked only when transcript quality falls below configured thresholds
or when explicitly requested (04_AUDIO_LYRICS_PIPELINE.md §5).
"""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path


def demucs_available() -> bool:
    return importlib.util.find_spec("demucs") is not None


def isolate_vocals(
    input_wav: Path,
    output_dir: Path,
    *,
    model_name: str = "htdemucs",
    timeout_seconds: float = 300.0,
) -> Path | None:
    """Extract vocals stem using Demucs if installed; returns None if unavailable or failed."""
    if not demucs_available():
        return None

    output_dir.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable,
        "-m",
        "demucs.separate",
        "--two-stems=vocals",
        "-n",
        model_name,
        "-o",
        str(output_dir),
        str(input_wav),
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return None

    if proc.returncode != 0:
        return None

    stem_path = output_dir / model_name / input_wav.stem / "vocals.wav"
    return stem_path if stem_path.is_file() else None
