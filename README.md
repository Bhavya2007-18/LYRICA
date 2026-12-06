# LYRICA — Music-Synchronized Lyric Visualizer

Browser-based Bring Your Own Music (BYOM) experience that transforms user-uploaded audio into expressive, synchronized visual lyric compositions.

## Repository Layout

- `01_PROJECT_BRIEF.md` – `06_DEVELOPMENT_PLAN.md`: Architecture, visualizer engine spec, audio/lyrics pipeline spec, execution rules, and phased development plan.
- `backend/`: Python 3.12 + FastAPI audio-processing, transcription, alignment, creative scene planning, and synchronized lyrics lookup service.
- `frontend/`: Next.js 15 + React 19 + TypeScript BYOM studio and Type Garden visualizer.
- `extension/`: Chrome Manifest V3 Side Panel extension for YouTube Music sharing the Type Garden & synchronization engine directly from `frontend/src/`.

## Chrome Extension (YouTube Music Companion)

```bash
cd extension
npm install
npm run build    # outputs unpacked extension to extension/dist/
```

Load in Chrome: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `d:\CODING\LYRICA\extension\dist`. Then open [YouTube Music](https://music.youtube.com), play a song, and click the LYRICA toolbar icon to open the Side Panel.

## Frontend Setup & Commands

```bash
cd frontend
npm install
npm run dev      # http://localhost:3000
npm test         # Vitest engine & contract suite
npm run build    # Production Next.js build
```

## Backend Setup (Python 3.12 + uv)

```bash
cd backend
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
```

Optional ML extras (transcription, word alignment, vocal separation):

```bash
uv pip install --python .venv/Scripts/python.exe -e ".[ml]"
```

## Running the Backend

```bash
cd backend
.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
```

## Running Backend Tests

```bash
cd backend
.venv/Scripts/python.exe -m pytest -v
```

## API Overview (`/api/v1`)

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Service health, FFmpeg & ML adapter availability, configured limits |
| `POST` | `/api/v1/transcription-jobs` | Upload audio (MP3/WAV/FLAC/M4A) and create a transcription/alignment job |
| `GET` | `/api/v1/transcription-jobs/{jobId}` | Poll job state (`queued`, `processing`, `completed`, `failed`, `cancelled`) |
| `GET` | `/api/v1/transcription-jobs/{jobId}/result` | Fetch validated `LyricsDocument` JSON |
| `DELETE` | `/api/v1/transcription-jobs/{jobId}` | Cancel active job and delete temporary audio and job data |
| `POST` | `/api/v1/scene-plans` | Generate validated `ScenePlan[]` from a `LyricsDocument` (deterministic fallback included) |
| `POST` | `/api/v1/scene-plans/validate` | Validate and sanitize untrusted/AI-generated `ScenePlan[]` |
