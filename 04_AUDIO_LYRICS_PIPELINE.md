# Audio and Lyrics Pipeline Specification

## 1. Purpose

Define the pipeline that accepts a user-uploaded audio file, generates a
transcript, estimates word-level timing, and returns an editable lyric
document for the visualizer.

This subsystem supports the visualizer. It must not control visual
rendering or become the source of playback time.

## 2. User Flow

1.  User selects an audio file.
2.  Frontend validates basic file properties.
3.  User is told whether audio will be uploaded for processing.
4.  Backend creates a processing job.
5.  Audio is decoded/preprocessed as needed.
6.  Transcription runs.
7.  Optional vocal isolation is attempted when justified.
8.  Recognized words are aligned to the original audio.
9.  Backend returns a structured transcript and timing data.
10. User reviews and corrects words/timestamps.
11. The approved lyric document is passed to the visualizer.

## 3. Initial File Support

Target formats: - MP3 - WAV - FLAC - M4A

Actual support depends on codecs available in the browser and backend
environment. Validate by attempting safe metadata extraction/decoding,
not by trusting filename extension alone.

Define configurable limits for: - Maximum upload size. - Maximum track
duration. - Maximum concurrent jobs. - Processing timeout.

Do not invent unlimited upload support.

## 4. Model Strategy

Start with pretrained models. Do not train a custom model from scratch
for the first version.

Candidates to evaluate: - Whisper: https://github.com/openai/whisper -
faster-whisper: https://github.com/SYSTRAN/faster-whisper - WhisperX:
https://github.com/m-bain/whisperX - Demucs:
https://github.com/adefossez/demucs

Use these as candidates, not assumptions of guaranteed accuracy or
compatibility. Verify current maintenance, licensing, hardware
requirements, dependencies, and deployment constraints before selecting
production versions.

### Suggested responsibilities

-   Whisper/faster-whisper: initial transcription experiments.
-   WhisperX: word-level alignment experiments.
-   Demucs: optional vocal isolation when it measurably improves
    results.

Singing is more difficult than ordinary speech. Expect: - Repeated words
and choruses. - Elongated syllables. - Instrumental sections. - Backing
vocals and overlapping voices. - Effects, reverb, and dense
instrumentation. - Code-switching and pronunciation differences. -
Hallucinated words during instrumental sections.

Never imply generated lyrics are guaranteed correct.

## 5. Processing Strategy

Begin with the least expensive pipeline: 1. Validate and decode audio.
2. Run transcription on the original audio. 3. Inspect transcript
quality and confidence indicators where available. 4. If quality is
poor, optionally isolate vocals and retry. 5. Align recognized words
against the original audio. 6. Validate timestamps and ordering. 7.
Return the result for user correction.

Do not run every expensive processing stage unconditionally. Use
measured quality and configurable policies to decide when optional
processing is justified.

## 6. Language Evaluation

Test the actual intended language mix before selecting a model
configuration.

Create an evaluation set containing: - English songs. - Hindi songs. -
Hinglish/code-switched songs. - Songs with repeated choruses. - Songs
with long instrumental gaps. - Songs with multiple vocalists. - Songs
with strong reverb or vocal effects.

Record: - Word error rate where a verified reference transcript
exists. - Timing error against manually checked timestamps. - Language
identification errors. - Processing duration. - Memory/GPU/CPU
requirements. - Failure rate.

Do not select a model based on one demo track.

## 7. Canonical Lyrics Schema

Use seconds from the beginning of the audio track for all timestamps.

``` ts
export interface TimedWord {
  id: string;
  text: string;
  start: number;
  end: number;
  confidence?: number;
}

export interface LyricLine {
  id: string;
  start: number;
  end: number;
  text: string;
  words: TimedWord[];
}

export interface LyricsDocument {
  id: string;
  language?: string;
  source: "generated" | "manual" | "imported";
  lines: LyricLine[];
  version: number;
}
```

Validation rules: - `start` and `end` must be finite numbers. - `start`
must be less than or equal to `end`. - Timestamps must not be
negative. - Words should be ordered by start time. - Lines should be
ordered by start time. - Overlaps may occur in real music; do not
blindly reject all overlaps. - Empty or uncertain sections should be
representable. - Preserve original transcript text when a user edits a
correction if audit/history is required.

## 8. Correction Experience

The correction UI is a required part of the product, not an optional
afterthought.

Users should be able to: - Edit a word or line. - Add missing words. -
Delete incorrect words. - Adjust start/end times. - Replay the current
word or line. - Split or merge lines. - Mark uncertain sections. - Save
the corrected lyric document.

For a first version, prioritize accurate editing and replay over
advanced waveform editing.

## 9. Backend Job Lifecycle

Suggested states: - `queued` - `processing` - `completed` - `failed` -
`cancelled` (if cancellation is implemented)

A job response should include: - Job ID. - Status. - Progress stage, if
available. - Safe user-facing error information. - Result reference when
complete.

Do not expose server filesystem paths, raw stack traces, secrets, or
internal infrastructure details.

## 10. API Proposal

### Create job

`POST /api/v1/transcription-jobs`

Accept multipart audio plus explicit processing options. Return a job
identifier and initial status.

### Check job

`GET /api/v1/transcription-jobs/{jobId}`

Return status and safe progress details.

### Get result

`GET /api/v1/transcription-jobs/{jobId}/result`

Return the validated lyrics document when complete.

### Delete job

`DELETE /api/v1/transcription-jobs/{jobId}`

Delete job data and temporary audio where supported by the retention
policy.

Use request size limits, timeouts, and rate limiting appropriate to
deployment.

## 11. Playback Synchronization

The backend timestamps are relative to the original track timeline.

The frontend audio playback position is the source of truth. The lyrics
UI and visualizer both evaluate against the same media time.

Do not use a separate JavaScript interval to advance lyrics. On seek,
evaluate which words/lines/scenes are active at the new media time.

Account for playback-rate changes and pause/resume without modifying the
canonical timestamps.

## 12. Privacy and Retention

Before upload, explain: - Why the audio is being uploaded. - What
processing is performed. - Whether third-party model services are
involved. - How long temporary audio is retained. - How the user can
request deletion.

Use temporary storage and automatic cleanup. Do not retain user audio
indefinitely by default. Keep playback local where practical.

## 13. Acceptance Criteria

The pipeline is ready for visualizer integration when: 1. Supported test
files can be submitted and processed. 2. Job status can be polled
reliably. 3. A valid structured lyrics document is returned. 4. Word
timestamps are ordered and validated. 5. Failures return useful safe
errors. 6. The user can correct transcript and timing. 7. The document
remains aligned to the original audio timeline. 8. Temporary-file
cleanup is implemented and tested. 9. English, Hindi, and Hinglish
limitations are measured and documented.
