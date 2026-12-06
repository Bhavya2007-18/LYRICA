"""LRCLIB synchronized lyrics provider adapter (for local development & prototyping).

Note: LRCLIB is a community-sourced lyrics database. For commercial Chrome Web Store
distribution, configure a licensed provider (e.g. Musixmatch / LyricFind) ahead of LRCLIB.
"""

from __future__ import annotations

import re

import httpx

from app.lyrics_providers.base import ProviderMatch, TrackLookupQuery

_CLEAN_TITLE_RE = re.compile(
    r"\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|hd|4k|audio|video\s*song|full\s*video|feat\.?[^\)\]]*)[\)\]]",
    re.I,
)
_DASH_NOISE_RE = re.compile(
    r"\s*[-|–—]\s*(?:official\s*(?:music\s*)?video|lyric\s*video|audio|topic).*$",
    re.I,
)


def clean_track_query(title: str, artist: str) -> tuple[str, str]:
    """Strip common YouTube Music suffixes (' - Topic', '(Official Video)') for cleaner matching."""
    t = _CLEAN_TITLE_RE.sub("", title or "").strip()
    t = _DASH_NOISE_RE.sub("", t).strip()
    a = re.sub(r"\s*-\s*Topic\s*$", "", artist or "", flags=re.I).strip()
    # YouTube Music byline often joins "Artist • Album • Year"
    if "•" in a:
        a = a.split("•", 1)[0].strip()
    return t or title.strip(), a or artist.strip()


class LrcLibProvider:
    name = "lrclib"
    licensed_for_commercial = False

    def __init__(self, *, timeout_seconds: float = 8.0) -> None:
        self._timeout = timeout_seconds

    async def lookup(self, query: TrackLookupQuery) -> ProviderMatch | None:
        title, artist = clean_track_query(query.title, query.artist)
        if not title:
            return None

        headers = {"User-Agent": "LYRICA/2.0 (https://github.com/lyrica)"}
        async with httpx.AsyncClient(timeout=self._timeout, headers=headers) as client:
            # 1. Try exact metadata match first when artist + duration are available
            if artist:
                params: dict[str, str | int] = {
                    "track_name": title,
                    "artist_name": artist,
                }
                if query.album:
                    params["album_name"] = query.album
                if query.duration_s and query.duration_s > 0:
                    params["duration"] = int(round(query.duration_s))

                try:
                    resp = await client.get("https://lrclib.net/api/get", params=params)
                    if resp.status_code == 200:
                        data = resp.json()
                        if data.get("syncedLyrics") or data.get("plainLyrics"):
                            return ProviderMatch(
                                provider=self.name,
                                licensed_for_commercial=self.licensed_for_commercial,
                                synced_lrc=data.get("syncedLyrics"),
                                plain_lyrics=data.get("plainLyrics"),
                                duration_s=data.get("duration"),
                            )
                except Exception:
                    pass

            # 2. Fallback to search query and pick best duration-matching synced candidate
            search_q = f"{title} {artist}".strip()
            try:
                resp = await client.get(
                    "https://lrclib.net/api/search", params={"q": search_q}
                )
                if resp.status_code != 200:
                    return None
                items = resp.json()
                if not isinstance(items, list) or not items:
                    return None
            except Exception:
                return None

            best = _pick_best_candidate(items, query.duration_s)
            if best is None:
                return None
            return ProviderMatch(
                provider=self.name,
                licensed_for_commercial=self.licensed_for_commercial,
                synced_lrc=best.get("syncedLyrics"),
                plain_lyrics=best.get("plainLyrics"),
                duration_s=best.get("duration"),
            )


def _pick_best_candidate(items: list[dict], duration_s: float | None) -> dict | None:
    synced = [it for it in items if it.get("syncedLyrics")]
    pool = synced if synced else [it for it in items if it.get("plainLyrics")]
    if not pool:
        return None
    if duration_s and duration_s > 0:
        # Prefer candidates within ±6s of target duration
        pool.sort(
            key=lambda it: abs(float(it.get("duration") or duration_s) - duration_s)
        )
        best = pool[0]
        if synced and abs(float(best.get("duration") or duration_s) - duration_s) <= 10.0:
            return best
    return pool[0]
