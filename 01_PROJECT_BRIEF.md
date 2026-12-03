# Project Brief --- Music-Synchronized Lyric Visualizer

## 1. Product Definition

Build a browser-based music experience that transforms user-uploaded
audio into expressive, synchronized visual lyric compositions.

The product follows a **Bring Your Own Music (BYOM)** model: users
select audio files from their own devices, the application processes the
audio to generate editable timestamped lyrics, and a visualizer renders
an animated interpretation of those lyrics in sync with playback.

The visualizer is the product's primary differentiator. The audio player
and lyrics pipeline enable the experience; they are not the main
product.

**Product principle:** Do not merely display lyrics. Bring them to life.

## 2. Problem and Opportunity

Conventional lyric players generally show static text or karaoke-style
highlighting. Conventional audio visualizers often react to amplitude or
frequency without understanding the meaning of the lyrics.

This project combines: - The words and timing of a song. - Typography as
a visual element. - Illustrations and animated assets. - Motion,
transitions, and composition. - Optional AI-assisted creative direction.

The target experience should feel like a carefully art-directed
motion-design sequence rather than subtitles placed over a music player.

## 3. Core User Journey

1.  The user opens the application.
2.  The user selects a locally stored audio file.
3.  The application validates the file and extracts available metadata.
4.  The user starts lyric processing.
5.  The backend transcribes the audio and estimates word-level
    timestamps.
6.  The user reviews and corrects lyrics or timing when necessary.
7.  The application creates a structured lyric timeline.
8.  The creative direction layer may produce scene descriptions.
9.  The visualizer renders scenes synchronized to the audio playback
    clock.
10. The user can pause, resume, seek, restart, and customize the visual
    appearance.

## 4. Product Pillars

### A. Bring Your Own Music

-   Start with local uploads rather than streaming-service integrations.
-   Initial target formats: MP3, WAV, FLAC, and M4A, subject to
    browser/backend codec support.
-   Keep playback in the browser where practical.
-   Clearly disclose when audio is sent to a backend for processing.

### B. Lyrics Intelligence

-   Generate a transcript from uploaded audio.
-   Test English, Hindi, and Hinglish performance.
-   Estimate word-level timestamps.
-   Support optional vocal separation when useful.
-   Provide a correction interface; generated lyrics must not be treated
    as guaranteed accurate.

### C. Visualizer Engine

-   Render expressive typography and illustrations.
-   Support progressive character/word reveals.
-   Coordinate text and artwork as one composition.
-   Support scene transitions and continuous motion.
-   Reconstruct the correct scene after seeking.
-   Avoid song-specific hardcoded coordinates.

### D. Creative Intelligence

-   Interpret lyric meaning and optional audio context.
-   Propose structured scene descriptions, mood, assets, and animation
    directives.
-   Never make an AI model responsible for rendering every frame.
-   The deterministic visualizer engine executes and renders the
    directives.

## 5. Initial Visual Direction

The first visual style should establish a strong baseline: - Dark or
black background. - Large, elegant serif typography. - Progressive word
and character reveals. - Detailed botanical illustrations. - Red roses
and blue/green leaves. - Organic vines and drifting petals. - Cinematic
fades and carefully paced movement. - Text and illustrations integrated
into one composition.

This is a starting art direction, not a permanent limitation. The engine
should support additional styles later.

## 6. Non-Goals for the First Release

Do not make these prerequisites for the first working version: - Public
music catalog or streaming integrations. - Social network or public
song-sharing library. - Public redistribution of uploaded recordings or
generated lyrics. - Real-time AI image generation during playback. -
Full 3D environments. - User accounts and cloud libraries before the
core experience is validated. - Training a custom transcription model
from scratch.

## 7. Product Priorities

Priority order: 1. A visually impressive standalone visualizer
prototype. 2. A reusable, deterministic animation and scene system. 3.
Reliable local audio playback and synchronization. 4. An editable lyrics
transcription/alignment workflow. 5. Integration of audio, lyrics, and
visualizer. 6. AI-assisted creative direction. 7. Product polish,
persistence, and deployment.

## 8. Quality Bar

The product should: - Feel intentional and cinematic, not like a generic
karaoke UI. - Remain responsive during playback. - Keep visual timing
tied to the audio clock. - Handle missing or inaccurate lyrics
gracefully. - Allow users to correct generated content. - Separate
application UI from the rendering engine. - Be modular enough for
multiple agents/developers to work without overlapping ownership.

## 9. Success Criteria for the First Meaningful Demo

A user can enter arbitrary text into a standalone playground and see: -
Progressive text reveal. - At least two independent animated SVG
assets. - Automatic text wrapping and basic composition. - Scene
entrance and exit transitions. - Play, pause, restart, and adjustable
speed. - A visible FPS/frame-time diagnostic. - Correct reconstruction
when the timeline is scrubbed.

Only after this milestone should the full audio/lyrics pipeline become
the main integration focus.

## 10. Product and Rights Considerations

BYOM does not automatically grant rights to redistribute copyrighted
recordings or publish copyrighted lyrics. The product should: - Explain
what happens to uploaded audio. - Obtain appropriate consent before
backend processing. - Define temporary-file retention and deletion
behavior. - Avoid public sharing or redistribution by default. - Obtain
legal review before commercial features involving copyrighted recordings
or lyrics.
