# LYRICA Deployment & Operations Guide

## Architecture Topology
- **Frontend (`frontend/`)**: Next.js 15 (`output: "standalone"`). Deploy on Vercel or via `frontend/Dockerfile`.
- **API (`backend/Dockerfile`)**: FastAPI + Uvicorn. Handles upload validation, DB metadata, Range audio streaming, and SSE progress. Set `LYRICA_RUN_INLINE_WORKER=false` in production so HTTP workers never execute ML inference.
- **Worker (`python -m app.worker.runner`)**: Dedicated process/container executing Stages A–G. Use `backend/Dockerfile` (CPU) or `backend/Dockerfile.gpu` (NVIDIA CUDA 12.4).
- **Database**: SQLite (`sqlite+aiosqlite`) for local single-machine dev; PostgreSQL (`postgresql+asyncpg`) for production.
- **Storage**: Local volume in dev (`LYRICA_STORAGE_DIR`); shared persistent volume or S3/R2 in production.

## Pre-fetching ML Model Weights (Required Before Serving)
Jobs run with `LYRICA_WHISPERX_CACHE_ONLY=true` so slow downloads never stall live processing:

```bash
cd backend
python scripts/download_models.py --whisper small --align en hi --demucs htdemucs
```

## Local Development (No Docker)
```powershell
# Terminal 1 — Backend API + inline worker (SQLite)
cd d:\CODING\LYRICA\backend
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000

# Terminal 2 — Frontend
cd d:\CODING\LYRICA\frontend
npm run dev
```

## Local Full Stack (Docker Compose)
```bash
docker compose up --build
```
Verify readiness at `GET http://localhost:8000/api/v1/ready`.

## GPU vs CPU Expectations
- **GPU (CUDA, `large-v3` + Demucs + WhisperX)**: Best accuracy for singing; typical 4-minute song processes in ~1–3 minutes.
- **CPU (`small` int8, `beam_size=1`, Demucs auto-deferred)**: Works out of the box without a GPU; expect ~0.5–1.5× real-time for transcription (slower if Demucs vocal separation is forced).

## Security & Retention
- All uploads are validated with FFprobe (never trusting file extensions alone) and stored under randomized keys.
- `DELETE /api/v1/songs/{id}` immediately cancels running jobs and deletes stored audio, stems, and database records.
- Never deploy long-running transcription jobs inside serverless request handlers with short timeouts.
