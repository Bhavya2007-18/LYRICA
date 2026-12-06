"""LyricsProvider interface and honest LRC / Enhanced-LRC parser to Timeline Schema v2.

Honesty rules:
- Enhanced LRC `<mm:ss.xx>word` tags produce `granularity="word"` and `timing_source="forced_alignment"`.
- Standard LRC `[mm:ss.xx]line` tags produce `granularity="line"` with `words=[]`
  (NEVER fabricating word or syllable timestamps when only line timing exists).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Protocol

from app.alignment.syllabifier import detect_script
from app.schemas.lyrics import (
    AlignmentMetadata,
    Granularity,
    LanguageInfo,
    LyricLine,
    LyricsDocument,
    TimedWord,
)

_LINE_TS_RE = re.compile(r"\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]")
_WORD_TS_RE = re.compile(r"<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>\s*([^<\n]+)")


@dataclass(frozen=True)
class TrackLookupQuery:
    title: str
    artist: str
    album: str | None = None
    duration_s: float | None = None


@dataclass(frozen=True)
class ProviderMatch:
    provider: str
    licensed_for_commercial: bool
    synced_lrc: str | None
    plain_lyrics: str | None
    duration_s: float | None = None
    language: str | None = None
    attribution: str | None = None


class LyricsProvider(Protocol):
    name: str
    licensed_for_commercial: bool

    async def lookup(self, query: TrackLookupQuery) -> ProviderMatch | None: ...


def _to_seconds(m: str, s: str, frac: str | None) -> float:
    base = int(m) * 60 + int(s)
    if not frac:
        return float(base)
    return round(base + int(frac) / (10 ** len(frac)), 4)


def parse_synced_lrc_to_timeline(
    raw_lrc: str,
    *,
    doc_id: str,
    provider: str,
    duration_s: float | None = None,
    language: str | None = None,
) -> LyricsDocument:
    """Parse standard LRC or Enhanced LRC (word-level `<mm:ss.xx>`) into Timeline Schema v2."""
    raw_entries: list[tuple[float, str]] = []
    for raw_line in raw_lrc.splitlines():
        matches = list(_LINE_TS_RE.finditer(raw_line))
        if not matches:
            continue
        body = _LINE_TS_RE.sub("", raw_line).strip()
        if not body:
            continue
        for mt in matches:
            ts = _to_seconds(mt.group(1), mt.group(2), mt.group(3))
            raw_entries.append((ts, body))

    raw_entries.sort(key=lambda pair: pair[0])

    lines: list[LyricLine] = []
    has_real_words = False

    for idx, (start, body) in enumerate(raw_entries, start=1):
        next_start = (
            raw_entries[idx][0]
            if idx < len(raw_entries)
            else (
                max(start + 3.5, duration_s)
                if duration_s is not None and duration_s > start
                else start + 4.5
            )
        )
        end = round(max(start + 0.4, min(start + 12.0, next_start - 0.08)), 4)

        word_matches = list(_WORD_TS_RE.finditer(body))
        words: list[TimedWord] = []
        if word_matches:
            has_real_words = True
            clean_tokens: list[str] = []
            for wi, wm in enumerate(word_matches, start=1):
                w_start = _to_seconds(wm.group(1), wm.group(2), wm.group(3))
                w_text = wm.group(4).strip()
                if not w_text:
                    continue
                next_w_start = (
                    _to_seconds(
                        word_matches[wi].group(1),
                        word_matches[wi].group(2),
                        word_matches[wi].group(3),
                    )
                    if wi < len(word_matches)
                    else end
                )
                w_end = round(max(w_start + 0.08, next_w_start), 4)
                clean_tokens.append(w_text)
                words.append(
                    TimedWord(
                        id=f"l{idx:03d}-w{wi:03d}",
                        text=w_text,
                        start=w_start,
                        end=w_end,
                        timing_source="forced_alignment",
                    )
                )
            clean_text = " ".join(clean_tokens)
            if words:
                start = min(start, words[0].start)
                end = max(end, words[-1].end)
        else:
            clean_text = " ".join(body.split())

        if not clean_text:
            continue

        line_gran: Granularity = "word" if words else "line"
        lines.append(
            LyricLine(
                id=f"l{idx:03d}",
                start=round(start, 4),
                end=round(max(start, end), 4),
                text=clean_text,
                words=words,
                granularity=line_gran,
                original_text=clean_text,
            )
        )

    all_text = " ".join(l.text for l in lines)
    granularity: Granularity = "word" if has_real_words else "line"
    return LyricsDocument(
        schema_version=2,
        id=doc_id,
        language=language,
        language_info=LanguageInfo(
            primary=language,
            detected=[language] if language else [],
            script=detect_script(all_text),
        ),
        granularity=granularity,
        source="imported",
        lines=lines,
        alignment=AlignmentMetadata(
            asr_model="none",
            align_model=f"provider:{provider}",
            separation="none",
            device="provider",
            pipeline_version="2.0.0",
        ),
        version=1,
        duration=round(duration_s, 4) if duration_s else None,
        metadata={"provider": provider},
    )
