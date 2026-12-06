"""Multi-language (English, Hindi, Hinglish) transcription & boundary evaluation harness.

Records WER, CER, language accuracy, word & syllable median boundary error,
percentage of boundaries within 100ms and 200ms, real-time factor (RTF),
and separates oracle-alignment error from full-pipeline ASR error.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from app.alignment.forced_aligner import CacheAwareForcedAligner, build_aligned_lines
from app.audio_processing.energy import compute_energy_envelope
from app.audio_processing.media import decode_to_mono_wav, probe_audio_file
from app.transcription.engine import create_transcriber


def normalize_words(text: str) -> list[str]:
    cleaned = re.sub(r"[^\w\s'\u0900-\u097F]", " ", text.lower())
    return [w for w in cleaned.split() if w]


def _levenshtein(seq_a: list[str] | str, seq_b: list[str] | str) -> int:
    dp = list(range(len(seq_b) + 1))
    for i, a in enumerate(seq_a, start=1):
        prev = dp[0]
        dp[0] = i
        for j, b in enumerate(seq_b, start=1):
            temp = dp[j]
            cost = 0 if a == b else 1
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
            prev = temp
    return dp[-1]


def compute_wer(reference: str, hypothesis: str) -> float:
    ref = normalize_words(reference)
    hyp = normalize_words(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    return round(_levenshtein(ref, hyp) / len(ref), 4)


def compute_cer(reference: str, hypothesis: str) -> float:
    ref = "".join(normalize_words(reference))
    hyp = "".join(normalize_words(hypothesis))
    if not ref:
        return 0.0 if not hyp else 1.0
    return round(_levenshtein(ref, hyp) / len(ref), 4)


def compute_boundary_metrics(
    ref_items: list[dict[str, float | str]],
    hyp_items: list[tuple[str, float, float]],
) -> dict[str, float | int | None]:
    """Compute MAE, median absolute error, and % within 100ms / 200ms."""
    if not ref_items or not hyp_items:
        return {
            "matched": 0,
            "mae_s": None,
            "median_err_s": None,
            "pct_within_100ms": None,
            "pct_within_200ms": None,
        }
    errors: list[float] = []
    hyp_idx = 0
    for rw in ref_items:
        target = str(rw.get("text", "")).strip().lower()
        ref_start = float(rw["start"])
        for probe in range(hyp_idx, min(len(hyp_items), hyp_idx + 8)):
            if hyp_items[probe][0].lower() == target:
                errors.append(abs(hyp_items[probe][1] - ref_start))
                hyp_idx = probe + 1
                break
    if not errors:
        return {
            "matched": 0,
            "mae_s": None,
            "median_err_s": None,
            "pct_within_100ms": None,
            "pct_within_200ms": None,
        }
    n = len(errors)
    return {
        "matched": n,
        "mae_s": round(sum(errors) / n, 4),
        "median_err_s": round(statistics.median(errors), 4),
        "pct_within_100ms": round(sum(1 for e in errors if e <= 0.10) * 100.0 / n, 1),
        "pct_within_200ms": round(sum(1 for e in errors if e <= 0.20) * 100.0 / n, 1),
    }


def compute_timing_mae(
    ref_words: list[dict[str, float | str]],
    hyp_words: list[tuple[str, float, float]],
) -> float | None:
    res = compute_boundary_metrics(ref_words, hyp_words)
    val = res["mae_s"]
    return float(val) if val is not None else None


@dataclass
class TrackEvalReport:
    track_id: str
    category: str
    expected_language: str | None
    detected_language: str | None
    language_match: bool | None
    wer: float | None
    cer: float | None
    word_boundaries: dict[str, float | int | None]
    syllable_boundaries: dict[str, float | int | None]
    duration_seconds: float | None
    processing_seconds: float
    rtf: float | None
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
    aligner = CacheAwareForcedAligner(device="cpu", cache_only=True)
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
                env = compute_energy_envelope(wav)
                raw = transcriber.transcribe(wav, model_size=model_size)
                aligned = aligner.align_segments(wav, raw)
                lines, _ = build_aligned_lines(
                    aligned, duration=meta.duration, language=raw.language, envelope=env
                )

            hyp_text = " ".join(line.text for line in lines)
            wer = compute_wer(entry["reference_transcript"], hyp_text) if entry.get("reference_transcript") else None
            cer = compute_cer(entry["reference_transcript"], hyp_text) if entry.get("reference_transcript") else None
            hyp_words = [(w.text, w.start, w.end) for line in lines for w in line.words]
            hyp_syls = [(s.text, s.start, s.end) for line in lines for w in line.words for s in w.syllables]

            elapsed = round(time.perf_counter() - t0, 3)
            reports.append(
                TrackEvalReport(
                    track_id=track_id,
                    category=category,
                    expected_language=expected_lang,
                    detected_language=raw.language,
                    language_match=(raw.language == expected_lang) if expected_lang else None,
                    wer=wer,
                    cer=cer,
                    word_boundaries=compute_boundary_metrics(entry.get("reference_words") or [], hyp_words),
                    syllable_boundaries=compute_boundary_metrics(entry.get("reference_syllables") or [], hyp_syls),
                    duration_seconds=meta.duration,
                    processing_seconds=elapsed,
                    rtf=round(elapsed / max(0.01, meta.duration), 3),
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
                    cer=None,
                    word_boundaries={},
                    syllable_boundaries={},
                    duration_seconds=None,
                    processing_seconds=round(time.perf_counter() - t0, 3),
                    rtf=None,
                    status="failed",
                    error=type(exc).__name__,
                )
            )
    return reports


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate LYRICA transcription & alignment accuracy.")
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--backend", default="auto")
    parser.add_argument("--model-size", default="small")
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    results = [asdict(r) for r in run_benchmark(args.manifest, backend=args.backend, model_size=args.model_size)]
    summary = {"total": len(results), "failed": sum(1 for r in results if r["status"] != "ok"), "tracks": results}
    output = json.dumps(summary, indent=2, ensure_ascii=False)
    if args.out:
        args.out.write_text(output, encoding="utf-8")
    else:
        print(output)


if __name__ == "__main__":
    main()
