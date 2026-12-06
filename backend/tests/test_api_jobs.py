"""End-to-end FastAPI tests for /api/v1 endpoints, job lifecycle, and safety."""

from __future__ import annotations

import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.conftest import FakeTranscriber, make_sine_audio


def _poll_until_terminal(client: TestClient, job_id: str, timeout: float = 10.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        resp = client.get(f"/api/v1/transcription-jobs/{job_id}")
        assert resp.status_code == 200
        body = resp.json()
        if body["status"] in ("completed", "failed", "cancelled"):
            return body
        time.sleep(0.05)
    raise AssertionError(f"Job {job_id} did not finish within {timeout}s")


def test_health_and_full_transcription_lifecycle_and_cleanup(tmp_path: Path) -> None:
    temp_jobs = tmp_path / "jobs"
    settings = Settings(
        temp_dir=temp_jobs,
        max_upload_mb=5,
        max_duration_seconds=60.0,
        enable_whisperx_alignment=False,
        run_inline_worker=False,
    )
    app = create_app(settings=settings, transcriber=FakeTranscriber())

    wav_path = make_sine_audio(tmp_path / "track.wav", duration=2.0, fmt="wav")

    with TestClient(app) as client:
        health = client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"
        assert health.json()["ffmpeg_available"] is True

        with wav_path.open("rb") as f:
            create_resp = client.post(
                "/api/v1/transcription-jobs",
                files={"file": ("my_song.wav", f, "audio/wav")},
                data={"language": "en", "vocal_isolation": "never"},
            )
        assert create_resp.status_code == 202
        job_id = create_resp.json()["job_id"]

        final_job = _poll_until_terminal(client, job_id)
        assert final_job["status"] == "completed"
        assert final_job["result_url"] == f"/api/v1/transcription-jobs/{job_id}/result"

        # Temporary uploaded audio directory must be cleaned up automatically after processing
        assert not (temp_jobs / job_id).exists()

        result_resp = client.get(final_job["result_url"])
        assert result_resp.status_code == 200
        doc = result_resp.json()
        assert doc["source"] == "generated"
        assert len(doc["lines"]) == 1
        assert len(doc["lines"][0]["words"]) == 6

        # Generate scene plans directly from returned LyricsDocument
        scenes_resp = client.post(
            "/api/v1/scene-plans",
            json={"lyrics": doc, "use_ai": False},
        )
        assert scenes_resp.status_code == 200
        scenes = scenes_resp.json()["scenes"]
        assert len(scenes) == 1

        # Validate scene plans endpoint
        val_resp = client.post("/api/v1/scene-plans/validate", json=scenes)
        assert val_resp.status_code == 200
        assert val_resp.json()["valid"] is True

        # Delete job and verify 404 thereafter
        del_resp = client.delete(f"/api/v1/transcription-jobs/{job_id}")
        assert del_resp.status_code == 200
        assert del_resp.json()["deleted"] is True
        assert client.get(f"/api/v1/transcription-jobs/{job_id}").status_code == 404


def test_corrupt_audio_fails_with_safe_error_no_path_leak(tmp_path: Path) -> None:
    temp_jobs = tmp_path / "secret_internal_dir"
    settings = Settings(temp_dir=temp_jobs)
    app = create_app(settings=settings, transcriber=FakeTranscriber())

    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/transcription-jobs",
            files={"file": ("corrupt.mp3", b"not-an-mp3-stream", "audio/mpeg")},
        )
        assert resp.status_code == 202
        job_id = resp.json()["job_id"]

        final_job = _poll_until_terminal(client, job_id)
        assert final_job["status"] == "failed"
        assert final_job["error"]["code"] == "UNSUPPORTED_OR_CORRUPT_AUDIO"
        assert "secret_internal_dir" not in final_job["error"]["message"]
        assert "Traceback" not in final_job["error"]["message"]
        assert not (temp_jobs / job_id).exists()


def test_oversized_upload_rejected_413_and_rate_limit_429(tmp_path: Path) -> None:
    settings = Settings(
        temp_dir=tmp_path / "jobs",
        max_upload_mb=1,
        rate_limit_requests=2,
        rate_limit_window_seconds=60.0,
    )
    app = create_app(settings=settings, transcriber=FakeTranscriber())

    with TestClient(app) as client:
        # Exceed 1 MB limit -> 413
        big_payload = b"\x00" * (1024 * 1024 + 64)
        resp_big = client.post(
            "/api/v1/transcription-jobs",
            files={"file": ("huge.wav", big_payload, "audio/wav")},
        )
        assert resp_big.status_code == 413

        # 2nd request hits rate limit window count (total 2 allowed)
        resp2 = client.post(
            "/api/v1/transcription-jobs",
            files={"file": ("tiny.wav", b"bad", "audio/wav")},
        )
        assert resp2.status_code == 202

        # 3rd request within window -> 429
        resp3 = client.post(
            "/api/v1/transcription-jobs",
            files={"file": ("tiny2.wav", b"bad", "audio/wav")},
        )
        assert resp3.status_code == 429


def test_lyrics_validate_endpoint(tmp_path: Path) -> None:
    app = create_app(settings=Settings(temp_dir=tmp_path / "jobs"))
    with TestClient(app) as client:
        ok = client.post(
            "/api/v1/lyrics/validate",
            json={
                "id": "manual-1",
                "source": "manual",
                "version": 2,
                "lines": [
                    {
                        "id": "l1",
                        "start": 0.0,
                        "end": 2.0,
                        "text": "hello world",
                        "words": [
                            {"id": "w1", "text": "hello", "start": 0.0, "end": 1.0},
                            {"id": "w2", "text": "world", "start": 1.0, "end": 2.0},
                        ],
                    }
                ],
            },
        )
        assert ok.status_code == 200

        bad = client.post(
            "/api/v1/lyrics/validate",
            json={
                "id": "manual-bad",
                "source": "manual",
                "lines": [{"id": "l1", "start": 5.0, "end": 2.0, "text": "invalid"}],
            },
        )
        assert bad.status_code == 422
