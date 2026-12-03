"""Multi-language (English, Hindi, Hinglish) transcription & timing evaluation harness.

Implements 04_AUDIO_LYRICS_PIPELINE.md §6: records WER, word timing error,
language accuracy, processing duration, and failure rate over an evaluation manifest.

Usage:
    python -m eval.benchmark_languages --manifest eval/sample_manifest.json
"""

from __future__ import annotations

import argparse
import json
import re
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from app.alignment.aligner import WhisperXAligner, build_lyrics_document
from app.audio_processing.media import decode_to_mono_wav, probe_audio_file
from app.transcription.engine import create_transcriber


def normalize_words(text: str) -> list[str]:
    cleaned = re.sub(r"[^\w\s']", " ", text.lower())
    return [w for w in cleaned.split() if w]


def compute_wer(reference: str, hypothesis: str) -> float:
    """Compute Word Error Rate (Levenshtein distance / reference word count)."""
    ref = normalize_words(reference)
    hyp = normalize_words(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0

    dp = list(range(len(hyp) + 1))
    for i, r_word in enumerate(ref, start=1):
        prev = dp[0]
        dp[0] = i
        for j, h_word in enumerate(hyp, start=1):
            temp = dp[j]
            cost = 0 if r_word == h_word else 1
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
            prev = temp
    return round(dp[-1] / len(ref), 4)


def compute_timing_mae(
    ref_words: list[dict[str, float | str]],
    hyp_words: list[tuple[str, float, float]],
) -> float | None:
    """Mean absolute start-time error (seconds) across matched reference words."""
    if not ref_words or not hyp_words:
        return None
    errors: list[float] = []
    hyp_idx = 0
    for rw in ref_words:
        target = str(rw.get("text", "")).strip().lower()
        ref_start = float(rw["start"])
        for probe in range(hyp_idx, min(len(hyp_words), hyp_idx + 8)):
            if hyp_words[probe][0].lower() == target:
                errors.append(abs(hyp_words[probe][1] - ref_start))
                hyp_idx = probe + 1
                break
    if not errors:
        return None
    return round(sum(errors) / len(errors), 4)


@dataclass
class TrackEvalReport:
    track_id: str
    category: str
    expected_language: str | None
    detected_language: str | None
    language_match: bool | None
    wer: float | None
    timing_mae_seconds: float | None
    processing_seconds: float
    status: str
    error: str | None = None


def run_benchmark(
    manifest_path: Path,
    *,
    backend: str = "auto",
    model_size: str = "small",
) -> list[TrackEvalReport]:
    entries = json.loads(manifest_path.read_text(encoding="utf-8"))
    transcriber = create_transcriber(backend)
    aligner = WhisperXAligner()
    reports: list[TrackEvalReport] = []

    for entry in entries:
        t0 = time.perf_counter()
        track_id = str(entry["id"])
        category = str(entry.get("category", "general"))
        expected_lang = entry.get("expected_language")
        audio_path = Path(entry["audio_path"])
        try:
            meta = probe_audio_file(audio_path, max_duration_seconds=1800.0)
            with TemporaryDirectory() as tmp:
                wav = decode_to_mono_wav(audio_path, Path(tmp) / "audio.wav")
                raw = transcriber.transcribe(wav, model_size=model_size)
                aligned = aligner.align(wav, raw)
                doc = build_lyrics_document(track_id, aligned, duration=meta.duration)

            hyp_text = " ".join(line.text for line in doc.lines)
            wer = (
                compute_wer(entry["reference_transcript"], hyp_text)
                if entry.get("reference_transcript")
                else None
            )
            hyp_words = [
                (w.text, w.start, w.end) for line in doc.lines for w in line.words
            ]
            mae = compute_timing_mae(entry.get("reference_words") or [], hyp_words)
            lang_match = (
                (doc.language == expected_lang) if expected_lang is not None else None
            )
            reports.append(
                TrackEvalReport(
                    track_id=track_id,
                    category=category,
                    expected_language=expected_lang,
                    detected_language=doc.language,
                    language_match=lang_match,
                    wer=wer,
                    timing_mae_seconds=mae,
                    processing_seconds=round(time.perf_counter() - t0, 3),
                    status="ok",
                )
            )
        except Exception as exc:
            reports.append(
                TrackEvalReport(
                    track_id=track_id,
                    category=category,
                    expected_language=expected_lang,
                    detected_language=None,
                    language_match=False if expected_lang else None,
                    wer=None,
                    timing_mae_seconds=None,
                    processing_seconds=round(time.perf_counter() - t0, 3),
                    status="failed",
                    error=type(exc).__name__,
                )
            )
    return reports


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate LYRICA transcription accuracy.")
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--backend", default="auto")
    parser.add_argument("--model-size", default="small")
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    results = [asdict(r) for r in run_benchmark(args.manifest, backend=args.backend, model_size=args.model_size)]
    summary = {
        "total": len(results),
        "failed": sum(1 for r in results if r["status"] != "ok"),
        "tracks": results,
    }
    output = json.dumps(summary, indent=2, ensure_ascii=False)
    if args.out:
        args.out.write_text(output, encoding="utf-8")
    else:
        print(output)


if __name__ == "__main__":
    main()
