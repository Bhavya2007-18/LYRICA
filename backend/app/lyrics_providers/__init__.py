"""Swappable synchronized lyrics providers and LRC/ELRC normalization."""

from app.lyrics_providers.base import (
    LyricsProvider,
    ProviderMatch,
    TrackLookupQuery,
    parse_synced_lrc_to_timeline,
)
from app.lyrics_providers.lrclib import LrcLibProvider
from app.lyrics_providers.resolver import LyricsLookupResult, LyricsResolver

__all__ = [
    "LrcLibProvider",
    "LyricsLookupResult",
    "LyricsProvider",
    "LyricsResolver",
    "ProviderMatch",
    "TrackLookupQuery",
    "parse_synced_lrc_to_timeline",
]
