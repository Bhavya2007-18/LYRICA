"""Cache-aware WhisperX forced alignment + honest character-span syllable timing.

Never triggers lazy network downloads inside a job (`model_cache_only=True`).
Maps character-level CTC alignments to phonetic/akshara syllables and extends
sustained vocal notes via the 10ms RMS energy envelope.
"""

from __future__ import annotations

import importlib.util
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from app.alignment.syllabifier import DefaultSyllabifier, Syllabifier, detect_script
from app.audio_processing.energy import EnergyEnvelope, extend_sustained_end
from app.schemas.lyrics import (
    Granularity,
    LyricLine,
    TimedSyllable,
    TimedWord,
    TimingSource,
)
from app.transcription.engine import RawSegment, RawWord, TranscriptionResult


@dataclass(frozen=True)
class AlignedChar:
    char: str
    start: float | None
    end: float | None
    score: float | None = None


@dataclass(frozen=True)
class AlignedWordChars:
    text: str
    start: float | None
    end: float | None
    score: float | None
    chars: list[AlignedChar] = field(default_factory=list)
    source: TimingSource = "asr_word"


@dataclass(frozen=True)
class ForcedAlignmentOutput:
    segments: list[tuple[RawSegment, list[AlignedWordChars]]]
    align_model_used: str
    granularity: Granularity
    warnings: list[str] = field(default_factory=list)


def check_cached_align_models() -> dict[str, bool]:
    """Check whether WhisperX English/Hindi alignment weights are locally cached."""
    home = Path.home()
    torch_dir = home / ".cache" / "torch" / "hub" / "checkpoints"
    hf_dir = home / ".cache" / "huggingface" / "hub"

    en_file = torch_dir / "wav2vec2_fairseq_base_ls960_asr_ls960.pth"
    # Full wav2vec2 base 960h checkpoint is ~377 MB (>300 MB check guards partial downloads)
    en_cached = en_file.is_file() and en_file.stat().st_size > 300_000_000

    hi_dir = hf_dir / "models--theainerd--Wav2Vec2-large-xlsr-hindi"
    hi_cached = hi_dir.is_dir() and any(hi_dir.rglob("*.bin")) or (
        hi_dir.is_dir() and any(hi_dir.rglob("*.safetensors"))
    )

    return {"en": en_cached, "hi": hi_cached}


class CacheAwareForcedAligner:
    """Forced aligner using WhisperX character alignments when weights are cached.

    Routes each segment by detected script (Devanagari -> 'hi', Latin -> 'en').
    Falls back cleanly to ASR word timestamps without stalling on downloads.
    """

    def __init__(
        self,
        *,
        device: str = "cpu",
        cache_only: bool = True,
        enabled: bool = True,
    ) -> None:
        self._device = device
        self._cache_only = cache_only
        self._enabled = enabled
        self._loaded_models: dict[str, tuple[object, dict]] = {}

    @staticmethod
    def is_installed() -> bool:
        return importlib.util.find_spec("whisperx") is not None

    def _load_model(self, lang: str) -> tuple[object, dict] | None:
        if lang in self._loaded_models:
            return self._loaded_models[lang]
        if not self.is_installed():
            return None
        cached = check_cached_align_models()
        if self._cache_only and lang in cached and not cached[lang]:
            return None
        try:
            import whisperx  # type: ignore[import-not-found]

            model, meta = whisperx.load_align_model(
                language_code=lang,
                device=self._device,
                model_cache_only=self._cache_only,
            )
            self._loaded_models[lang] = (model, meta)
            return model, meta
        except Exception:
            return None

    def align_segments(
        self,
        audio_path: Path,
        result: TranscriptionResult,
        *,
        on_progress: Callable[[float], None] | None = None,
    ) -> ForcedAlignmentOutput:
        if not result.segments:
            return ForcedAlignmentOutput(
                segments=[],
                align_model_used="none",
                granularity="line",
            )

        warnings: list[str] = []
        used_models: set[str] = set()
        aligned_all: list[tuple[RawSegment, list[AlignedWordChars]]] = []

        # Group segments by routed alignment language (Devanagari -> 'hi', Latin -> 'en')
        whisperx_mod = None
        audio_arr = None
        if self._enabled and self.is_installed():
            try:
                import whisperx  # type: ignore[import-not-found]

                whisperx_mod = whisperx
                audio_arr = whisperx.load_audio(str(audio_path))
            except Exception:
                whisperx_mod = None

        total = len(result.segments)
        for idx, seg in enumerate(result.segments):
            script = detect_script(seg.text)
            target_lang = "hi" if "Deva" in script else (result.language or "en")
            if target_lang not in ("en", "hi", "fr", "de", "es", "it"):
                target_lang = "en"

            loaded = self._load_model(target_lang) if whisperx_mod is not None else None
            if loaded is not None and audio_arr is not None and seg.text.strip():
                model, meta = loaded
                try:
                    out = whisperx_mod.align(
                        [{"text": seg.text, "start": seg.start, "end": seg.end}],
                        model,
                        meta,
                        audio_arr,
                        self._device,
                        return_char_alignments=True,
                    )
                    seg_out = (out.get("segments") or [None])[0]
                    if seg_out:
                        words = _extract_aligned_words_from_whisperx(seg_out)
                        if words:
                            used_models.add(f"whisperx:{target_lang}")
                            aligned_all.append((seg, words))
                            if on_progress:
                                on_progress((idx + 1) / total)
                            continue
                except Exception:
                    warnings.append(
                        f"Forced alignment failed on segment {idx + 1}; kept ASR timestamps."
                    )
            elif self._cache_only and target_lang in ("en", "hi"):
                msg = (
                    f"Alignment model for '{target_lang}' is not cached locally "
                    f"(run `python scripts/download_models.py --align {target_lang}` "
                    "for syllable-level CTC alignment); using ASR word timestamps."
                )
                if msg not in warnings:
                    warnings.append(msg)

            # Fallback: preserve ASR word timestamps honestly
            fallback_words = [
                AlignedWordChars(
                    text=w.text,
                    start=w.start,
                    end=w.end,
                    score=w.confidence,
                    chars=[],
                    source="asr_word",
                )
                for w in seg.words
                if w.text.strip()
            ]
            aligned_all.append((seg, fallback_words))
            if on_progress:
                on_progress((idx + 1) / total)

        any_char_aligned = any(
            w.source == "forced_alignment_chars"
            for _, words in aligned_all
            for w in words
        )
        any_word_timed = any(len(words) > 0 for _, words in aligned_all)
        granularity: Granularity = (
            "syllable" if any_char_aligned else ("word" if any_word_timed else "line")
        )
        model_label = ",".join(sorted(used_models)) if used_models else "asr_native"
        return ForcedAlignmentOutput(
            segments=aligned_all,
            align_model_used=model_label,
            granularity=granularity,
            warnings=warnings,
        )


def _extract_aligned_words_from_whisperx(seg_out: dict) -> list[AlignedWordChars]:
    raw_chars = seg_out.get("chars") or []
    raw_words = seg_out.get("words") or []
    if not raw_words:
        return []

    # Partition flat character list back into each word by matching non-space runs
    char_cursor = 0
    results: list[AlignedWordChars] = []
    for rw in raw_words:
        w_text = str(rw.get("word", "")).strip()
        if not w_text:
            continue
        w_chars: list[AlignedChar] = []
        matched = 0
        while char_cursor < len(raw_chars) and matched < len(w_text):
            ch_obj = raw_chars[char_cursor]
            ch_str = str(ch_obj.get("char", ""))
            char_cursor += 1
            if not ch_str or ch_str.isspace():
                continue
            w_chars.append(
                AlignedChar(
                    char=ch_str,
                    start=float(ch_obj["start"]) if "start" in ch_obj else None,
                    end=float(ch_obj["end"]) if "end" in ch_obj else None,
                    score=float(ch_obj["score"]) if ch_obj.get("score") is not None else None,
                )
            )
            matched += 1

        has_char_ts = any(c.start is not None and c.end is not None for c in w_chars)
        w_start = float(rw["start"]) if "start" in rw else None
        w_end = float(rw["end"]) if "end" in rw else None
        w_score = float(rw["score"]) if rw.get("score") is not None else None

        source: TimingSource = (
            "forced_alignment_chars"
            if has_char_ts
            else ("forced_alignment" if w_start is not None and w_end is not None else "estimated")
        )
        results.append(
            AlignedWordChars(
                text=w_text,
                start=w_start,
                end=w_end,
                score=w_score,
                chars=w_chars,
                source=source,
            )
        )
    return results


def derive_syllables_for_word(
    *,
    word_id: str,
    word_text: str,
    word_start: float,
    word_end: float,
    word_confidence: float | None,
    word_source: TimingSource,
    aligned_chars: list[AlignedChar],
    language: str | None,
    syllabifier: Syllabifier,
    envelope: EnergyEnvelope | None,
    next_onset: float | None,
) -> list[TimedSyllable]:
    """Derive syllable boundaries from character CTC alignments; never silently fabricate precision."""
    syllable_texts = syllabifier.syllabify(word_text, language=language)
    if not syllable_texts:
        return []

    # Single-syllable word inherits its exact word interval (with sustained-note extension)
    if len(syllable_texts) == 1:
        ext_end, sustained = extend_sustained_end(
            envelope, word_start, word_end, next_onset
        )
        return [
            TimedSyllable(
                id=f"{word_id}-s1",
                text=syllable_texts[0],
                start=round(word_start, 4),
                end=round(max(word_start, ext_end), 4),
                confidence=word_confidence,
                timing_source=word_source,
                sustained=sustained,
            )
        ]

    # Multi-syllable word with genuine character-level CTC alignments
    has_char_evidence = (
        word_source == "forced_alignment_chars"
        and len(aligned_chars) >= len(syllable_texts)
        and any(c.start is not None and c.end is not None for c in aligned_chars)
    )

    if has_char_evidence:
        char_cursor = 0
        raw_spans: list[tuple[str, float | None, float | None, float | None, TimingSource]] = []
        for s_text in syllable_texts:
            span_len = max(1, len(s_text.strip()))
            slice_chars = aligned_chars[char_cursor : char_cursor + span_len]
            char_cursor += span_len
            starts = [c.start for c in slice_chars if c.start is not None]
            ends = [c.end for c in slice_chars if c.end is not None]
            scores = [c.score for c in slice_chars if c.score is not None and math.isfinite(c.score)]
            if starts and ends:
                raw_spans.append(
                    (
                        s_text,
                        min(starts),
                        max(ends),
                        round(sum(scores) / len(scores), 4) if scores else word_confidence,
                        "forced_alignment_chars",
                    )
                )
            else:
                raw_spans.append((s_text, None, None, None, "estimated"))

        # Interpolate ONLY missing syllable holes between aligned neighbours, explicitly marked 'estimated'
        resolved: list[TimedSyllable] = []
        prev_end = word_start
        for idx, (s_text, s_start, s_end, s_conf, s_src) in enumerate(raw_spans):
            if s_start is None or s_end is None:
                # Find next known start or word_end
                next_known = word_end
                remaining_missing = 1
                for j in range(idx + 1, len(raw_spans)):
                    if raw_spans[j][1] is not None:
                        next_known = float(raw_spans[j][1])  # type: ignore[arg-type]
                        break
                    remaining_missing += 1
                step = max(0.0, (next_known - prev_end) / max(1, remaining_missing))
                s_start = prev_end
                s_end = max(s_start, prev_end + step)
                s_src = "estimated"
            else:
                s_start = max(prev_end, s_start)
                s_end = max(s_start, s_end)

            is_last = idx == len(raw_spans) - 1
            sustained = (s_end - s_start) >= 0.45
            if is_last:
                s_end, sustained = extend_sustained_end(
                    envelope, s_start, s_end, next_onset
                )
            resolved.append(
                TimedSyllable(
                    id=f"{word_id}-s{idx + 1}",
                    text=s_text,
                    start=round(s_start, 4),
                    end=round(max(s_start, s_end), 4),
                    confidence=s_conf,
                    timing_source=s_src,
                    sustained=sustained,
                )
            )
            prev_end = s_end
        return resolved

    # No character CTC evidence: DO NOT fabricate syllable boundaries as forced alignment.
    # Leave syllables empty so the frontend honestly renders word-level progression.
    return []


def build_aligned_lines(
    alignment: ForcedAlignmentOutput,
    *,
    duration: float | None,
    language: str | None,
    envelope: EnergyEnvelope | None,
    low_confidence_threshold: float = 0.55,
    syllabifier: Syllabifier | None = None,
) -> tuple[list[LyricLine], Granularity]:
    """Convert ForcedAlignmentOutput into validated LyricLines with honest granularity."""
    syl = syllabifier or DefaultSyllabifier()
    ordered = sorted(
        ((s, ws) for s, ws in alignment.segments if s.text.strip()),
        key=lambda item: (item[0].start, item[0].end),
    )

    lines: list[LyricLine] = []
    any_syllable_aligned = False
    any_word_timed = False

    for line_idx, (seg, aligned_words) in enumerate(ordered, start=1):
        line_start = _clamp(seg.start, duration)
        line_end = max(line_start, _clamp(seg.end, duration))
        clean_text = " ".join(seg.text.strip().split())
        line_id = f"l{line_idx:03d}"

        timed_words: list[TimedWord] = []
        flags: list[str] = []

        if aligned_words:
            any_word_timed = True
            sorted_words = sorted(
                aligned_words,
                key=lambda w: (w.start if w.start is not None else line_start),
            )
            prev_word_end = line_start
            for w_idx, aw in enumerate(sorted_words, start=1):
                w_id = f"{line_id}-w{w_idx:03d}"
                if aw.start is not None and aw.end is not None:
                    w_start = max(prev_word_end if w_idx > 1 and aw.start < prev_word_end - 0.5 else 0.0, _clamp(aw.start, duration))
                    w_end = max(w_start, _clamp(aw.end, duration))
                    w_source = aw.source
                else:
                    # Interpolate missing word gap transparently as 'estimated'
                    rem = max(1, len(sorted_words) - w_idx + 1)
                    step = max(0.05, (line_end - prev_word_end) / rem)
                    w_start = round(prev_word_end, 4)
                    w_end = round(min(line_end, w_start + step), 4)
                    w_source = "estimated"

                next_word_start = (
                    sorted_words[w_idx].start
                    if w_idx < len(sorted_words) and sorted_words[w_idx].start is not None
                    else (
                        ordered[line_idx][0].start
                        if line_idx < len(ordered)
                        else duration
                    )
                )
                w_conf = (
                    round(max(0.0, min(1.0, aw.score)), 4)
                    if aw.score is not None and math.isfinite(aw.score)
                    else None
                )
                uncertain = w_conf is not None and w_conf < low_confidence_threshold
                if uncertain:
                    flags.append(f"low_confidence_word:{w_id}")

                syllables = derive_syllables_for_word(
                    word_id=w_id,
                    word_text=aw.text,
                    word_start=w_start,
                    word_end=w_end,
                    word_confidence=w_conf,
                    word_source=w_source,
                    aligned_chars=aw.chars,
                    language=language,
                    syllabifier=syl,
                    envelope=envelope,
                    next_onset=next_word_start,
                )
                if any(s.timing_source == "forced_alignment_chars" for s in syllables):
                    any_syllable_aligned = True
                if syllables:
                    w_end = max(w_end, syllables[-1].end)

                timed_words.append(
                    TimedWord(
                        id=w_id,
                        text=aw.text,
                        start=round(w_start, 4),
                        end=round(max(w_start, w_end), 4),
                        confidence=w_conf,
                        uncertain=uncertain,
                        original_text=aw.text,
                        timing_source=w_source,
                        syllables=syllables,
                        phonemes=[],
                    )
                )
                prev_word_end = max(prev_word_end, w_end)

            # Ensure monotonic word start order (overlaps allowed)
            timed_words.sort(key=lambda w: (w.start, w.end))
            line_start = min(line_start, timed_words[0].start)
            line_end = max(line_end, timed_words[-1].end)

        word_confs = [w.confidence for w in timed_words if w.confidence is not None]
        line_conf = (
            round(sum(word_confs) / len(word_confs), 4)
            if word_confs
            else (
                round(seg.confidence, 4)
                if seg.confidence is not None and math.isfinite(seg.confidence)
                else None
            )
        )
        line_gran: Granularity = (
            "syllable"
            if any(
                s.timing_source == "forced_alignment_chars"
                for w in timed_words
                for s in w.syllables
            )
            else ("word" if timed_words else "line")
        )
        lines.append(
            LyricLine(
                id=line_id,
                start=round(line_start, 4),
                end=round(max(line_start, line_end), 4),
                text=clean_text,
                words=timed_words,
                confidence=line_conf,
                granularity=line_gran,
                uncertain=(
                    line_conf is not None and line_conf < low_confidence_threshold
                ),
                flags=flags,
                original_text=clean_text,
            )
        )

    lines.sort(key=lambda l: (l.start, l.end))
    doc_granularity: Granularity = (
        "syllable"
        if any_syllable_aligned
        else ("word" if any_word_timed else "line")
    )
    return lines, doc_granularity


def _clamp(val: float, max_dur: float | None) -> float:
    if not math.isfinite(val) or val < 0.0:
        val = 0.0
    if max_dur is not None and val > max_dur:
        val = max_dur
    return round(val, 4)
