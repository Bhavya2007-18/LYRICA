"""LyricsResolver: DB cache + ordered LyricsProvider chain normalized to Timeline Schema v2."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from app.db.models import LyricsCacheRecord
from app.db.session import Database
from app.lyrics_providers.base import (
    LyricsProvider,
    TrackLookupQuery,
    parse_synced_lrc_to_timeline,
)
from app.lyrics_providers.lrclib import LrcLibProvider, clean_track_query
from app.schemas.lyrics import LyricsDocument


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def build_cache_key(query: TrackLookupQuery) -> str:
    title, artist = clean_track_query(query.title, query.artist)
    dur_bucket = int(round((query.duration_s or 0) / 5.0) * 5) if query.duration_s else 0
    raw = f"{title.lower().strip()}|{artist.lower().strip()}|{dur_bucket}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:40]


@dataclass
class LyricsLookupResult:
    matched: bool
    cached: bool = False
    provider: str | None = None
    licensed_for_commercial: bool = False
    granularity: str | None = None
    timeline: LyricsDocument | None = None
    plain_lyrics: str | None = None
    warnings: list[str] = field(default_factory=list)


class LyricsResolver:
    def __init__(
        self,
        db: Database,
        providers: list[LyricsProvider] | None = None,
        *,
        cache_ttl_seconds: float = 7 * 24 * 3600.0,
    ) -> None:
        self._db = db
        self._providers: list[LyricsProvider] = (
            providers if providers is not None else [LrcLibProvider()]
        )
        self._cache_ttl = cache_ttl_seconds

    async def resolve(self, query: TrackLookupQuery) -> LyricsLookupResult:
        cache_key = build_cache_key(query)
        now = _utcnow()

        # 1. Check DB cache first
        async with self._db.session_factory() as session:
            cached_row = await session.get(LyricsCacheRecord, cache_key)
            if cached_row is not None:
                exp = cached_row.expires_at
                if exp.tzinfo is None:
                    exp = exp.replace(tzinfo=timezone.utc)
                if exp > now:
                    doc = LyricsDocument.model_validate_json(cached_row.timeline_json)
                    warnings = (
                        []
                        if cached_row.licensed_for_commercial
                        else [
                            f"Lyrics served from dev provider '{cached_row.provider}'; "
                            "configure a licensed provider before commercial distribution."
                        ]
                    )
                    return LyricsLookupResult(
                        matched=True,
                        cached=True,
                        provider=cached_row.provider,
                        licensed_for_commercial=cached_row.licensed_for_commercial,
                        granularity=cached_row.granularity,
                        timeline=doc,
                        warnings=warnings,
                    )

        # 2. Query configured providers in priority order
        for provider in self._providers:
            match = await provider.lookup(query)
            if match is None:
                continue

            warnings: list[str] = []
            if not match.licensed_for_commercial:
                warnings.append(
                    f"Lyrics fetched from development provider '{match.provider}'; "
                    "commercial distribution requires a licensed lyrics provider."
                )

            if match.synced_lrc:
                doc = parse_synced_lrc_to_timeline(
                    match.synced_lrc,
                    doc_id=f"ext_{cache_key[:14]}",
                    provider=match.provider,
                    duration_s=query.duration_s or match.duration_s,
                    language=match.language,
                )
                if doc.lines:
                    async with self._db.session_factory() as session:
                        row = await session.get(LyricsCacheRecord, cache_key)
                        if row is None:
                            row = LyricsCacheRecord(
                                cache_key=cache_key,
                                title=query.title[:250],
                                artist=query.artist[:250],
                                album=query.album[:250] if query.album else None,
                                duration_s=query.duration_s or match.duration_s,
                                provider=match.provider,
                                licensed_for_commercial=match.licensed_for_commercial,
                                granularity=doc.granularity,
                                timeline_json=doc.model_dump_json(),
                                created_at=now,
                                expires_at=now + timedelta(seconds=self._cache_ttl),
                            )
                            session.add(row)
                        else:
                            row.timeline_json = doc.model_dump_json()
                            row.provider = match.provider
                            row.granularity = doc.granularity
                            row.expires_at = now + timedelta(seconds=self._cache_ttl)
                        await session.commit()

                    return LyricsLookupResult(
                        matched=True,
                        cached=False,
                        provider=match.provider,
                        licensed_for_commercial=match.licensed_for_commercial,
                        granularity=doc.granularity,
                        timeline=doc,
                        plain_lyrics=match.plain_lyrics,
                        warnings=warnings,
                    )

            if match.plain_lyrics:
                warnings.append(
                    "Only unsynchronized plain lyrics were returned; timestamps were not fabricated."
                )
                return LyricsLookupResult(
                    matched=True,
                    cached=False,
                    provider=match.provider,
                    licensed_for_commercial=match.licensed_for_commercial,
                    granularity=None,
                    timeline=None,
                    plain_lyrics=match.plain_lyrics,
                    warnings=warnings,
                )

        return LyricsLookupResult(
            matched=False,
            warnings=["No synchronized lyrics found for this track."],
        )
