"""Declarative ScenePlan schemas and strict runtime allowlists.

Matches 02_SYSTEM_ARCHITECTURE.md §6 and 03_VISUALIZER_ENGINE_SPEC.md §6-7.
All AI-generated scene plans are treated as untrusted input.
"""

from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.lyrics import LyricsDocument

ALLOWED_ASSETS: frozenset[str] = frozenset(
    {
        "flower.rose.red",
        "flower.rose.crimson",
        "flower.bud.red",
        "leaf.botanical.bluegreen",
        "leaf.botanical.emerald",
        "vine.organic.left",
        "vine.organic.right",
        "particles.petals",
        "particles.pollen",
        "particles.embers",
        "decoration.frame.minimal",
    }
)

ALLOWED_ANIMATIONS: frozenset[str] = frozenset(
    {
        "fade-scale",
        "bloom",
        "vine-growth",
        "leaf-unfold",
        "petal-drift",
        "slow-drift",
        "gentle-float",
        "rotation-parallax",
        "dissolve-exit",
    }
)

ALLOWED_ANCHORS: frozenset[str] = frozenset(
    {
        "left",
        "right",
        "left-of-text",
        "right-of-text",
        "above-text",
        "below-text",
        "around-text",
        "background",
    }
)

ALLOWED_COMPOSITIONS: frozenset[str] = frozenset(
    {
        "centered-editorial",
        "split-botanical",
        "asymmetric-left",
        "asymmetric-right",
        "minimal-dark",
    }
)

ALLOWED_TRANSITIONS: frozenset[str] = frozenset(
    {
        "crossfade",
        "soft-dissolve",
        "cinematic-dissolve",
        "layered-fade",
    }
)

ALLOWED_MOODS: frozenset[str] = frozenset(
    {
        "romantic",
        "melancholic",
        "serene",
        "dramatic",
        "hopeful",
        "nocturnal",
        "intimate",
    }
)

ALLOWED_TYPOGRAPHY_REVEALS: frozenset[str] = frozenset(
    {
        "character-by-character",
        "word-by-word",
        "line-fade",
        "line-slide",
    }
)

ALLOWED_TYPOGRAPHY_ALIGNMENTS: frozenset[str] = frozenset(
    {"left", "center", "right"}
)

ALLOWED_FONT_FAMILIES: frozenset[str] = frozenset(
    {"serif-display", "serif-editorial", "serif-italic"}
)

# Numeric bounds for element parameters to prevent DoS/rendering blowups
PARAMETER_BOUNDS: dict[str, tuple[float, float]] = {
    "scale": (0.2, 2.5),
    "rotation": (-180.0, 180.0),
    "opacity": (0.0, 1.0),
    "density": (1.0, 80.0),
    "speed": (0.05, 3.0),
    "amplitude": (0.0, 60.0),
    "phase": (0.0, 6.2832),
    "seed": (0.0, 1_000_000.0),
}

MAX_ELEMENTS_PER_SCENE = 12
MAX_SCENES_PER_PLAN = 120


class TypographyConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fontFamily: str = "serif-display"
    reveal: str = "word-by-word"
    alignment: str = "center"
    letterSpacing: float = Field(default=0.02, ge=-0.05, le=0.35)

    @field_validator("fontFamily")
    @classmethod
    def _check_font(cls, v: str) -> str:
        if v not in ALLOWED_FONT_FAMILIES:
            raise ValueError(f"unsupported fontFamily '{v}'")
        return v

    @field_validator("reveal")
    @classmethod
    def _check_reveal(cls, v: str) -> str:
        if v not in ALLOWED_TYPOGRAPHY_REVEALS:
            raise ValueError(f"unsupported reveal '{v}'")
        return v

    @field_validator("alignment")
    @classmethod
    def _check_alignment(cls, v: str) -> str:
        if v not in ALLOWED_TYPOGRAPHY_ALIGNMENTS:
            raise ValueError(f"unsupported alignment '{v}'")
        return v


class SceneElement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
    asset: str
    role: Literal["illustration", "particle", "decoration"]
    animation: str
    anchor: str
    parameters: dict[str, int | float | str | bool] = Field(default_factory=dict)

    @field_validator("asset")
    @classmethod
    def _check_asset(cls, v: str) -> str:
        if v not in ALLOWED_ASSETS:
            raise ValueError(f"asset '{v}' is not in the allowed asset registry")
        return v

    @field_validator("animation")
    @classmethod
    def _check_animation(cls, v: str) -> str:
        if v not in ALLOWED_ANIMATIONS:
            raise ValueError(f"animation '{v}' is not in the allowed primitives")
        return v

    @field_validator("anchor")
    @classmethod
    def _check_anchor(cls, v: str) -> str:
        if v not in ALLOWED_ANCHORS:
            raise ValueError(f"anchor '{v}' is not allowed")
        return v

    @field_validator("parameters")
    @classmethod
    def _check_parameters(
        cls, params: dict[str, int | float | str | bool]
    ) -> dict[str, int | float | str | bool]:
        sanitized: dict[str, int | float | str | bool] = {}
        for key, value in params.items():
            if key not in PARAMETER_BOUNDS:
                raise ValueError(f"unsupported element parameter '{key}'")
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise ValueError(f"parameter '{key}' must be numeric")
            if not math.isfinite(float(value)):
                raise ValueError(f"parameter '{key}' must be finite")
            lo, hi = PARAMETER_BOUNDS[key]
            if not (lo <= float(value) <= hi):
                raise ValueError(
                    f"parameter '{key}' ({value}) out of allowed range [{lo}, {hi}]"
                )
            sanitized[key] = float(value)
        return sanitized


class ScenePlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
    start: float
    end: float
    mood: str = "romantic"
    composition: str = "centered-editorial"
    typography: TypographyConfig = Field(default_factory=TypographyConfig)
    elements: list[SceneElement] = Field(
        default_factory=list, max_length=MAX_ELEMENTS_PER_SCENE
    )
    transition: str = "cinematic-dissolve"

    @field_validator("start", "end")
    @classmethod
    def _check_time(cls, v: float) -> float:
        if not math.isfinite(v) or v < 0.0:
            raise ValueError("scene timestamps must be finite and non-negative")
        return round(float(v), 4)

    @field_validator("mood")
    @classmethod
    def _check_mood(cls, v: str) -> str:
        if v not in ALLOWED_MOODS:
            raise ValueError(f"unsupported mood '{v}'")
        return v

    @field_validator("composition")
    @classmethod
    def _check_composition(cls, v: str) -> str:
        if v not in ALLOWED_COMPOSITIONS:
            raise ValueError(f"unsupported composition '{v}'")
        return v

    @field_validator("transition")
    @classmethod
    def _check_transition(cls, v: str) -> str:
        if v not in ALLOWED_TRANSITIONS:
            raise ValueError(f"unsupported transition '{v}'")
        return v

    @model_validator(mode="after")
    def _check_bounds(self) -> ScenePlan:
        if self.start >= self.end:
            raise ValueError(
                f"scene '{self.id}': start ({self.start}) must be < end ({self.end})"
            )
        return self


class ScenePlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lyrics: LyricsDocument
    use_ai: bool = False
    preferred_mood: str | None = None

    @field_validator("preferred_mood")
    @classmethod
    def _check_preferred_mood(cls, v: str | None) -> str | None:
        if v is not None and v not in ALLOWED_MOODS:
            raise ValueError(f"unsupported preferred_mood '{v}'")
        return v


class ScenePlanResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: Literal["deterministic", "ai", "ai-with-fallback"]
    scenes: list[ScenePlan]
    warnings: list[str] = Field(default_factory=list)


class ScenePlanValidationResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    valid: bool
    scenes: list[ScenePlan] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
