"""Explicit model pre-fetch utility for LYRICA workers.

Downloads Whisper, Demucs, and WhisperX alignment models ahead of time into
the shared model cache so background jobs NEVER stall on slow network downloads
(run with `model_cache_only=True` during jobs).

Usage:
    python scripts/download_models.py --whisper small --align en hi
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def prefetch_whisper(model_size: str, device: str, compute_type: str) -> None:
    from faster_whisper import WhisperModel  # type: ignore[import-not-found]

    print(f"[prefetch] Loading faster-whisper '{model_size}' ({device}/{compute_type})...")
    WhisperModel(model_size, device=device, compute_type=compute_type)
    print(f"[prefetch] faster-whisper '{model_size}' cached.")


def prefetch_whisperx_align(languages: list[str], device: str) -> None:
    import whisperx  # type: ignore[import-not-found]

    for lang in languages:
        print(f"[prefetch] Downloading WhisperX align model for '{lang}'...")
        whisperx.load_align_model(language_code=lang, device=device)
        print(f"[prefetch] WhisperX align model '{lang}' cached.")


def prefetch_demucs(model_name: str) -> None:
    from demucs.pretrained import get_model  # type: ignore[import-not-found]

    print(f"[prefetch] Downloading Demucs '{model_name}'...")
    get_model(model_name)
    print(f"[prefetch] Demucs '{model_name}' cached.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Pre-fetch LYRICA ML model weights.")
    parser.add_argument("--whisper", default="small", help="faster-whisper model size")
    parser.add_argument("--device", default="cpu", help="cpu | cuda")
    parser.add_argument("--compute-type", default="int8", help="int8 | float16")
    parser.add_argument(
        "--align",
        nargs="*",
        default=[],
        help="Language codes for WhisperX forced alignment (e.g. en hi)",
    )
    parser.add_argument(
        "--demucs",
        default="",
        help="Optional Demucs model name (e.g. htdemucs)",
    )
    args = parser.parse_args()

    if args.whisper:
        prefetch_whisper(args.whisper, args.device, args.compute_type)
    if args.align:
        prefetch_whisperx_align(args.align, args.device)
    if args.demucs:
        prefetch_demucs(args.demucs)

    print("[prefetch] Done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
