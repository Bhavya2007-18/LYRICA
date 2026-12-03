# Visualizer Engine Specification

## 1. Mission

The Visualizer Engine is the core intellectual and experiential
component of the product.

It transforms timed lyrics and structured scene descriptions into
expressive, synchronized visual compositions. It must be independent of
the upload UI, transcription backend, and React component lifecycle.

The engine should support a standalone text playground before it is
connected to real songs.

## 2. Design Principles

1.  **Playback-time determinism:** A given timeline and media time
    should produce the same visual state.
2.  **Separation of evaluation and rendering:** Calculate scene state
    separately from drawing it.
3.  **Reusable primitives:** Build reusable text, asset, motion, and
    transition behaviors.
4.  **Composition over decoration:** Text and illustrations should feel
    like one designed image.
5.  **No per-frame AI:** AI may create scene plans ahead of playback; it
    must not generate each frame.
6.  **No song-specific hardcoding:** Use reusable layout and composition
    rules.
7.  **Graceful degradation:** Missing assets or invalid directives
    should fall back safely.
8.  **Performance observability:** Measure frame time and expensive
    operations.

## 3. Engine Modules

### Scene Manager

Responsibilities: - Own scene definitions and lifecycle. - Select active
scenes from media time. - Resolve overlapping scene boundaries. - Apply
transition rules. - Support scene preloading. - Reconstruct active state
after seeking.

### Typography Engine

Responsibilities: - Render lines, words, and characters. - Measure text
and calculate wrapping. - Support font families, weight, tracking, size,
and alignment. - Reveal text progressively. - Animate word emphasis and
line transitions. - Reflow text when viewport dimensions change.

Avoid assuming every lyric fits in a fixed-width text box. Layout must
respond to viewport size and font metrics.

### Asset Manager

Responsibilities: - Register and load SVG/vector assets. - Expose stable
asset IDs. - Cache decoded or prepared resources. - Report missing
assets. - Manage asset bounds, anchors, and layer metadata.

Assets should have consistent coordinate conventions and documented
anchor points.

### Motion Engine

Responsibilities: - Evaluate entrance, exit, and continuous
animations. - Provide reusable easing functions. - Support transforms,
opacity, rotation, scale, and path-based motion where appropriate. -
Support deterministic random seeds for procedural effects. - Avoid state
that depends on having rendered every previous frame.

### Composition Engine

Responsibilities: - Arrange text and visual assets. - Maintain visual
hierarchy and safe margins. - Avoid unacceptable collisions. - Support
anchors such as `left`, `right`, `above-text`, `around-text`, and
`background`. - Adapt to different aspect ratios. - Provide a
predictable fallback layout when composition solving fails.

Do not attempt to solve all artistic composition with a complex
optimizer in the first prototype. Begin with a small number of robust
layout strategies.

### Timeline Engine

Responsibilities: - Map media time to lyric events and scene events. -
Evaluate active animations at arbitrary timestamps. - Handle pause,
resume, restart, and seek. - Support overlaps and transitions. - Avoid
accumulating timing drift.

### Rendering Engine

Responsibilities: - Render the evaluated scene using SVG/DOM and/or
Canvas. - Manage layers and draw order. - Resize with the viewport. -
Minimize allocations during the frame loop. - Expose diagnostics for
frame time and FPS.

## 4. Recommended Rendering Strategy

Start with a hybrid 2D renderer: - SVG/DOM for typography and
individually addressable illustrations. - Canvas 2D for high-volume
particles and effects. - CSS transforms or GSAP for selected UI/scene
transitions. - A single engine-level frame loop for state evaluation and
rendering coordination.

Do not animate the same property from multiple competing systems. Define
ownership for each animated property.

## 5. Time Model

All event timestamps are in seconds relative to the start of the audio
track.

For an animation with start time `t0`, end time `t1`, and current media
time `t`, normalized progress is:

``` ts
const progress = clamp((t - t0) / (t1 - t0), 0, 1);
```

Apply easing to normalized progress, not to the media clock itself.

The engine must be able to calculate the correct state for any valid
`t`, including times reached by seeking. Avoid relying exclusively on
incremental updates such as "move this object 2 pixels since the last
frame."

For continuous motion, derive position from time and stable parameters
(phase, speed, amplitude, seed) so the result remains deterministic.

## 6. Scene Data Model

A scene should be declarative. Example:

``` json
{
  "id": "scene-001",
  "start": 12.0,
  "end": 18.5,
  "mood": "romantic",
  "composition": "centered-editorial",
  "typography": {
    "fontFamily": "serif-display",
    "reveal": "word-by-word",
    "alignment": "center"
  },
  "elements": [
    {
      "id": "rose-01",
      "asset": "flower.rose.red",
      "role": "illustration",
      "animation": "bloom",
      "anchor": "right-of-text",
      "parameters": {
        "scale": 0.8,
        "rotation": -8
      }
    },
    {
      "id": "petals-01",
      "asset": "particles.petals",
      "role": "particle",
      "animation": "slow-drift",
      "anchor": "background",
      "parameters": {
        "density": 18,
        "speed": 0.3
      }
    }
  ],
  "transition": "cinematic-dissolve"
}
```

This is an illustrative contract, not a final schema. Validate every
scene before it reaches the renderer.

## 7. Initial Animation Primitives

Implement a small, high-quality library before expanding it.

### Typography

-   Character reveal.
-   Word reveal.
-   Line fade/slide.
-   Word emphasis.
-   Letter spacing transition.
-   Line reflow/position transition.

### Illustration

-   Fade and scale entrance.
-   Flower bloom.
-   Vine growth.
-   Leaf unfold.
-   Petal drift.
-   Gentle float.
-   Rotation and parallax.
-   Dissolve/exit.

### Scene transitions

-   Crossfade.
-   Soft dissolve.
-   Layered fade.
-   Text morph/reflow where feasible.

Each animation must define: - Input parameters. - Duration or timeline
interval. - Easing. - Initial and final state. - Seek behavior. -
Reduced-motion behavior where applicable.

## 8. First Prototype Requirements

Build a standalone playground with: - Fullscreen dark stage. - Text
input and sample lyric. - Progressive character/word reveal. - At least
two independent SVG assets. - At least one continuous particle effect. -
Automatic text wrapping. - At least two scene states. - Play, pause,
restart, and scrub controls. - Adjustable playback speed. - FPS and
frame-time display. - Responsive viewport behavior.

### Acceptance Criteria

The prototype is accepted when: 1. The same input and timeline produce
the same scene at the same timestamp. 2. Seeking backward and forward
reconstructs the correct visual state. 3. Pausing freezes
timeline-driven motion. 4. Resuming continues from the current media
time. 5. Resizing does not permanently corrupt layout. 6. Missing assets
fail gracefully. 7. The frame loop does not trigger React renders every
frame. 8. The text and artwork appear visually integrated, not randomly
scattered. 9. The implementation remains modular and testable.

## 9. Performance Rules

-   Target 60 FPS on a representative modern desktop; support higher
    refresh rates when feasible.
-   Treat 120 FPS as a device-dependent target, not a guarantee.
-   Avoid layout thrashing and repeated DOM measurement in the frame
    loop.
-   Cache text measurements until font, text, or layout constraints
    change.
-   Reuse particle objects.
-   Avoid creating arrays/objects unnecessarily on every frame.
-   Preload fonts and scene assets.
-   Use Canvas for large particle counts.
-   Profile before optimizing; record frame-time distributions, not only
    average FPS.

## 10. Testing

Create tests for: - Progress calculation and clamping. - Easing
functions. - Event activation at boundaries. - Overlapping scenes. -
Seeking and deterministic reconstruction. - Pause/resume. -
Playback-rate changes. - Viewport resizing. - Text wrapping edge
cases. - Missing/invalid assets. - Invalid scene plans.

Include a visual regression or screenshot workflow for representative
scenes once the renderer is stable.

## 11. Implementation Order

1.  Define scene, event, and timeline types.
2.  Build a static renderer.
3.  Implement text layout and reveal.
4.  Implement SVG asset loading and anchors.
5.  Implement deterministic motion primitives.
6.  Implement timeline evaluation and seeking.
7.  Add composition strategies.
8.  Add particle rendering.
9.  Add diagnostics and tests.
10. Integrate the audio playback clock only after standalone behavior is
    reliable.
