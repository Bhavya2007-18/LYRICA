"""Tests for LyricsProvider normalization, DB cache, and /api/v1/lyrics/lookup."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.lyrics_providers.base import (
    ProviderMatch,
    TrackLookupQuery,
    parse_synced_lrc_to_timeline,
)
from app.lyrics_providers.lrclib import clean_track_query
from app.main import create_app


class FakeProvider:
    name = "fake_licensed"
    licensed_for_commercial = True

    def __init__(self, match: ProviderMatch | None) -> None:
        self._match = match
        self.calls = 0

    async def lookup(self, query: TrackLookupQuery) -> ProviderMatch | None:
        self.calls += 1
        return self._match


def test_clean_track_query_strips_ytm_noise() -> None:
    title, artist = clean_track_query(
        "Yun Hi (Official Video) [HD]", "Mohit Chauhan - Topic"
    )
    assert title == "Yun Hi"
    assert artist == "Mohit Chauhan"

    t2, a2 = clean_track_query("Tum Hi Ho", "Arijit Singh • Aashiqui 2 • 2013")
    assert t2 == "Tum Hi Ho"
    assert a2 == "Arijit Singh"


def test_lrc_vs_enhanced_lrc_honest_granularity() -> None:
    # Standard line-level LRC must NEVER fabricate word timestamps
    line_doc = parse_synced_lrc_to_timeline(
        "[00:10.50] Crimson roses wake\n[00:15.20] Cobalt vines unfold",
        doc_id="t1",
        provider="lrclib",
        duration_s=30.0,
    )
    assert line_doc.granularity == "line"
    assert len(line_doc.lines) == 2
    assert line_doc.lines[0].words == []
    assert line_doc.lines[0].start == 10.5

    # Enhanced word-level LRC produces granularity="word" with real TimedWords
    word_doc = parse_synced_lrc_to_timeline(
        "[00:10.00]<00:10.00>Crimson <00:10.80>roses <00:11.60>bloom",
        doc_id="t2",
        provider="licensed",
        duration_s=30.0,
    )
    assert word_doc.granularity == "word"
    assert len(word_doc.lines[0].words) == 3
    assert word_doc.lines[0].words[1].text == "roses"
    assert word_doc.lines[0].words[1].start == 10.8


def test_lyrics_lookup_endpoint_and_db_caching(tmp_path: Path) -> None:
    provider = FakeProvider(
        ProviderMatch(
            provider="fake_licensed",
            licensed_for_commercial=True,
            synced_lrc="[00:05.00]<00:05.00>Roses <00:05.70>bloom\n[00:09.00]<00:09.00>Midnight <00:09.80>rain",
            plain_lyrics="Roses bloom\nMidnight rain",
            duration_s=180.0,
            language="en",
        )
    )
    settings = Settings(
        temp_dir=tmp_path / "jobs",
        storage_dir=tmp_path / "storage",
        database_url=f"sqlite+aiosqlite:///{(tmp_path / 'lookup.db').as_posix()}",
        run_inline_worker=False,
    )
    app = create_app(settings=settings, lyrics_providers=[provider])

    with TestClient(app) as client:
        # First lookup hits provider
        r1 = client.get(
            "/api/v1/lyrics/lookup",
            params={"title": "Roses (Official Audio)", "artist": "Artist - Topic", "duration": 180},
        )
        assert r1.status_code == 200
        b1 = r1.json()
        assert b1["matched"] is True
        assert b1["cached"] is False
        assert b1["granularity"] == "word"
        assert b1["licensed_for_commercial"] is True
        assert len(b1["timeline"]["lines"]) == 2
        assert provider.calls == 1

        # Second identical lookup served instantly from DB cache
        r2 = client.get(
            "/api/v1/lyrics/lookup",
            params={"title": "Roses", "artist": "Artist", "duration": 181},
        )
        assert r2.status_code == 200
        assert r2.json()["cached"] is True
        assert provider.calls == 1

        # Normalize endpoint works for user-pasted LRC
        n = client.post(
            "/api/v1/lyrics/normalize",
            json={"raw_lrc": "[00:01.00] Hello world", "duration_s": 20.0},
        )
        assert n.status_code == 200
        assert n.json()["granularity"] == "line"
