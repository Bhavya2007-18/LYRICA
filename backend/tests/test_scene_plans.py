"""Tests for creative direction scene planning, strict validation, and fallback."""

from __future__ import annotations

import pytest

from app.config import Settings
from app.creative.planner import (
    generate_deterministic_scene_plans,
    generate_scene_plans,
    validate_scene_plans,
)
from app.schemas.lyrics import LyricLine, LyricsDocument


def _sample_lyrics() -> LyricsDocument:
    return LyricsDocument(
        id="lyrics-1",
        language="en",
        source="manual",
        duration=24.0,
        lines=[
            LyricLine(id="l1", start=0.5, end=4.0, text="Roses and love in the moonlight"),
            LyricLine(id="l2", start=4.5, end=8.0, text="Dil aur ishq forever"),
            LyricLine(id="l3", start=13.0, end=18.0, text="Tears in the rain goodbye alone"),
        ],
    )


def test_deterministic_scene_planner_generates_valid_scenes() -> None:
    scenes = generate_deterministic_scene_plans(_sample_lyrics())
    assert len(scenes) == 2  # gap > 3.5s splits lines into 2 scenes
    assert scenes[0].mood == "romantic"
    assert scenes[1].mood == "melancholic"

    validation = validate_scene_plans([s.model_dump() for s in scenes])
    assert validation.valid is True
    assert len(validation.scenes) == 2


def test_validate_scene_plans_rejects_malicious_and_invalid_inputs() -> None:
    # Unknown asset & out-of-range particle density
    bad_asset = [
        {
            "id": "scene-1",
            "start": 0.0,
            "end": 5.0,
            "mood": "romantic",
            "composition": "centered-editorial",
            "elements": [
                {
                    "id": "el-1",
                    "asset": "unknown.evil.svg",
                    "role": "illustration",
                    "animation": "bloom",
                    "anchor": "left",
                    "parameters": {"density": 99999},
                }
            ],
        }
    ]
    res1 = validate_scene_plans(bad_asset)
    assert res1.valid is False
    assert res1.errors

    # Script injection attempt
    xss_payload = [
        {
            "id": "scene-1",
            "start": 0.0,
            "end": 5.0,
            "mood": "<script>alert(1)</script>",
            "composition": "centered-editorial",
            "elements": [],
        }
    ]
    res2 = validate_scene_plans(xss_payload)
    assert res2.valid is False
    assert any("script" in e.lower() for e in res2.errors)


@pytest.mark.asyncio
async def test_ai_creative_direction_falls_back_cleanly_when_unconfigured(tmp_path) -> None:
    settings = Settings(temp_dir=tmp_path / "jobs", creative_llm_api_url="")
    resp = await generate_scene_plans(_sample_lyrics(), settings, use_ai=True)
    assert resp.source == "ai-with-fallback"
    assert len(resp.scenes) >= 1
    assert resp.warnings
