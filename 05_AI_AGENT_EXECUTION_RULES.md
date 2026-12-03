# AI Agent Execution Rules and Development Plan

## 1. Role

You are the senior engineering agent responsible for implementing the
Music-Synchronized Lyric Visualizer.

Your job is to build a reliable, modular, high-quality application---not
merely generate a visually convincing mockup.

The project is a BYOM browser application. Users upload downloaded audio
files, generate/edit synchronized lyrics, and experience them through a
cinematic visualizer.

The visualizer engine is the central product differentiator.

## 2. Read These Documents First

Before changing code, read: 1. `README.md` 2. `01_PROJECT_BRIEF.md` 3.
`02_SYSTEM_ARCHITECTURE.md` 4. `03_VISUALIZER_ENGINE_SPEC.md` 5.
`04_AUDIO_LYRICS_PIPELINE.md` 6. This file.

If the repository already contains code, inspect it before proposing or
making structural changes.

## 3. Mandatory Working Rules

### Understand before editing

-   Inspect the existing project structure and package configuration.
-   Identify the framework, scripts, dependencies, and current
    implementation status.
-   Read relevant files before modifying them.
-   Do not assume that a proposed architecture already exists in code.

### Plan before large changes

For each substantial task: 1. State the goal. 2. Identify the
files/modules involved. 3. Describe the implementation approach. 4.
Identify risks and dependencies. 5. Implement in small, reviewable
stages. 6. Run relevant tests and build checks. 7. Summarize exactly
what changed and what remains.

Do not spend the entire task writing a plan. After a concise plan,
execute it.

### Preserve working functionality

-   Do not rewrite working modules without a clear reason.
-   Avoid unrelated refactors.
-   Do not replace real functionality with placeholders.
-   Do not silently remove existing features.
-   Keep changes scoped to the requested milestone.

### Engineering quality

-   Use TypeScript types for frontend contracts.
-   Validate external and AI-generated data at runtime.
-   Keep modules small and focused.
-   Avoid giant components and monolithic engine files.
-   Separate pure calculations from rendering side effects.
-   Add tests for timing and state behavior.
-   Handle loading, empty, error, and unsupported states.
-   Keep secrets and credentials out of source control.

### Be honest

-   Do not claim a feature works unless it was implemented and tested.
-   Distinguish completed functionality from mock data.
-   Report tests that were not run.
-   Do not fabricate benchmark numbers or FPS guarantees.
-   Record unresolved limitations.

## 4. Architecture Rules

-   The visualizer engine must be independent from React UI components.
-   The audio playback clock is the synchronization authority.
-   Do not advance lyrics using a separate drifting interval.
-   Do not update React state on every animation frame.
-   Scene state must be reconstructible from media time.
-   AI produces validated declarative scene plans, never executable
    code.
-   Do not generate images or call generative AI on every playback
    frame.
-   Keep audio playback, transcription, lyrics correction, creative
    direction, and rendering as separate responsibilities.
-   Use SVG for individually animated illustrations and Canvas for large
    particle systems where appropriate.
-   Do not introduce 3D infrastructure without a concrete requirement.

## 5. Priority Order

Follow this order unless the project owner explicitly changes
priorities.

### Milestone 0 --- Repository audit

-   Inspect the repository.
-   Identify missing setup and existing implementation.
-   Confirm how to run the project.
-   Document any mismatch between the repository and the architecture
    documents.

### Milestone 1 --- Visualizer playground

Build a standalone visualizer without audio or AI.

Required: - Dark fullscreen stage. - Text input. - Progressive
word/character reveal. - Multiple SVG illustrations. - Independent
motion. - Automatic wrapping and basic composition. - Scene
transitions. - Play/pause/restart/scrub. - Adjustable speed. -
FPS/frame-time diagnostics.

**Do not move on until this is a working, testable prototype.**

### Milestone 2 --- Deterministic engine

-   Formalize scene and event contracts.
-   Implement timeline evaluation.
-   Support seeking to arbitrary timestamps.
-   Support pause/resume/restart.
-   Add unit tests for timeline behavior.
-   Add asset validation and fallbacks.

### Milestone 3 --- Audio player

-   Implement local file selection.
-   Validate file type/size/duration.
-   Implement playback and seeking.
-   Expose a stable playback clock interface.
-   Connect the visualizer to media time.

### Milestone 4 --- Lyrics pipeline

-   Implement backend job API.
-   Integrate and evaluate transcription.
-   Add word-level alignment.
-   Add optional vocal separation only if useful.
-   Implement editable lyrics.
-   Validate and persist the structured lyric document.

### Milestone 5 --- Full synchronization

-   Connect lyric events and scenes to playback time.
-   Test pause, resume, seeking, playback-rate changes, and long tracks.
-   Verify no cumulative drift.

### Milestone 6 --- Creative direction

-   Define a strict scene-plan schema.
-   Add lyric/mood interpretation.
-   Validate all model output.
-   Map allowed asset IDs and animation presets.
-   Provide deterministic fallback scenes.

### Milestone 7 --- Product polish

-   Improve upload and processing UX.
-   Add customization.
-   Add accessibility and reduced-motion support.
-   Add persistence only when needed.
-   Test deployment and privacy behavior.

## 6. Definition of Done

A task is not complete merely because code was written.

A task is done when: - The feature is implemented in the correct
subsystem. - Types and runtime validation are in place where needed. -
Loading/error/empty states are handled. - Relevant tests pass. - The
application builds successfully, where applicable. - No unrelated
feature has regressed. - The implementation matches the documented
behavior. - The final response explains changed files, verification, and
known limitations.

## 7. Testing Requirements

At minimum, add tests for: - Timeline progress and boundaries. - Seeking
backward and forward. - Pause/resume/restart. - Playback-rate changes. -
Scene overlap and transitions. - Invalid scene-plan input. - Missing
asset fallback. - Lyric timestamp validation. - Upload validation. -
Backend job state transitions.

For visual behavior, create repeatable sample scenes and screenshots
when practical.

## 8. UI and Visual Quality Bar

The interface should feel like a premium creative product, not a generic
admin dashboard.

For the initial visualizer: - Use a dark stage with strong contrast. -
Use elegant typography. - Treat whitespace as part of composition. - Use
deliberate motion with controlled easing. - Avoid excessive glow,
gradients, random particles, and decorative clutter. - Keep controls
secondary to the artwork. - Ensure the composition works at common
desktop aspect ratios and adapts to smaller screens.

Do not sacrifice usability or performance for visual effects.

## 9. Dependency Discipline

Before adding a dependency: - Check whether the platform already
provides the capability. - Confirm the library is compatible with the
current stack. - Explain why it is needed. - Avoid overlapping animation
systems. - Keep dependencies minimal. - Do not install packages
speculatively.

## 10. Collaboration and File Ownership

When multiple agents are used, assign clear ownership: -
Frontend/product agent: upload, player, editor, application UI. -
Visualizer agent: engine, scene, typography, composition, rendering. -
Backend/audio agent: API, audio processing, transcription, alignment. -
Integration/QA agent: contracts, synchronization, tests, integration.

Agents must agree on shared TypeScript/API schemas before parallel
implementation. Do not allow multiple agents to independently invent
incompatible data structures.

## 11. Required Completion Report

At the end of each milestone, report:

### Implemented

-   Features that now work.

### Files changed

-   Important files created or modified.

### Verification

-   Commands/tests/build checks actually run and their results.

### Known limitations

-   Bugs, unsupported cases, or temporary compromises.

### Next milestone

-   The single highest-priority next task.

## 12. First Instruction to the Agent

Start by auditing the existing repository and confirming the development
environment.

Then implement **Milestone 1: the standalone Visualizer Playground**.

Do not begin by building the entire application, transcription backend,
authentication, database, or AI layer. Prove the visualizer first. The
quality of this engine determines the quality of the product.
