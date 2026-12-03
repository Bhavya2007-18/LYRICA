"""Canonical LyricsDocument schemas and timestamp validation rules.

Matches 02_SYSTEM_ARCHITECTURE.md §6 and 04_AUDIO_LYRICS_PIPELINE.md §7.
All timestamps are seconds relative to media start.
"""

from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _validate_finite_non_negative(value: float, field_name: str) -> float:
    if not math.isfinite(value):
        raise ValueError(f"{field_name} must be a finite number")
    if value < 0.0:
        raise ValueError(f"{field_name} must be non-negative")
    return round(float(value), 4)


class TimedWord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=128)
    text: str = Field(max_length=256)
    start: float
    end: float
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    uncertain: bool = False
    original_text: str | None = Field(default=None, max_length=256)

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
        return self


class LyricLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=128)
    start: float
    end: float
    text: str = Field(max_length=2000)
    words: list[TimedWord] = Field(default_factory=list)
    uncertain: bool = False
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
        # Words must be ordered by start time (overlaps are permitted in singing)
        for prev, curr in zip(self.words, self.words[1:]):
            if curr.start < prev.start:
                raise ValueError(
                    f"line '{self.id}': words must be ordered by start time "
                    f"({prev.start} > {curr.start})"
                )
        return self


class LyricsDocument(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=128)
    language: str | None = Field(default=None, max_length=32)
    source: Literal["generated", "manual", "imported"] = "generated"
    lines: list[LyricLine] = Field(default_factory=list)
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
        # Lines must be ordered by start time (overlapping vocal lines are allowed)
        for prev, curr in zip(self.lines, self.lines[1:]):
            if curr.start < prev.start:
                raise ValueError(
                    f"lines must be ordered by start time ({prev.start} > {curr.start})"
                )
        return self
