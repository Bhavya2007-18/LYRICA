"""Unit tests for canonical LyricsDocument validation, alignment, and quality checks."""

from __future__ import annotations

import math

import pytest
from pydantic import ValidationError

from app.alignment.aligner import build_lyrics_document, estimate_proportional_words
from app.schemas.lyrics import LyricLine, LyricsDocument, TimedWord
from app.transcription.engine import (
    RawSegment,
    RawWord,
    TranscriptionResult,
    evaluate_transcript_quality,
)
from eval.benchmark_languages import compute_timing_mae, compute_wer


def test_timed_word_rejects_invalid_timestamps() -> None:
    with pytest.raises(ValidationError):
        TimedWord(id="w1", text="hello", start=-0.5, end=1.0)
    with pytest.raises(ValidationError):
        TimedWord(id="w1", text="hello", start=2.0, end=1.5)
    with pytest.raises(ValidationError):
        TimedWord(id="w1", text="hello", start=math.nan, end=1.0)
    with pytest.raises(ValidationError):
        TimedWord(id="w1", text="hello", start=0.0, end=math.inf)


def test_overlapping_words_and_lines_allowed_when_ordered_by_start() -> None:
    line1 = LyricLine(
        id="l1",
        start=0.0,
        end=2.5,
        text="hold on",
        words=[
            TimedWord(id="w1", text="hold", start=0.0, end=1.5),
            TimedWord(id="w2", text="on", start=1.2, end=2.5),  # overlap OK
        ],
    )
    line2 = LyricLine(
        id="l2",
        start=2.0,  # overlaps line1 end, start is ordered -> OK
        end=4.0,
        text="forever",
        words=[TimedWord(id="w3", text="forever", start=2.0, end=4.0)],
    )
    doc = LyricsDocument(id="doc-1", source="manual", lines=[line1, line2])
    assert len(doc.lines) == 2


def test_unordered_words_or_lines_rejected() -> None:
    with pytest.raises(ValidationError):
        LyricLine(
            id="l1",
            start=0.0,
            end=3.0,
            text="out of order",
            words=[
                TimedWord(id="w1", text="second", start=1.5, end=2.0),
                TimedWord(id="w2", text="first", start=0.5, end=1.0),
            ],
        )

    with pytest.raises(ValidationError):
        LyricsDocument(
            id="doc-bad",
            lines=[
                LyricLine(id="l2", start=5.0, end=6.0, text="later"),
                LyricLine(id="l1", start=1.0, end=2.0, text="earlier"),
            ],
        )


def test_build_lyrics_document_clamps_sorts_and_falls_back_proportionally() -> None:
    raw = TranscriptionResult(
        language="hi",
        backend_name="faster_whisper",
        model_size="small",
        segments=[
            RawSegment(text="Second line here", start=4.0, end=8.5, words=[]),
            RawSegment(
                text="First line",
                start=-1.0,
                end=2.0,
                words=[
                    RawWord("line", 1.0, 2.0, 0.4),
                    RawWord("First", -0.5, 0.9, 0.9),
                ],
            ),
        ],
    )
    doc = build_lyrics_document("doc-norm", raw, duration=6.0, low_confidence_threshold=0.55)
    assert len(doc.lines) == 2
    assert doc.lines[0].start == 0.0
    assert doc.lines[0].words[0].text == "First"
    assert doc.lines[0].words[1].uncertain is True  # confidence 0.4 < 0.55
    assert doc.lines[1].end == 6.0  # clamped to track duration
    assert len(doc.lines[1].words) == 3  # proportional fallback
    assert all(w.uncertain for w in doc.lines[1].words)


def test_estimate_proportional_words_spans_line() -> None:
    words = estimate_proportional_words("moonlight shadows", 2.0, 4.0, line_index=1)
    assert len(words) == 2
    assert words[0].start == 2.0
    assert words[-1].end == 4.0


def test_evaluate_transcript_quality_detects_hallucination_and_low_confidence() -> None:
    hallucinated = TranscriptionResult(
        language="en",
        backend_name="test",
        model_size="small",
        segments=[
            RawSegment(
                text="thank you thank you thank you thank you thank you thank you",
                start=0.0,
                end=5.0,
                confidence=0.8,
            )
        ],
    )
    q = evaluate_transcript_quality(hallucinated)
    assert q.is_low_quality is True
    assert any("repetitive_hallucination" in r for r in q.reasons)


def test_eval_metrics_wer_and_timing_mae() -> None:
    assert compute_wer("roses bloom at night", "roses bloom at night") == 0.0
    assert compute_wer("roses bloom at night", "roses fade at night") == 0.25
    mae = compute_timing_mae(
        [{"text": "roses", "start": 1.0}, {"text": "bloom", "start": 2.0}],
        [("roses", 1.1, 1.5), ("bloom", 1.8, 2.4)],
    )
    assert mae == 0.15
