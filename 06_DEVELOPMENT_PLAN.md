# Development Plan — LYRICA (Music-Synchronized Lyric Visualizer)

Synthesized from [01_PROJECT_BRIEF.md](file:///d:/CODING/LYRICA/01_PROJECT_BRIEF.md), [02_SYSTEM_ARCHITECTURE.md](file:///d:/CODING/LYRICA/02_SYSTEM_ARCHITECTURE.md), [03_VISUALIZER_ENGINE_SPEC.md](file:///d:/CODING/LYRICA/03_VISUALIZER_ENGINE_SPEC.md), [04_AUDIO_LYRICS_PIPELINE.md](file:///d:/CODING/LYRICA/04_AUDIO_LYRICS_PIPELINE.md), and [05_AI_AGENT_EXECUTION_RULES.md](file:///d:/CODING/LYRICA/05_AI_AGENT_EXECUTION_RULES.md).

---

## 1. Milestone 0 — Repository & Environment Audit (Completed)

### Repository Status
- **Existing files:** Only `.git/` and the five specification files (`01_PROJECT_BRIEF.md` – `05_AI_AGENT_EXECUTION_RULES.md`).
- **Missing baseline:** `README.md`, `.gitignore`, `frontend/`, and `backend/` do not exist yet. No application code or tests are present.

### Local Toolchain Verification
| Tool | Detected State | Plan Impact |
| :--- | :--- | :--- |
| **Node.js / npm** | `v24.18.0` / `11.16.0` (`pnpm` absent) | Use `npm` for `frontend/` package scripts and lockfile. |
| **FFmpeg** | `9.1-full_build` installed | Available for backend audio validation, decoding, and normalization. |
| **Git** | `2.55.0.windows.2` | Ready for milestone commits. |
| **Python** | `py` launcher -> `Python 3.14.3` | PyTorch, `ctranslate2` (`faster-whisper`), `WhisperX`, and `Demucs` commonly lack prebuilt wheels for Python 3.14. Provision a Python `3.11` or `3.12` virtual environment (`py -3.12` or `uv venv --python 3.12`) before Milestone 4. |

> [!WARNING]
> Per execution rules, **Milestone 1 (Standalone Visualizer Playground)** is a strict gate. Do not build the FastAPI backend, audio uploader, database, or AI layer until the standalone visualizer engine is working and verified.

---

## 2. Non-Negotiable Architecture Guardrails

1. **Engine Independence:** `frontend/src/engine/` has zero imports from React, Next.js, upload UI, or backend services.
2. **Authoritative Media Clock:** Visual state is a pure deterministic function of timestamp `t` (seconds from track start): `progress = clamp((t - t0) / (t1 - t0), 0, 1)`. Never advance lyrics or animations via independent `setInterval` timers or frame-delta accumulation (`x += 2`).
3. **Zero Per-Frame React State:** `requestAnimationFrame` runs inside the visualizer runtime and mutates SVG/DOM attributes and Canvas 2D context directly; React holds only low-frequency UI state.
4. **Single Property Ownership:** Hybrid 2D stack—SVG/DOM for crisp serif typography and addressable botanical vectors (roses, leaves, vines), Canvas 2D with object pooling for high-volume particles (drifting petals). Never animate the same property from competing systems. No 3D/Three.js.
5. **Untrusted Declarative AI Output:** Creative direction outputs ahead-of-time JSON (`ScenePlan`) validated against strict runtime schemas, asset allowlists, and numeric bounds—never per-frame AI generation or executable code.
6. **Incremental Structure & Dependency Discipline:** Create directories only as their milestone is implemented; justify every third-party package against platform built-ins.

---

## 3. Roadmap & Milestone Flow

```mermaid
flowchart TD
    M0["M0: Repo & Toolchain Audit (Done)"] --> M1["M1: Standalone Visualizer Playground (GATE)"]
    M1 --> M2["M2: Deterministic Engine & Test Suite"]
    M2 --> M3["M3: Browser Audio Player & Clock Sync"]
    M2 --> M4["M4: FastAPI Lyrics Pipeline & Editor UI"]
    M3 --> M5["M5: Full Audio + Lyrics + Scene Sync"]
    M4 --> M5
    M5 --> M6["M6: AI Creative Direction & Fallbacks"]
    M6 --> M7["M7: Polish, Privacy UX & Deployment"]
```

---

## 4. Shared Contracts (Freeze Before Parallel Work)

Define canonical schemas in `frontend/src/types/contracts.ts` (mirrored via Pydantic in `backend/app/schemas/` in M4):

- **Playback Clock Interface:** `{ currentTime: number; isPlaying: boolean; playbackRate: number; isSeeking: boolean }`
- **Lyrics Contracts:**
  - `TimedWord`: `{ id, text, start, end, confidence? }` (`0 <= start <= end`, finite seconds)
  - `LyricLine`: `{ id, start, end, text, words: TimedWord[] }`
  - `LyricsDocument`: `{ id, language?, source: "generated" | "manual" | "imported", lines: LyricLine[], version }`
- **Scene Plan Contracts:**
  - `ScenePlan`: `{ id, start, end, mood?, composition, typography, elements: SceneElement[], transition? }`
  - `SceneElement`: `{ id, asset, role: "illustration" | "particle" | "decoration", animation, anchor, parameters? }`

---

## 5. Phased Implementation Plan

### Milestone 1 — Standalone Visualizer Playground (Priority 1 Gate)
**Goal:** Prove the visual quality bar—dark stage, elegant serif typography, botanical illustrations, particle motion, and scrubbable timeline—completely standalone without audio files or backend APIs.

- **Workspace & Scaffold:**
  - Create root `.gitignore` and `README.md`.
  - Initialize Next.js + React + TypeScript (`frontend/`) with Vitest for pure engine unit tests. Configure a high-contrast editorial serif display font (e.g., Cormorant Garamond / Playfair Display via local/Next font preload).
- **Engine Implementation Sequence (`frontend/src/engine/`):**
  1. `core/`: Timeline clock interface (`VirtualClock` for standalone mode), normalized progress/clamping math, seeded PRNG.
  2. `rendering/`: Fullscreen dark stage container, SVG layer + Canvas 2D layer coordinator, viewport `ResizeObserver`, single `requestAnimationFrame` loop.
  3. `typography/`: Text metric caching (recomputed only on text/font/viewport change), responsive line wrapping, progressive character and word reveal, line fade/slide.
  4. `assets/`: Botanical SVG asset registry (`public/assets/flowers/`, `leaves/`, `illustrations/`) with normalized viewBoxes and named anchor points (`flower.rose.red`, `leaf.botanical.bluegreen`, `vine.organic`).
  5. `motion/`: Pure easing library and deterministic evaluators (`bloom`, `leaf-unfold`, `gentle-float`, `fade-scale`, `slow-drift`).
  6. `timeline/`: Map arbitrary timestamp `t` (with adjustable playback speed) to active text reveals and element transforms; support play, pause, restart, and timeline scrubbing.
  7. `composition/`: Initial layout strategies (`centered-editorial`, `split-botanical`) enforcing safe margins, anchor placement (`left`, `right-of-text`, `above-text`, `background`), and fallback layout.
  8. `rendering/particles`: Pooled Canvas 2D drifting-petal emitter seeded deterministically from `t` (zero per-frame array allocations).
  9. `rendering/diagnostics`: Live HUD displaying FPS and rolling frame-time distribution (`avg`, `p95`, `max` ms).
- **Playground UI (`frontend/src/features/visualizer/`):**
  - Minimalist overlay controls secondary to artwork: arbitrary text / sample multi-scene lyric editor, play/pause/restart, scrub slider, speed selector (`0.5x`–`2x`), diagnostic toggle.
- **Acceptance Check:**
  - Scrubbing backward/forward to timestamp `t` produces the exact same frame state; pausing freezes timeline motion cleanly; resizing reflows without corruption; React component render count stays `0` during active playback; `npm run build` and unit tests pass.

---

### Milestone 2 — Deterministic Engine Hardening
**Goal:** Formalize scene lifecycle, boundary overlaps, schema validation, and exhaustive engine tests before connecting real media.

- **Modules (`frontend/src/engine/`):**
  - `scenes/`: `SceneManager` supporting multi-scene timelines, overlapping transition windows (`crossfade`, `cinematic-dissolve`, `layered-fade`), and asset preloading.
  - Runtime validation (Zod or lightweight type guards) rejecting malformed `ScenePlan` inputs, out-of-range parameters, or unknown animations.
  - Graceful degradation in `AssetManager` when an SVG asset ID fails to load or is missing.
  - Expanded typography (`word-emphasis`, `letter-spacing` transition) and illustration primitives (`vine-growth`, `rotation-parallax`, `dissolve-exit`).
- **Verification:**
  - Unit tests covering `clamp`/progress math, easing bounds, boundary `t = start`/`t = end` activation, overlapping scenes, backward/forward seek reconstruction, `playbackRate` scaling, viewport resize reflow, missing asset fallback, and invalid scene rejection.

---

### Milestone 3 — Browser Audio Subsystem & Clock Integration
**Goal:** Enable local BYOM audio selection, validation, and authoritative media-clock synchronization.

- **Modules (`frontend/src/audio/`, `frontend/src/features/uploader/`, `frontend/src/features/player/`):**
  - `audio/decoder/`: Validate selected files (`MP3`, `WAV`, `FLAC`, `M4A`) via actual browser decode/metadata inspection rather than trusting file extensions; enforce configurable size and duration limits; extract title/artist/duration.
  - `audio/playback/`: `PlaybackController` wrapping `HTMLMediaElement` + Web Audio API, implementing the canonical `PlaybackClock` snapshot (`audio.currentTime` as sole time authority) and handling `seeking`/`seeked`, `ratechange`, `visibilitychange`, and decode errors.
  - Wire `PlaybackController` into `VisualizerEngine` (swapping `VirtualClock` for `MediaElementClock`) with synthetic/manual sample timed lyrics.
- **Verification:**
  - Upload valid and corrupt/unsupported test files; verify seek during transitions, pause/resume, playback rate changes, and zero React re-renders per frame.

---

### Milestone 4 — Audio & Lyrics Pipeline + Correction Editor
**Goal:** Transcribe uploaded audio into word-aligned `LyricsDocument` JSON via FastAPI and provide a rich human correction workflow.

> [!IMPORTANT]
> Run a multi-track benchmark (English, Hindi, Hinglish/code-switched, repeated choruses, long instrumentals, heavy reverb) before locking default model sizes and vocal-isolation thresholds.

- **Backend (`backend/app/` — Python 3.12 + FastAPI):**
  - `api/`: Versioned endpoints:
    - `POST /api/v1/transcription-jobs` (multipart upload + options, size/duration validation)
    - `GET /api/v1/transcription-jobs/{jobId}` (`queued` | `processing` | `completed` | `failed` | `cancelled` + safe stage/error codes; no server paths/stack traces)
    - `GET /api/v1/transcription-jobs/{jobId}/result` (validated `LyricsDocument`)
    - `DELETE /api/v1/transcription-jobs/{jobId}` (immediate job + temp audio deletion)
  - `jobs/` & `services/`: Isolated per-job temp directories with randomized filenames, concurrent job caps, processing timeouts, and automatic TTL cleanup worker.
  - `audio_processing/`, `transcription/`, `alignment/`:
    1. FFmpeg decode/validation & duration check.
    2. `faster-whisper` transcription on original audio.
    3. Confidence/hallucination inspection; run optional `Demucs` vocal isolation + retry **only** when quality metrics fall below policy threshold.
    4. `WhisperX` forced alignment against original track timeline.
    5. Timestamp ordering, finite/non-negative checks, and line grouping.
- **Frontend Lyrics Subsystem & Editor (`frontend/src/lyrics/`, `frontend/src/features/lyrics-editor/`):**
  - Polling client (`services/`), manual fallback entry if transcription fails.
  - Correction UI: edit word/line text, insert/delete words, nudge start/end timestamps, click-to-replay single word or line, split/merge lines, flag uncertain sections, preserve original transcript text for history, save to `localStorage`/`IndexedDB`.
- **Verification:**
  - `pytest` suite for upload validation, job state transitions, safe error payloads, timestamp schema rules, and temp-file deletion; document measured WER/timing accuracy and language limitations across EN/HI/Hinglish test set.

---

### Milestone 5 — Full End-to-End Synchronization
**Goal:** Unify local audio playback, user-approved `LyricsDocument`, automatic baseline scene generation, and the visualizer stage.

- **Integration:**
  - Build deterministic `LyricsToSceneMapper` (`lyrics/synchronization/`) that groups `LyricsDocument` lines into cohesive default botanical scenes when AI creative direction is absent.
  - Drive both active editor previews and fullscreen visualizer from the single `PlaybackController` clock.
- **Verification:**
  - End-to-end stress tests on long tracks (5–10+ min), rapid scrubbing across overlapping transitions, `playbackRate` adjustments, tab backgrounding/resuming, and instrumental gaps without drift.

---

### Milestone 6 — AI Creative Direction Layer
**Goal:** Translate lyric meaning, structure, and mood into art-directed `ScenePlan` sequences safely ahead of playback.

- **Modules (`frontend/src/creative/` & optional backend structured-generation route):**
  - Prompt/planner generating declarative `ScenePlan[]` (mood, composition preset, typography reveal style, curated botanical asset IDs, anchor positions, animation presets, transitions).
  - Strict Validator & Sanitizer: enforce JSON schema, allowlisted asset IDs, allowlisted animation/anchor enums, clamped numeric ranges (scale, rotation, particle density <= cap), and zero HTML/JS execution.
  - Automatic per-scene fallback to Milestone 5's deterministic `LyricsToSceneMapper` if model generation times out, fails, or produces invalid directives.
- **Verification:**
  - Fuzz/unit tests feeding malformed, out-of-bounds, and injection-attempt payloads into the scene validator; verify playback proceeds uninterrupted when creative direction fails.

---

### Milestone 7 — Product Polish, Privacy & Deployment
**Goal:** Ship a cohesive, accessible, privacy-transparent experience.

- **Scope:**
  - Pre-upload consent & disclosure dialog detailing why audio is uploaded, processing stages, third-party model usage (if any), retention TTL, and one-click `DELETE` cleanup.
  - Visual customization controls (palette accents, typography pairing, particle intensity) and full `prefers-reduced-motion` support across all animation primitives.
  - Visual regression screenshot harness for canonical timestamps on sample scenes.
  - Rate limiting, upload size guards, environment config audit, and production build/deployment verification.

---

## 6. Multi-Agent Ownership Boundaries

Once shared schemas (`frontend/src/types/contracts.ts` and API OpenAPI spec) are frozen in M1/M2, work can split cleanly without merge conflicts:

| Agent Role | Owned Directories | Boundary Rule |
| :--- | :--- | :--- |
| **Visualizer Agent** | `frontend/src/engine/`, `frontend/public/assets/` | Pure TS/SVG/Canvas; never imports React or API clients. |
| **Frontend / Product Agent** | `frontend/src/app/`, `components/`, `features/`, `audio/`, `lyrics/` | Consumes engine via public controller & clock interface. |
| **Backend / Audio Agent** | `backend/app/`, `backend/tests/` | Exposes `/api/v1/transcription-jobs`; never owns playback state. |
| **Integration / QA Agent** | `frontend/src/types/`, cross-module tests, visual regression | Owns contract compliance, sync drift tests, and schema fuzzing. |

---

## 7. Milestone Completion Protocol

Every milestone concludes only when all checks in [05_AI_AGENT_EXECUTION_RULES.md](file:///d:/CODING/LYRICA/05_AI_AGENT_EXECUTION_RULES.md) pass and a structured report is recorded covering: **Implemented**, **Files changed**, **Verification** (exact commands run), **Known limitations**, and **Next milestone**.
