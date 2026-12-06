"""User-lyrics Needleman-Wunsch anchor alignment and partial line-window re-alignment."""

from __future__ import annotations

import re
from pathlib import Path
from tempfile import TemporaryDirectory

from app.alignment.forced_aligner import (
    CacheAwareForcedAligner,
    build_aligned_lines,
)
from app.audio_processing.energy import EnergyEnvelope, slice_wav_window
from app.schemas.lyrics import LyricLine, LyricsDocument, TimedWord
from app.transcription.engine import RawSegment, RawWord, TranscriptionResult

_NORM_RE = re.compile(r"[^\w\u0900-\u097F]+")


def _norm_tok(tok: str) -> str:
    return _NORM_RE.sub("", tok.lower())


def align_user_text_to_asr_anchors(
    user_text: str,
    existing_doc: LyricsDocument | None,
    *,
    duration: float,
) -> list[RawSegment]:
    """Match user-supplied official lyrics against existing ASR timed words via Needleman-Wunsch.

    Produces line-level RawSegments anchored to real vocal timestamps so Stage E/F
    can refine boundaries without re-transcribing the entire song.
    """
    user_lines = [ln.strip() for ln in user_text.splitlines() if ln.strip()]
    if not user_lines:
        return []

    asr_words: list[TimedWord] = [
        w for line in (existing_doc.lines if existing_doc else []) for w in line.words
    ]

    if not asr_words:
        # No existing ASR anchors: distribute evenly across track duration for forced alignment
        span = max(duration, len(user_lines) * 3.0)
        step = span / len(user_lines)
        return [
            RawSegment(
                text=ln,
                start=round(i * step, 4),
                end=round(max(i * step + 0.5, (i + 1) * step - 0.1), 4),
                words=[],
            )
            for i, ln in enumerate(user_lines)
        ]

    # Flatten user words while tracking which line each word belongs to
    user_tokens: list[tuple[int, str, str]] = []  # (line_idx, raw_word, norm)
    for l_idx, ln in enumerate(user_lines):
        for w in ln.split():
            user_tokens.append((l_idx, w, _norm_tok(w)))

    asr_norms = [_norm_tok(w.text) for w in asr_words]
    n = len(user_tokens)
    m = len(asr_words)

    # Guard DP memory for very long songs
    if n * m > 2_000_000:
        span = max(duration, asr_words[-1].end)
        step = span / len(user_lines)
        return [
            RawSegment(
                text=ln,
                start=round(i * step, 4),
                end=round((i + 1) * step, 4),
                words=[],
            )
            for i, ln in enumerate(user_lines)
        ]

    # Standard Needleman-Wunsch sequence alignment (match=+2, mismatch=-1, gap=-1)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    bt = [[0] * (m + 1) for _ in range(n + 1)]  # 1=diag, 2=up(user gap), 3=left(asr gap)
    for i in range(1, n + 1):
        dp[i][0] = -i
        bt[i][0] = 2
    for j in range(1, m + 1):
        dp[0][j] = -j
        bt[0][j] = 3

    for i in range(1, n + 1):
        u_norm = user_tokens[i - 1][2]
        row_dp = dp[i]
        prev_dp = dp[i - 1]
        row_bt = bt[i]
        for j in range(1, m + 1):
            score = 2 if (u_norm and u_norm == asr_norms[j - 1]) else -1
            d = prev_dp[j - 1] + score
            u = prev_dp[j] - 1
            lf = row_dp[j - 1] - 1
            if d >= u and d >= lf:
                row_dp[j] = d
                row_bt[j] = 1
            elif u >= lf:
                row_dp[j] = u
                row_bt[j] = 2
            else:
                row_dp[j] = lf
                row_bt[j] = 3

    # Backtrack matches: map user token index -> matched ASR word
    matched_asr: dict[int, TimedWord] = {}
    i, j = n, m
    while i > 0 or j > 0:
        move = bt[i][j]
        if move == 1 and i > 0 and j > 0:
            if user_tokens[i - 1][2] and user_tokens[i - 1][2] == asr_norms[j - 1]:
                matched_asr[i - 1] = asr_words[j - 1]
            i -= 1
            j -= 1
        elif move == 2 and i > 0:
            i -= 1
        else:
            j -= 1

    # Aggregate matched anchors per user line; interpolate unanchored lines between neighbours
    line_word_indices: list[list[int]] = [[] for _ in user_lines]
    for tok_idx, (l_idx, _, _) in enumerate(user_tokens):
        line_word_indices[l_idx].append(tok_idx)

    raw_bounds: list[tuple[float | None, float | None, list[RawWord]]] = []
    for l_idx, idxs in enumerate(line_word_indices):
        anchors = [(ti, matched_asr[ti]) for ti in idxs if ti in matched_asr]
        if anchors:
            l_start = anchors[0][1].start
            l_end = anchors[-1][1].end
            r_words = [
                RawWord(
                    text=user_tokens[ti][1],
                    start=aw.start,
                    end=aw.end,
                    confidence=aw.confidence,
                )
                for ti, aw in anchors
            ]
            raw_bounds.append((l_start, max(l_start + 0.3, l_end), r_words))
        else:
            raw_bounds.append((None, None, []))

    segments: list[RawSegment] = []
    prev_end = 0.0
    total_dur = max(duration, asr_words[-1].end)
    for l_idx, (s, e, r_words) in enumerate(raw_bounds):
        if s is None or e is None:
            next_start = total_dur
            missing_run = 1
            for k in range(l_idx + 1, len(raw_bounds)):
                if raw_bounds[k][0] is not None:
                    next_start = float(raw_bounds[k][0])  # type: ignore[arg-type]
                    break
                missing_run += 1
            step = max(0.4, (next_start - prev_end) / max(1, missing_run))
            s = prev_end
            e = min(total_dur, s + step)
        else:
            s = max(prev_end, s)
            e = max(s + 0.25, e)
        segments.append(
            RawSegment(
                text=user_lines[l_idx],
                start=round(s, 4),
                end=round(e, 4),
                words=r_words,
            )
        )
        prev_end = e
    return segments


def realign_selected_lines(
    audio_wav: Path,
    doc: LyricsDocument,
    line_ids: set[str],
    *,
    aligner: CacheAwareForcedAligner,
    envelope: EnergyEnvelope | None,
    duration: float,
) -> tuple[LyricsDocument, list[str]]:
    """Re-align only requested lines within [start-0.5s, end+0.5s] against stored audio."""
    warnings: list[str] = []
    updated_lines: list[LyricLine] = []

    with TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for line in doc.lines:
            if line_ids and line.id not in line_ids:
                updated_lines.append(line)
                continue

            win_start = max(0.0, line.start - 0.5)
            win_end = min(duration, line.end + 0.5)
            if win_end - win_start < 0.2:
                updated_lines.append(line.model_copy(update={"needs_realign": False}))
                continue

            slice_path, offset = slice_wav_window(
                audio_wav, tmp_dir / f"{line.id}.wav", win_start, win_end
            )
            rel_seg = RawSegment(
                text=line.text,
                start=max(0.0, line.start - offset),
                end=max(0.1, line.end - offset),
                words=[],
            )
            fake_res = TranscriptionResult(
                language=doc.language,
                segments=[rel_seg],
                backend_name="realign",
                model_size="window",
            )
            aligned = aligner.align_segments(slice_path, fake_res)
            warnings.extend(aligned.warnings)

            # Shift aligned timestamps back by window offset
            shifted_segments = []
            for seg, words in aligned.segments:
                s_words = []
                for w in words:
                    from app.alignment.forced_aligner import AlignedChar, AlignedWordChars

                    s_chars = [
                        AlignedChar(
                            char=c.char,
                            start=(c.start + offset) if c.start is not None else None,
                            end=(c.end + offset) if c.end is not None else None,
                            score=c.score,
                        )
                        for c in w.chars
                    ]
                    s_words.append(
                        AlignedWordChars(
                            text=w.text,
                            start=(w.start + offset) if w.start is not None else None,
                            end=(w.end + offset) if w.end is not None else None,
                            score=w.score,
                            chars=s_chars,
                            source=w.source,
                        )
                    )
                shifted_segments.append(
                    (
                        RawSegment(
                            text=seg.text,
                            start=seg.start + offset,
                            end=seg.end + offset,
                            words=seg.words,
                        ),
                        s_words,
                    )
                )

            from app.alignment.forced_aligner import ForcedAlignmentOutput

            rebuilt, _ = build_aligned_lines(
                ForcedAlignmentOutput(
                    segments=shifted_segments,
                    align_model_used=aligned.align_model_used,
                    granularity=aligned.granularity,
                ),
                duration=duration,
                language=doc.language,
                envelope=envelope,
            )
            if rebuilt:
                new_line = rebuilt[0].model_copy(
                    update={"id": line.id, "needs_realign": False}
                )
                updated_lines.append(new_line)
            else:
                updated_lines.append(line.model_copy(update={"needs_realign": False}))

    updated_lines.sort(key=lambda l: (l.start, l.end))
    next_doc = doc.model_copy(
        update={
            "lines": updated_lines,
            "version": doc.version + 1,
            "source": "edited",
        }
    )
    # Deduplicate warnings
    unique_warnings = list(dict.fromkeys(warnings))
    return next_doc, unique_warnings
