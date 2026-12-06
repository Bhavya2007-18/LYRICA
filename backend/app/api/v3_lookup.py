"""Lyrics lookup & LRC/ELRC normalization endpoints for the Chrome Extension & web app."""

from __future__ import annotations

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from app.lyrics_providers.base import TrackLookupQuery, parse_synced_lrc_to_timeline
from app.lyrics_providers.resolver import LyricsResolver
from app.schemas.lyrics import LyricsDocument

router = APIRouter(prefix="/api/v1/lyrics", tags=["lyrics-lookup"])


class LyricsLookupResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    matched: bool
    cached: bool = False
    provider: str | None = None
    licensed_for_commercial: bool = False
    granularity: str | None = None
    timeline: LyricsDocument | None = None
    plain_lyrics: str | None = None
    warnings: list[str] = Field(default_factory=list)


class NormalizeLrcRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    raw_lrc: str = Field(min_length=1, max_length=100000)
    duration_s: float | None = Field(default=None, gt=0.0)
    language: str | None = Field(default=None, max_length=16)


@router.get("/lookup", response_model=LyricsLookupResponse)
async def lookup_synchronized_lyrics(
    request: Request,
    title: str = Query(min_length=1, max_length=256),
    artist: str = Query(default="", max_length=256),
    album: str | None = Query(default=None, max_length=256),
    duration: float | None = Query(default=None, gt=0.0, le=7200.0),
) -> LyricsLookupResponse:
    resolver: LyricsResolver = request.app.state.lyrics_resolver
    result = await resolver.resolve(
        TrackLookupQuery(
            title=title,
            artist=artist,
            album=album,
            duration_s=duration,
        )
    )
    return LyricsLookupResponse(
        matched=result.matched,
        cached=result.cached,
        provider=result.provider,
        licensed_for_commercial=result.licensed_for_commercial,
        granularity=result.granularity,
        timeline=result.timeline,
        plain_lyrics=result.plain_lyrics,
        warnings=result.warnings,
    )


@router.post("/normalize", response_model=LyricsDocument)
async def normalize_lrc_payload(payload: NormalizeLrcRequest) -> LyricsDocument:
    """Normalize user-supplied LRC or word-level Enhanced LRC into Timeline Schema v2."""
    return parse_synced_lrc_to_timeline(
        payload.raw_lrc,
        doc_id="user_lrc",
        provider="user_lrc",
        duration_s=payload.duration_s,
        language=payload.language,
    )
