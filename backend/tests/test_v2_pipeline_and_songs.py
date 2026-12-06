"""Tests for LYRICA v2: syllabifiers, char-to-syllable mapping, refinement,
Needleman-Wunsch user alignment, exporters, and durable /api/v1/songs lifecycle.
"""

from __future__ import annotations

import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.alignment.forced_aligner import (
    AlignedChar,
    derive_syllables_for_word,
)
from app.alignment.syllabifier import (
    DefaultSyllabifier,
    detect_script,
    syllabify_english,
    syllabify_hindi_devanagari,
    syllabify_romanized_hindi,
)
from app.alignment.user_align import align_user_text_to_asr_anchors
from app.audio_processing.energy import (
    EnergyEnvelope,
    compute_energy_envelope,
    detect_sections,
)
from app.config import Settings
from app.main import create_app
from app.schemas.lyrics import LyricLine, LyricsDocument, TimedWord
from app.services.exporters import export_timeline
from app.transcription.engine import RawSegment, RawWord, TranscriptionResult
from app.transcription.refinement import refine_transcript
from tests.conftest import FakeTranscriber, make_sine_audio


def test_syllabifiers_english_devanagari_and_romanized() -> None:
    assert syllabify_english("forever") == ["for", "ev", "er"]
    assert syllabify_english("roses") == ["ro", "ses"]
    assert syllabify_english("midnight") == ["mid", "night"]
    assert syllabify_english("breathe") == ["breathe"]

    # Devanagari Hindi akshara + virama + inherent final schwa deletion
    assert syllabify_hindi_devanagari("गुलाब") == ["गु", "लाब"]
    assert len(syllabify_hindi_devanagari("सन्नाटे")) >= 3
    assert detect_script("Raat गुलाब") == "Deva+Latn"

    # Romanized Hindi
    assert syllabify_romanized_hindi("mohabbat") == ["mo", "hab", "bat"]
    assert syllabify_romanized_hindi("khushiyaan") == ["khu", "shi", "yaan"]


def test_char_alignment_maps_non_equal_syllables_and_extends_sustain() -> None:
    # Word "forever" where 'ev' is held much longer than 'for' and 'er'
    word_text = "forever"
    # f o r (1.0..1.2), e v (1.2..2.1), e r (2.1..2.3)
    chars = [
        AlignedChar("f", 1.00, 1.06, 0.9),
        AlignedChar("o", 1.06, 1.13, 0.9),
        AlignedChar("r", 1.13, 1.20, 0.9),
        AlignedChar("e", 1.20, 1.85, 0.95),
        AlignedChar("v", 1.85, 2.10, 0.92),
        AlignedChar("e", 2.10, 2.20, 0.88),
        AlignedChar("r", 2.20, 2.30, 0.88),
    ]
    # Sustained energy envelope staying high until 2.9s
    rms = tuple(0.8 if 1.0 <= i * 0.01 <= 2.9 else 0.02 for i in range(400))
    env = EnergyEnvelope(hop_seconds=0.01, duration_seconds=4.0, rms_values=rms)

    syls = derive_syllables_for_word(
        word_id="l1-w1",
        word_text=word_text,
        word_start=1.0,
        word_end=2.3,
        word_confidence=0.91,
        word_source="forced_alignment_chars",
        aligned_chars=chars,
        language="en",
        syllabifier=DefaultSyllabifier(),
        envelope=env,
        next_onset=3.5,
    )
    assert [s.text for s in syls] == ["for", "ev", "er"]
    assert all(s.timing_source == "forced_alignment_chars" for s in syls)
    # Verify non-equal real durations preserved (ev = 0.9s >> for = 0.2s)
    assert (syls[1].end - syls[1].start) > 3 * (syls[0].end - syls[0].start)
    # Final syllable extended into sustained energy tail
    assert syls[2].end > 2.5
    assert syls[2].sustained is True

    # Without character evidence, multi-syllable words MUST NOT fabricate fake syllables
    no_chars = derive_syllables_for_word(
        word_id="l1-w2",
        word_text="forever",
        word_start=1.0,
        word_end=2.3,
        word_confidence=0.8,
        word_source="asr_word",
        aligned_chars=[],
        language="en",
        syllabifier=DefaultSyllabifier(),
        envelope=env,
        next_onset=3.5,
    )
    assert no_chars == []


def test_refinement_filters_silence_hallucinations_and_flags_chorus_variants(tmp_path: Path) -> None:
    wav = make_sine_audio(tmp_path / "tone.wav", duration=4.0, fmt="wav")
    # Build synthetic envelope: silent 0..1.5s, loud 1.5..4.0s
    rms = tuple(0.01 if i * 0.01 < 1.5 else 0.8 for i in range(400))
    env = EnergyEnvelope(hop_seconds=0.01, duration_seconds=4.0, rms_values=rms)

    raw = TranscriptionResult(
        language="en",
        backend_name="test",
        model_size="small",
        segments=[
            RawSegment(text="Thanks for watching", start=0.1, end=1.2, confidence=0.4),
            RawSegment(text="Roses bloom in the midnight rain", start=1.6, end=2.2, confidence=0.9),
            RawSegment(text="Between verse line here", start=2.3, end=2.8, confidence=0.9),
            RawSegment(text="Roses bloom in the midnight plain", start=2.9, end=3.8, confidence=0.85),
        ],
    )
    report = refine_transcript(wav, raw, envelope=env, transcriber=None)
    assert report.dropped_hallucinations == 1
    assert len(report.result.segments) == 3
    assert 2 in report.chorus_flags


def test_needleman_wunsch_user_lyrics_anchor_alignment() -> None:
    asr_doc = LyricsDocument(
        id="asr-1",
        source="generated",
        duration=12.0,
        lines=[
            LyricLine(
                id="l1",
                start=1.0,
                end=4.0,
                text="roses bloom in night",
                words=[
                    TimedWord(id="w1", text="roses", start=1.0, end=1.8),
                    TimedWord(id="w2", text="bloom", start=1.9, end=2.5),
                    TimedWord(id="w3", text="in", start=2.6, end=2.9),
                    TimedWord(id="w4", text="night", start=3.0, end=4.0),
                ],
            ),
            LyricLine(
                id="l2",
                start=6.0,
                end=9.0,
                text="petals fall slow",
                words=[
                    TimedWord(id="w5", text="petals", start=6.0, end=7.0),
                    TimedWord(id="w6", text="fall", start=7.1, end=8.0),
                    TimedWord(id="w7", text="slow", start=8.1, end=9.0),
                ],
            ),
        ],
    )
    official = "Roses bloom in midnight\nPetals fall so slow"
    segs = align_user_text_to_asr_anchors(official, asr_doc, duration=12.0)
    assert len(segs) == 2
    assert segs[0].start == 1.0
    assert segs[1].start == 6.0


def test_exporters_all_formats() -> None:
    doc = LyricsDocument(
        schema_version=2,
        id="exp-1",
        source="generated",
        lines=[
            LyricLine(
                id="l1",
                start=1.2,
                end=3.4,
                text="Roses bloom",
                words=[
                    TimedWord(id="w1", text="Roses", start=1.2, end=2.1),
                    TimedWord(id="w2", text="bloom", start=2.2, end=3.4),
                ],
            )
        ],
    )
    for fmt, marker in [
        ("json", '"schema_version": 2'),
        ("lrc", "[00:01.20]Roses bloom"),
        ("elrc", "<00:01.20>Roses"),
        ("srt", "00:00:01,200 --> 00:00:03,400"),
        ("vtt", "WEBVTT"),
        ("ass", "{\\k90}Roses"),
    ]:
        content, _, _ = export_timeline(doc, fmt)
        assert marker in content


def test_v2_songs_durable_lifecycle_range_edit_realign_export_delete(tmp_path: Path) -> None:
    settings = Settings(
        temp_dir=tmp_path / "jobs",
        storage_dir=tmp_path / "storage",
        database_url=f"sqlite+aiosqlite:///{(tmp_path / 'test.db').as_posix()}",
        enable_whisperx_alignment=False,
        run_inline_worker=True,
        worker_poll_interval_seconds=0.05,
    )
    app = create_app(settings=settings, transcriber=FakeTranscriber())
    wav_path = make_sine_audio(tmp_path / "Mohit - Yun Hi.wav", duration=3.0, fmt="wav")
    env = compute_energy_envelope(wav_path)
    assert env.duration_seconds >= 2.8
    assert isinstance(detect_sections(env, [(0.2, 1.8)]), list)

    with TestClient(app) as client:
        # 1. Readiness probe
        ready = client.get("/api/v1/ready")
        assert ready.status_code == 200
        assert ready.json()["database"] is True
        assert ready.json()["storage"] is True

        # 2. Upload song -> creates durable Song + queued Job
        with wav_path.open("rb") as f:
            up = client.post(
                "/api/v1/songs",
                files={"file": ("Mohit - Yun Hi.wav", f, "audio/wav")},
                data={"language": "en", "vocal_isolation": "never"},
            )
        assert up.status_code == 202
        song_id = up.json()["song"]["id"]

        # 3. Poll /progress until worker reaches 'ready'
        deadline = time.time() + 10.0
        prog_body = {}
        while time.time() < deadline:
            p = client.get(f"/api/v1/songs/{song_id}/progress")
            assert p.status_code == 200
            prog_body = p.json()
            if prog_body["status"] in ("ready", "failed", "cancelled"):
                break
            time.sleep(0.05)
        assert prog_body["status"] == "ready", prog_body

        # 4. Retrieve Timeline v2 & plain transcript
        tl = client.get(f"/api/v1/songs/{song_id}/timeline")
        assert tl.status_code == 200
        doc = tl.json()
        assert doc["schema_version"] == 2
        assert doc["version"] == 1
        assert len(doc["lines"]) == 1

        tr = client.get(f"/api/v1/songs/{song_id}/transcript")
        assert tr.status_code == 200
        assert "Roses bloom" in tr.json()["text"]

        # 5. Stream original audio with HTTP Range header -> 206 Partial Content
        rng = client.get(
            f"/api/v1/songs/{song_id}/audio",
            headers={"Range": "bytes=0-127"},
        )
        assert rng.status_code == 206
        assert len(rng.content) == 128
        assert rng.headers["accept-ranges"] == "bytes"

        # 6. Edit lyrics -> creates version 2
        doc["lines"][0]["text"] = "Crimson roses bloom in midnight rain"
        doc["lines"][0]["needs_realign"] = True
        ed = client.put(
            f"/api/v1/songs/{song_id}/lyrics",
            json={"timeline": doc, "note": "Fixed opening word"},
        )
        assert ed.status_code == 200
        assert ed.json()["version"] == 2

        # 7. Partial line re-alignment -> creates version 3
        realign = client.post(
            f"/api/v1/songs/{song_id}/realign",
            json={"scope": "lines", "line_ids": [doc["lines"][0]["id"]]},
        )
        assert realign.status_code == 202
        deadline = time.time() + 10.0
        while time.time() < deadline:
            s_resp = client.get(f"/api/v1/songs/{song_id}")
            if s_resp.json()["latest_version"] >= 3:
                break
            time.sleep(0.05)
        assert client.get(f"/api/v1/songs/{song_id}").json()["latest_version"] == 3

        # 8. Align user-supplied official lyrics -> version 4
        ul = client.post(
            f"/api/v1/songs/{song_id}/align-lyrics",
            json={"text": "Crimson roses bloom\nIn the midnight rain", "language": "en"},
        )
        assert ul.status_code == 202
        deadline = time.time() + 10.0
        while time.time() < deadline:
            if client.get(f"/api/v1/songs/{song_id}").json()["latest_version"] >= 4:
                break
            time.sleep(0.05)
        assert client.get(f"/api/v1/songs/{song_id}").json()["latest_version"] == 4

        # 9. Export ASS karaoke
        exp = client.get(f"/api/v1/songs/{song_id}/export?format=ass")
        assert exp.status_code == 200
        assert "[V4+ Styles]" in exp.text

        # 10. Delete song removes DB and stored files
        dl = client.delete(f"/api/v1/songs/{song_id}")
        assert dl.status_code == 200
        assert client.get(f"/api/v1/songs/{song_id}").status_code == 404
        assert not (tmp_path / "storage" / "songs" / song_id).exists()
