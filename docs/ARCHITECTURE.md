# LYRICA v2 Architecture & Contract Reference

## Overview
LYRICA v2 separates HTTP request handling, heavy ML audio processing, and real-time browser synchronization into decoupled, swappable layers:

1. **API Process (`backend/app/main.py`, `backend/app/api/v2_songs.py`)**: Validates uploads, persists metadata in SQLAlchemy (SQLite local / PostgreSQL production), stores untouched original audio in `StorageBackend` (local disk / S3-compatible), enqueues jobs, and streams live progress via SSE (`/api/v1/songs/{id}/events`). Never executes heavy ML models inside HTTP request handlers.
2. **Worker Process (`backend/app/worker/runner.py`)**: Claims durable jobs from the database queue, executes Stages A–G (`backend/app/pipeline/orchestrator.py`), updates stage-weighted progress, checks cooperative cancellation flags, and writes versioned `LyricsTimelineV2` records.
3. **Two-Stage Recognition & Alignment**:
   - **Stage 1 (Singing-Aware Recognition)**: Energy/vocal-activity envelope → optional Demucs vocal isolation → `faster-whisper` with `vad_filter=False`, `condition_on_previous_text=False`, multi-window language voting, and Stage D refinement (low-confidence/repetition/hallucination re-recognition & chorus cross-check).
   - **Stage 2 (Forced Alignment & Syllables)**: Cache-aware (`model_cache_only=True`) WhisperX character-level alignment against vocals with per-segment script routing (Devanagari vs Latin) → language-aware syllabification (English phonetic rules, Hindi Devanagari akshara, Romanized Hindi vowel nuclei) → character-span boundary mapping & sustained-note energy extension.
4. **Frontend Sync Engine (`frontend/src/lyrics/timeline/`)**: Flattened `Float64Array` timeline + O(log n) `TimelineCursor.at(t)` + seek-safe `LyricEventDispatcher` driven purely by `PlaybackController` media time (with output latency calibration).
5. **Type Garden Typography Engine (`frontend/src/engine/typeGarden/`)**: Original Canvas 2D generative typography system (`opentype.js` glyph outline sampling + seeded cubic-Bézier stems, leaves, buds, and roses sprouting from letterform anchors) scaled by syllable duration with line-end stem-cut and line-exit wither transitions.

## Frozen Data Contract: Lyric Timeline Schema v2
- Every timing item carries an explicit `timing_source`:
  - `forced_alignment_chars` — derived from CTC character alignments
  - `forced_alignment` — derived from word-level forced alignment
  - `asr_word` — approximate word timestamps from ASR
  - `manual` — user-edited boundary
  - `estimated` — interpolated fallback when alignment evidence is missing (never presented as exact)
- `granularity` reports the finest reliable resolution (`syllable` | `word` | `line`).
- `phonemes` remains empty unless true phoneme alignment is enabled.
