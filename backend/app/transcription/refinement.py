"""Stage D: Singing-aware transcript refinement, hallucination filtering, and chorus cross-check.

Detects:
- Vocal-silent hallucinations (text inside near-silent audio regions)
- Repetitive n-gram hallucination loops
- Low-confidence problem windows (targeted re-recognition on clipped vocals)
- Chorus consistency discrepancies (flagged for review, never silently overwritten)
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from pathlib import Path
from tempfile import TemporaryDirectory

from app.audio_processing.energy import EnergyEnvelope, slice_wav_window
from app.transcription.engine import (
    RawSegment,
    Transcriber,
    TranscriptionResult,
)


@dataclass
class RefinementReport:
    result: TranscriptionResult
    dropped_hallucinations: int = 0
    refined_segments: int = 0
    chorus_flags: dict[int, str] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


def _is_repetitive_hallucination(text: str) -> bool:
    tokens = [t.lower() for t in text.split() if t.strip()]
    if len(tokens) < 6:
        return False
    bigrams = [f"{a} {b}" for a, b in zip(tokens, tokens[1:])]
    if not bigrams:
        return False
    top_count = Counter(bigrams).most_common(1)[0][1]
    return (top_count / len(bigrams)) >= 0.45


def _segment_score(seg: RawSegment) -> float:
    if seg.words:
        confs = [w.confidence for w in seg.words if w.confidence is not None]
        if confs:
            return sum(confs) / len(confs)
    return seg.confidence if seg.confidence is not None else 0.5


def refine_transcript(
    audio_wav: Path,
    result: TranscriptionResult,
    *,
    envelope: EnergyEnvelope | None,
    transcriber: Transcriber | None = None,
    model_size: str = "small",
    low_confidence_threshold: float = 0.50,
    silence_energy_threshold: float = 0.035,
    max_targeted_retries: int = 4,
) -> RefinementReport:
    """Filter clear hallucinations, retry worst low-confidence windows, and flag chorus diffs."""
    kept: list[RawSegment] = []
    dropped = 0
    refined_count = 0
    warnings: list[str] = []

    for seg in result.segments:
        text = seg.text.strip()
        if not text:
            continue
        # Drop hallucinations occurring inside truly silent regions
        if envelope is not None and (seg.end - seg.start) >= 0.5:
            mean_e = envelope.mean_energy(seg.start, seg.end)
            if mean_e < silence_energy_threshold:
                dropped += 1
                continue
        # Drop extreme repetitive Whisper loops
        if _is_repetitive_hallucination(text) and _segment_score(seg) < 0.65:
            dropped += 1
            continue
        kept.append(seg)

    # Targeted re-recognition on up to N worst low-confidence segments
    if transcriber is not None and kept and max_targeted_retries > 0:
        candidates = [
            (idx, _segment_score(seg))
            for idx, seg in enumerate(kept)
            if _segment_score(seg) < low_confidence_threshold
            and (seg.end - seg.start) >= 1.0
        ]
        candidates.sort(key=lambda pair: pair[1])

        with TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            for idx, old_score in candidates[:max_targeted_retries]:
                seg = kept[idx]
                win_start = max(0.0, seg.start - 0.35)
                win_end = seg.end + 0.35
                try:
                    clip_path, offset = slice_wav_window(
                        audio_wav, tmp_dir / f"retry_{idx}.wav", win_start, win_end
                    )
                    retry = transcriber.transcribe(
                        clip_path,
                        language=result.language,
                        model_size=model_size,
                    )
                    if retry.segments:
                        best_seg = max(retry.segments, key=_segment_score)
                        if (
                            best_seg.text.strip()
                            and not _is_repetitive_hallucination(best_seg.text)
                            and _segment_score(best_seg) > old_score + 0.05
                        ):
                            from app.transcription.engine import RawWord

                            shifted_words = [
                                RawWord(
                                    text=w.text,
                                    start=round(w.start + offset, 4),
                                    end=round(w.end + offset, 4),
                                    confidence=w.confidence,
                                )
                                for w in best_seg.words
                            ]
                            kept[idx] = RawSegment(
                                text=best_seg.text.strip(),
                                start=round(best_seg.start + offset, 4),
                                end=round(best_seg.end + offset, 4),
                                words=shifted_words,
                                confidence=best_seg.confidence,
                            )
                            refined_count += 1
                except Exception:
                    continue

    # Chorus consistency cross-check: flag near-duplicate lines (>=0.80 similarity) with minor wording diffs
    chorus_flags: dict[int, str] = {}
    for i in range(len(kept)):
        ti = kept[i].text.lower().strip()
        if len(ti) < 12:
            continue
        for j in range(i + 2, len(kept)):
            tj = kept[j].text.lower().strip()
            if ti == tj or len(tj) < 12:
                continue
            ratio = SequenceMatcher(None, ti, tj).ratio()
            if 0.80 <= ratio < 1.0:
                chorus_flags[j] = f"chorus_variant_of_line_{i + 1}"

    if dropped > 0:
        warnings.append(f"Filtered {dropped} likely instrumental/silence hallucination segment(s).")
    if chorus_flags:
        warnings.append(
            f"Flagged {len(chorus_flags)} repeated-chorus wording variation(s) for review."
        )

    return RefinementReport(
        result=TranscriptionResult(
            language=result.language,
            segments=kept,
            backend_name=result.backend_name,
            model_size=result.model_size,
        ),
        dropped_hallucinations=dropped,
        refined_segments=refined_count,
        chorus_flags=chorus_flags,
        warnings=warnings,
    )
