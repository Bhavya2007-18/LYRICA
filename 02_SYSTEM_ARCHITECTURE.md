# System Architecture --- Music-Synchronized Lyric Visualizer

## 1. Architecture Goals

Design a modular browser application with a deterministic visual
rendering core and a separate audio-processing backend.

Primary goals: - Clear subsystem boundaries. - Audio playback clock as
the synchronization authority. - Deterministic scene reconstruction
after seeking. - Reusable animation primitives and visual assets. - AI
outputs represented as validated structured data. - No per-frame React
state updates. - Graceful handling of transcription and media failures.

## 2. High-Level System

``` text
                         WEB APPLICATION
┌────────────────────────────────────────────────────────────────┐
│                         Experience Layer                       │
│  Upload UI | Player UI | Lyrics Editor | Visualizer Controls   │
├────────────────────────────────────────────────────────────────┤
│                         Application Layer                       │
│  Upload Workflow | Playback Controller | Job State | Settings  │
├───────────────────────┬────────────────────────────────────────┤
│       Audio Layer     │             Lyrics Layer               │
│  Browser Playback     │  Transcript | Alignment | Correction   │
│  Metadata | Analysis  │  Structured Lyric Timeline             │
├───────────────────────┴────────────────────────────────────────┤
│                       Visualizer Engine                         │
│ Scene | Typography | Composition | Motion | Timeline | Render  │
├────────────────────────────────────────────────────────────────┤
│                     Creative Direction Layer                    │
│  Lyric Interpretation | Mood | Scene Plan | Asset Directives   │
└────────────────────────────────────────────────────────────────┘
                              │
                              │ HTTPS API
                              ▼
                         PYTHON BACKEND
┌────────────────────────────────────────────────────────────────┐
│ Upload/Job API | Validation | Temporary Storage | Job Status   │
│ Transcription | Optional Vocal Separation | Word Alignment    │
│ Result Serialization | Cleanup/Retention                       │
└────────────────────────────────────────────────────────────────┘
```

## 3. Subsystem Responsibilities

### Frontend application

Owns user interaction, upload workflow, player controls, lyrics editing,
settings, and application-level state.

### Audio subsystem

Owns browser playback, media metadata, playback position, seeking, and
optional audio analysis. It exposes a stable playback interface to the
rest of the application.

### Lyrics subsystem

Owns transcript data, word timing, line grouping, correction state,
validation, and serialization. It must not own visual rendering.

### Visualizer engine

Owns scene state, text layout, asset placement, animation evaluation,
timeline evaluation, and rendering. It should be usable independently of
React and audio processing.

### Creative direction subsystem

Converts lyrics and optional contextual features into a structured scene
plan. It does not directly manipulate DOM elements or render frames.

### Backend

Owns expensive audio processing jobs and temporary processing files. It
returns structured results and job status; it should not become the
playback engine.

## 4. Recommended Technology

These are proposed defaults, not immutable requirements: - Next.js,
React, and TypeScript for the frontend. - GSAP for selected timeline and
transition orchestration. - SVG for illustrations and text-adjacent
vector assets. - Canvas 2D for high-volume particles/effects. - Web
Audio API and HTMLMediaElement for browser audio. -
`requestAnimationFrame` for frame updates. - Python and FastAPI for
audio-processing APIs. - Whisper or faster-whisper for transcription
experiments. - WhisperX for word-level alignment experiments. - Demucs
as an optional vocal-isolation experiment. - Local browser persistence
initially; consider Supabase only when accounts or cloud persistence are
justified.

Do not add Three.js unless a real 3D requirement emerges. The initial
art direction is primarily 2D.

## 5. Suggested Repository Layout

``` text
music-visualizer/
├── frontend/
│   ├── public/assets/
│   │   ├── flowers/
│   │   ├── leaves/
│   │   ├── particles/
│   │   └── illustrations/
│   └── src/
│       ├── app/
│       ├── components/
│       ├── features/
│       │   ├── uploader/
│       │   ├── player/
│       │   ├── lyrics-editor/
│       │   └── visualizer/
│       ├── audio/
│       │   ├── playback/
│       │   ├── decoder/
│       │   └── analysis/
│       ├── lyrics/
│       │   ├── models/
│       │   ├── synchronization/
│       │   └── correction/
│       ├── engine/
│       │   ├── core/
│       │   ├── scenes/
│       │   ├── typography/
│       │   ├── assets/
│       │   ├── motion/
│       │   ├── composition/
│       │   ├── timeline/
│       │   └── rendering/
│       ├── creative/
│       ├── services/
│       ├── hooks/
│       ├── types/
│       └── utils/
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── jobs/
│   │   ├── audio_processing/
│   │   ├── transcription/
│   │   ├── alignment/
│   │   ├── schemas/
│   │   └── services/
│   └── tests/
├── docs/
├── README.md
└── .gitignore
```

Introduce folders when their responsibilities are implemented. Do not
create empty abstraction layers solely to match this diagram.

## 6. Critical Data Contracts

Define TypeScript types and backend schemas before integrating modules.
The following are conceptual starting points; refine them without losing
the semantics.

### Word timing

``` ts
export interface TimedWord {
  id: string;
  text: string;
  start: number; // seconds from media start
  end: number;   // seconds from media start
  confidence?: number;
}
```

### Lyric line

``` ts
export interface LyricLine {
  id: string;
  start: number;
  end: number;
  text: string;
  words: TimedWord[];
}
```

### Lyrics document

``` ts
export interface LyricsDocument {
  id: string;
  language?: string;
  source: "generated" | "manual" | "imported";
  lines: LyricLine[];
  version: number;
}
```

### Scene plan

``` ts
export interface ScenePlan {
  id: string;
  start: number;
  end: number;
  mood?: string;
  composition: string;
  typography: Record<string, unknown>;
  elements: SceneElement[];
  transition?: string;
}

export interface SceneElement {
  id: string;
  asset: string;
  role: "illustration" | "particle" | "decoration";
  animation: string;
  anchor: string;
  parameters?: Record<string, number | string | boolean>;
}
```

Treat AI-generated scene plans as untrusted input: validate schema,
allowed asset identifiers, animation names, numeric ranges, and resource
limits before execution. Avoid arbitrary executable code in scene plans.

## 7. API Boundary

Keep backend API contracts versioned and explicit.

Suggested endpoints: - `POST /api/v1/transcription-jobs` --- submit
audio for processing. - `GET /api/v1/transcription-jobs/{jobId}` ---
retrieve job status. - `GET /api/v1/transcription-jobs/{jobId}/result`
--- retrieve completed transcript/alignment. -
`DELETE /api/v1/transcription-jobs/{jobId}` --- request job and
temporary-file deletion where supported.

A job should expose states such as `queued`, `processing`, `completed`,
and `failed`, plus a safe error code/message. Do not expose server paths
or internal stack traces.

## 8. Synchronization Contract

The media playback position is authoritative.

The visualizer should receive a playback snapshot or clock interface
containing: - Current media time in seconds. - Playing/paused state. -
Playback rate. - Seeking state or seek notifications.

Do not run an independent timer that gradually drifts away from audio.
On every render frame, evaluate the visual state from the current media
time.

## 9. State Ownership

-   React state: low-frequency application/UI state.
-   Audio element or playback controller: media state and authoritative
    current time.
-   Visualizer runtime: high-frequency scene and animation state.
-   Backend job state: transcription processing status.
-   Lyrics document: canonical editable transcript and timing data.

Do not duplicate the same mutable state across several layers without a
clear synchronization rule.

## 10. Error Boundaries and Failure Handling

Handle at least: - Unsupported or corrupt audio file. - Upload
interruption. - Backend job timeout/failure. - Empty or poor
transcription. - Missing word timestamps. - Invalid AI scene plan. -
Missing visual asset. - Browser audio decode failure. - User seeking
during a transition. - Tab visibility changes and playback
interruptions.

A failure in creative direction must not prevent lyrics playback. A
failure in transcription must still allow manual lyrics entry.

## 11. Security and Privacy

-   Validate file type, size, and duration on both client and server.
-   Do not trust filename extensions or client MIME types alone.
-   Limit upload size and processing duration.
-   Use randomized temporary filenames and isolated job directories.
-   Avoid logging audio contents or full lyrics unnecessarily.
-   Define automatic cleanup for temporary audio.
-   Disclose backend processing and retention behavior.
-   Never execute model-generated JavaScript or HTML.
-   Apply rate limits and authentication if/when public deployment
    requires them.
