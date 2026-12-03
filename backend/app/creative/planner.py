"""Declarative ScenePlan generator, strict validator, and optional LLM client.

AI outputs are treated as untrusted input and validated before returning.
Failures always degrade gracefully to deterministic botanical scene plans
(02_SYSTEM_ARCHITECTURE.md §6/§10, 03_VISUALIZER_ENGINE_SPEC.md §6).
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

import httpx
from pydantic import ValidationError

from app.config import Settings
from app.schemas.lyrics import LyricLine, LyricsDocument
from app.schemas.scenes import (
    ALLOWED_ANCHORS,
    ALLOWED_ANIMATIONS,
    ALLOWED_ASSETS,
    ALLOWED_COMPOSITIONS,
    ALLOWED_MOODS,
    ALLOWED_TRANSITIONS,
    MAX_SCENES_PER_PLAN,
    SceneElement,
    ScenePlan,
    ScenePlanResponse,
    ScenePlanValidationResult,
    TypographyConfig,
)

# Simple multilingual (EN + Hindi/Hinglish) mood cue map for deterministic planning
_MOOD_KEYWORDS: dict[str, tuple[str, ...]] = {
    "romantic": (
        "love", "heart", "rose", "kiss", "forever", "darling", "pyar", "ishq",
        "dil", "mohabbat", "jaan", "sanam", "tera", "mera",
    ),
    "melancholic": (
        "tears", "rain", "goodbye", "alone", "fade", "broken", "miss", "dard",
        "tanhai", "aansu", "yaad", "judai", "alvida",
    ),
    "nocturnal": (
        "night", "moon", "stars", "shadow", "midnight", "dark", "raat", "chand",
        "sitare", "andhera", "khwab",
    ),
    "hopeful": (
        "light", "dawn", "morning", "shine", "rise", "bloom", "subah", "roshni",
        "umeed", "nayi",
    ),
    "dramatic": (
        "fire", "storm", "thunder", "burn", "crash", "aag", "toofan", "junoon",
    ),
    "serene": (
        "breathe", "still", "quiet", "breeze", "river", "sukoon", "hawa", "shant",
    ),
}

_MOOD_PRESETS: dict[str, dict[str, Any]] = {
    "romantic": {
        "composition": "centered-editorial",
        "reveal": "word-by-word",
        "fontFamily": "serif-display",
        "primary_asset": "flower.rose.red",
        "primary_anim": "bloom",
        "secondary_asset": "leaf.botanical.bluegreen",
        "secondary_anim": "leaf-unfold",
        "particles": "particles.petals",
        "particle_density": 18.0,
        "particle_speed": 0.3,
        "transition": "cinematic-dissolve",
    },
    "melancholic": {
        "composition": "asymmetric-left",
        "reveal": "line-fade",
        "fontFamily": "serif-italic",
        "primary_asset": "flower.rose.crimson",
        "primary_anim": "gentle-float",
        "secondary_asset": "vine.organic.left",
        "secondary_anim": "vine-growth",
        "particles": "particles.petals",
        "particle_density": 12.0,
        "particle_speed": 0.2,
        "transition": "soft-dissolve",
    },
    "nocturnal": {
        "composition": "minimal-dark",
        "reveal": "character-by-character",
        "fontFamily": "serif-display",
        "primary_asset": "vine.organic.right",
        "primary_anim": "vine-growth",
        "secondary_asset": "leaf.botanical.bluegreen",
        "secondary_anim": "gentle-float",
        "particles": "particles.pollen",
        "particle_density": 14.0,
        "particle_speed": 0.22,
        "transition": "layered-fade",
    },
    "hopeful": {
        "composition": "split-botanical",
        "reveal": "word-by-word",
        "fontFamily": "serif-editorial",
        "primary_asset": "flower.bud.red",
        "primary_anim": "bloom",
        "secondary_asset": "leaf.botanical.emerald",
        "secondary_anim": "leaf-unfold",
        "particles": "particles.pollen",
        "particle_density": 20.0,
        "particle_speed": 0.35,
        "transition": "crossfade",
    },
    "dramatic": {
        "composition": "asymmetric-right",
        "reveal": "word-by-word",
        "fontFamily": "serif-display",
        "primary_asset": "flower.rose.crimson",
        "primary_anim": "fade-scale",
        "secondary_asset": "vine.organic.left",
        "secondary_anim": "rotation-parallax",
        "particles": "particles.embers",
        "particle_density": 24.0,
        "particle_speed": 0.55,
        "transition": "cinematic-dissolve",
    },
    "serene": {
        "composition": "centered-editorial",
        "reveal": "line-slide",
        "fontFamily": "serif-editorial",
        "primary_asset": "leaf.botanical.bluegreen",
        "primary_anim": "gentle-float",
        "secondary_asset": "flower.bud.red",
        "secondary_anim": "fade-scale",
        "particles": "particles.petals",
        "particle_density": 10.0,
        "particle_speed": 0.18,
        "transition": "soft-dissolve",
    },
    "intimate": {
        "composition": "centered-editorial",
        "reveal": "character-by-character",
        "fontFamily": "serif-italic",
        "primary_asset": "flower.rose.red",
        "primary_anim": "bloom",
        "secondary_asset": "leaf.botanical.bluegreen",
        "secondary_anim": "leaf-unfold",
        "particles": "particles.petals",
        "particle_density": 14.0,
        "particle_speed": 0.25,
        "transition": "cinematic-dissolve",
    },
}

_UNSAFE_PATTERN = re.compile(r"<\s*script|javascript:|onerror\s*=|onload\s*=", re.I)


def _deterministic_seed(key: str) -> float:
    digest = hashlib.sha256(key.encode("utf-8")).digest()
    return float(int.from_bytes(digest[:4], "big") % 999_999)


def _infer_mood(text: str, preferred_mood: str | None = None) -> str:
    if preferred_mood and preferred_mood in _MOOD_PRESETS:
        return preferred_mood
    tokens = set(re.findall(r"[a-zA-Z]+", text.lower()))
    best_mood = "romantic"
    best_hits = 0
    for mood, words in _MOOD_KEYWORDS.items():
        hits = sum(1 for w in words if w in tokens)
        if hits > best_hits:
            best_hits = hits
            best_mood = mood
    return best_mood


def _group_lines_into_windows(
    lines: list[LyricLine],
    *,
    max_lines_per_scene: int = 3,
    gap_break_seconds: float = 3.5,
) -> list[list[LyricLine]]:
    if not lines:
        return []
    groups: list[list[LyricLine]] = [[lines[0]]]
    for line in lines[1:]:
        current = groups[-1]
        gap = line.start - current[-1].end
        if len(current) >= max_lines_per_scene or gap >= gap_break_seconds:
            groups.append([line])
        else:
            current.append(line)
    return groups


def generate_deterministic_scene_plans(
    lyrics: LyricsDocument,
    *,
    preferred_mood: str | None = None,
) -> list[ScenePlan]:
    """Deterministically map a LyricsDocument into cohesive botanical ScenePlans."""
    groups = _group_lines_into_windows(lyrics.lines)
    if not groups:
        end_time = lyrics.duration if (lyrics.duration and lyrics.duration > 0) else 10.0
        mood = preferred_mood if preferred_mood in _MOOD_PRESETS else "intimate"
        preset = _MOOD_PRESETS[mood]
        return [
            ScenePlan(
                id="scene-001",
                start=0.0,
                end=round(max(1.0, end_time), 4),
                mood=mood,
                composition=preset["composition"],
                typography=TypographyConfig(
                    fontFamily=preset["fontFamily"],
                    reveal=preset["reveal"],
                    alignment="center",
                ),
                elements=[
                    SceneElement(
                        id="botanical-01",
                        asset=preset["primary_asset"],
                        role="illustration",
                        animation=preset["primary_anim"],
                        anchor="right-of-text",
                        parameters={"scale": 0.85, "rotation": -6.0},
                    ),
                    SceneElement(
                        id="particles-01",
                        asset=preset["particles"],
                        role="particle",
                        animation="slow-drift",
                        anchor="background",
                        parameters={
                            "density": preset["particle_density"],
                            "speed": preset["particle_speed"],
                            "seed": _deterministic_seed(f"{lyrics.id}:0"),
                        },
                    ),
                ],
                transition=preset["transition"],
            )
        ]

    scenes: list[ScenePlan] = []
    compositions = ("centered-editorial", "split-botanical", "asymmetric-left", "asymmetric-right")

    for idx, group in enumerate(groups[:MAX_SCENES_PER_PLAN], start=1):
        start = group[0].start
        end = max(group[-1].end, start + 1.5)
        combined_text = " ".join(line.text for line in group)
        mood = _infer_mood(combined_text, preferred_mood=preferred_mood)
        preset = _MOOD_PRESETS[mood]
        composition = (
            preset["composition"] if idx % 2 == 1 else compositions[idx % len(compositions)]
        )
        alignment = "left" if composition == "asymmetric-left" else (
            "right" if composition == "asymmetric-right" else "center"
        )
        primary_anchor = "right-of-text" if idx % 2 == 1 else "left-of-text"
        secondary_anchor = "left-of-text" if primary_anchor == "right-of-text" else "above-text"
        seed = _deterministic_seed(f"{lyrics.id}:{idx}:{start}")

        scenes.append(
            ScenePlan(
                id=f"scene-{idx:03d}",
                start=round(start, 4),
                end=round(end, 4),
                mood=mood,
                composition=composition,
                typography=TypographyConfig(
                    fontFamily=preset["fontFamily"],
                    reveal=preset["reveal"],
                    alignment=alignment,
                ),
                elements=[
                    SceneElement(
                        id=f"primary-{idx:03d}",
                        asset=preset["primary_asset"],
                        role="illustration",
                        animation=preset["primary_anim"],
                        anchor=primary_anchor,
                        parameters={
                            "scale": 0.85,
                            "rotation": -8.0 if idx % 2 == 1 else 7.0,
                            "opacity": 0.92,
                        },
                    ),
                    SceneElement(
                        id=f"secondary-{idx:03d}",
                        asset=preset["secondary_asset"],
                        role="illustration",
                        animation=preset["secondary_anim"],
                        anchor=secondary_anchor,
                        parameters={
                            "scale": 0.72,
                            "rotation": 10.0 if idx % 2 == 1 else -10.0,
                            "opacity": 0.8,
                        },
                    ),
                    SceneElement(
                        id=f"particles-{idx:03d}",
                        asset=preset["particles"],
                        role="particle",
                        animation="slow-drift",
                        anchor="background",
                        parameters={
                            "density": preset["particle_density"],
                            "speed": preset["particle_speed"],
                            "seed": seed,
                        },
                    ),
                ],
                transition=preset["transition"],
            )
        )

    return scenes


def validate_scene_plans(raw_plans: Any) -> ScenePlanValidationResult:
    """Strictly validate untrusted/AI-generated ScenePlan payloads."""
    if not isinstance(raw_plans, list):
        return ScenePlanValidationResult(
            valid=False, errors=["Scene plan payload must be a JSON array."]
        )
    if len(raw_plans) == 0:
        return ScenePlanValidationResult(
            valid=False, errors=["Scene plan array must contain at least one scene."]
        )
    if len(raw_plans) > MAX_SCENES_PER_PLAN:
        return ScenePlanValidationResult(
            valid=False,
            errors=[f"Scene count ({len(raw_plans)}) exceeds limit ({MAX_SCENES_PER_PLAN})."],
        )

    # Reject any serialized script/JS injection strings anywhere in payload
    serialized = json.dumps(raw_plans, ensure_ascii=False)
    if _UNSAFE_PATTERN.search(serialized):
        return ScenePlanValidationResult(
            valid=False,
            errors=["Scene plan contains disallowed executable or script content."],
        )

    validated: list[ScenePlan] = []
    errors: list[str] = []
    seen_ids: set[str] = set()

    for idx, item in enumerate(raw_plans):
        try:
            scene = ScenePlan.model_validate(item)
        except ValidationError as exc:
            for err in exc.errors():
                loc = ".".join(str(part) for part in err.get("loc", ()))
                errors.append(f"scene[{idx}].{loc}: {err.get('msg')}")
            continue

        if scene.id in seen_ids:
            errors.append(f"scene[{idx}]: duplicate scene id '{scene.id}'")
            continue
        seen_ids.add(scene.id)
        validated.append(scene)

    if errors:
        return ScenePlanValidationResult(valid=False, scenes=[], errors=errors)

    validated.sort(key=lambda s: (s.start, s.end))
    return ScenePlanValidationResult(valid=True, scenes=validated, errors=[])


async def _call_creative_llm(
    lyrics: LyricsDocument,
    settings: Settings,
    *,
    preferred_mood: str | None = None,
) -> list[dict[str, Any]]:
    """Call an OpenAI-compatible chat completions API for structured JSON scene plans."""
    system_prompt = (
        "You are a creative director for a 2D botanical lyric visualizer. "
        "Return ONLY a JSON object with a single key 'scenes' containing an array of ScenePlan objects. "
        f"Allowed moods: {sorted(ALLOWED_MOODS)}. "
        f"Allowed compositions: {sorted(ALLOWED_COMPOSITIONS)}. "
        f"Allowed transitions: {sorted(ALLOWED_TRANSITIONS)}. "
        f"Allowed assets: {sorted(ALLOWED_ASSETS)}. "
        f"Allowed animations: {sorted(ALLOWED_ANIMATIONS)}. "
        f"Allowed anchors: {sorted(ALLOWED_ANCHORS)}. "
        "Never include HTML, JavaScript, or unknown fields."
    )
    compact_lines = [
        {"start": line.start, "end": line.end, "text": line.text}
        for line in lyrics.lines[:100]
    ]
    user_payload = {
        "language": lyrics.language,
        "preferred_mood": preferred_mood,
        "lines": compact_lines,
    }
    headers = {
        "Authorization": f"Bearer {settings.creative_llm_api_key}",
        "Content-Type": "application/json",
    }
    body = {
        "model": settings.creative_llm_model,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False)},
        ],
    }
    async with httpx.AsyncClient(timeout=settings.creative_llm_timeout_seconds) as client:
        resp = await client.post(settings.creative_llm_api_url, headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()

    content = data["choices"][0]["message"]["content"]
    parsed = json.loads(content)
    scenes = parsed.get("scenes") if isinstance(parsed, dict) else parsed
    if not isinstance(scenes, list):
        raise ValueError("LLM response did not contain a scenes array")
    return scenes


async def generate_scene_plans(
    lyrics: LyricsDocument,
    settings: Settings,
    *,
    use_ai: bool = False,
    preferred_mood: str | None = None,
) -> ScenePlanResponse:
    """Generate validated scene plans, falling back deterministically if AI fails."""
    if not use_ai:
        return ScenePlanResponse(
            source="deterministic",
            scenes=generate_deterministic_scene_plans(
                lyrics, preferred_mood=preferred_mood
            ),
        )

    if not (
        settings.creative_llm_api_url
        and settings.creative_llm_api_key
        and settings.creative_llm_model
    ):
        return ScenePlanResponse(
            source="ai-with-fallback",
            scenes=generate_deterministic_scene_plans(
                lyrics, preferred_mood=preferred_mood
            ),
            warnings=["AI creative direction is not configured; used deterministic scenes."],
        )

    try:
        raw_scenes = await _call_creative_llm(
            lyrics, settings, preferred_mood=preferred_mood
        )
        validation = validate_scene_plans(raw_scenes)
        if validation.valid and validation.scenes:
            return ScenePlanResponse(source="ai", scenes=validation.scenes)
        return ScenePlanResponse(
            source="ai-with-fallback",
            scenes=generate_deterministic_scene_plans(
                lyrics, preferred_mood=preferred_mood
            ),
            warnings=[
                "AI scene plan failed schema validation; used deterministic fallback."
            ],
        )
    except Exception:
        return ScenePlanResponse(
            source="ai-with-fallback",
            scenes=generate_deterministic_scene_plans(
                lyrics, preferred_mood=preferred_mood
            ),
            warnings=["AI creative direction request failed; used deterministic fallback."],
        )
