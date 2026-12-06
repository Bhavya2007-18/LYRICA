"""Canonical LyricsDocument (v1) and LyricsTimelineV2 schemas.

All timestamps are finite, non-negative seconds relative to original media start.
Overlapping vocals are permitted when ordered by start time.
Honesty rule: timing_source & granularity explicitly reflect measured evidence.
"""

from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

TimingSource = Literal[
    "forced_alignment_chars",
    "forced_alignment",
    "asr_word",
    "manual",
    "estimated",
]
Granularity = Literal["syllable", "word", "line"]


def _validate_finite_non_negative(value: float, field_name: str) -> float:
    if not math.isfinite(value):
        raise ValueError(f"{field_name} must be a finite number")
    if value < 0.0:
        raise ValueError(f"{field_name} must be non-negative")
    return round(float(value), 4)


class TimedPhoneme(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: str = Field(min_length=1, max_length=32)
    start: float
    end: float
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)

    @field_validator("start")
    @classmethod
    def _check_start(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "start")

    @field_validator("end")
    @classmethod
    def _check_end(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "end")

    @model_validator(mode="after")
    def _check_interval(self) -> TimedPhoneme:
        if self.start > self.end:
            raise ValueError(f"phoneme '{self.symbol}': start must be <= end")
        return self


class TimedSyllable(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=128)
    text: str = Field(min_length=1, max_length=128)
    start: float
    end: float
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    timing_source: TimingSource = "estimated"
    sustained: bool = False

    @field_validator("start")
    @classmethod
    def _check_start(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "start")

    @field_validator("end")
    @classmethod
    def _check_end(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "end")

    @model_validator(mode="after")
    def _check_interval(self) -> TimedSyllable:
        if self.start > self.end:
            raise ValueError(
                f"syllable '{self.id}': start ({self.start}) must be <= end ({self.end})"
            )
        return self


class TimedWord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=128)
    text: str = Field(max_length=256)
    start: float
    end: float
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    uncertain: bool = False
    original_text: str | None = Field(default=None, max_length=256)
    timing_source: TimingSource = "asr_word"
    syllables: list[TimedSyllable] = Field(default_factory=list)
    phonemes: list[TimedPhoneme] = Field(default_factory=list)

    @field_validator("start")
    @classmethod
    def _check_start(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "start")

    @field_validator("end")
    @classmethod
    def _check_end(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "end")

    @model_validator(mode="after")
    def _check_interval(self) -> TimedWord:
        if self.start > self.end:
            raise ValueError(
                f"word '{self.id}': start ({self.start}) must be <= end ({self.end})"
            )
        for prev, curr in zip(self.syllables, self.syllables[1:]):
            if curr.start < prev.start:
                raise ValueError(
                    f"word '{self.id}': syllables must be ordered by start time"
                )
        return self


class LyricLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=128)
    start: float
    end: float
    text: str = Field(max_length=2000)
    words: list[TimedWord] = Field(default_factory=list)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    granularity: Granularity | None = None
    uncertain: bool = False
    needs_realign: bool = False
    flags: list[str] = Field(default_factory=list)
    original_text: str | None = Field(default=None, max_length=2000)

    @field_validator("start")
    @classmethod
    def _check_start(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "start")

    @field_validator("end")
    @classmethod
    def _check_end(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "end")

    @model_validator(mode="after")
    def _check_line(self) -> LyricLine:
        if self.start > self.end:
            raise ValueError(
                f"line '{self.id}': start ({self.start}) must be <= end ({self.end})"
            )
        for prev, curr in zip(self.words, self.words[1:]):
            if curr.start < prev.start:
                raise ValueError(
                    f"line '{self.id}': words must be ordered by start time "
                    f"({prev.start} > {curr.start})"
                )
        return self


class SongSection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["instrumental", "silence", "vocal", "intro", "outro"]
    start: float
    end: float

    @field_validator("start", "end")
    @classmethod
    def _check_ts(cls, v: float) -> float:
        return _validate_finite_non_negative(v, "section_ts")

    @model_validator(mode="after")
    def _check_span(self) -> SongSection:
        if self.start > self.end:
            raise ValueError("section start must be <= end")
        return self


class LanguageInfo(BaseModel):
    model_config = ConfigDict(extra="forbid")

    primary: str | None = None
    detected: list[str] = Field(default_factory=list)
    script: str = "Latn"


class AlignmentMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")

    asr_model: str = "unknown"
    align_model: str = "none"
    separation: str = "none"
    device: str = "cpu"
    pipeline_version: str = "2.0.0"
    notes: list[str] = Field(default_factory=list)


class LyricsDocument(BaseModel):
    """Unified v1 + v2 Lyric Timeline contract (backward-compatible with v1 clients)."""

    model_config = ConfigDict(extra="forbid")

    schema_version: int = Field(default=2, ge=1, le=2)
    id: str = Field(min_length=1, max_length=128)
    song_id: str | None = Field(default=None, max_length=128)
    language: str | None = Field(default=None, max_length=32)
    language_info: LanguageInfo | None = None
    granularity: Granularity = "word"
    source: Literal["generated", "manual", "imported", "edited", "user_lyrics"] = "generated"
    lines: list[LyricLine] = Field(default_factory=list)
    sections: list[SongSection] = Field(default_factory=list)
    alignment: AlignmentMetadata | None = None
    version: int = Field(default=1, ge=1)
    duration: float | None = Field(default=None, ge=0.0)
    metadata: dict[str, str | int | float | bool] = Field(default_factory=dict)

    @field_validator("duration")
    @classmethod
    def _check_duration(cls, v: float | None) -> float | None:
        if v is None:
            return None
        return _validate_finite_non_negative(v, "duration")

    @model_validator(mode="after")
    def _check_lines_ordered(self) -> LyricsDocument:
        for prev, curr in zip(self.lines, self.lines[1:]):
            if curr.start < prev.start:
                raise ValueError(
                    f"lines must be ordered by start time ({prev.start} > {curr.start})"
                )
        return self
