import { describe, expect, it } from "vitest";
import { YouTubeMusicClock } from "../ytmClock";

describe("YouTubeMusicClock", () => {
  it("interpolates playback locally, freezes on pause, scales playbackRate, and applies calibration offset", () => {
    let now = 10_000;
    const clock = new YouTubeMusicClock(() => now);

    clock.applyAnchor({
      connected: true,
      track: null,
      mediaTime: 12.0,
      duration: 200,
      isPlaying: true,
      playbackRate: 1.0,
      isSeeking: false,
      sentAtEpochMs: 10_000,
    });

    // Advance 1.5s locally without another content-script message
    now = 11_500;
    expect(clock.getSnapshot().currentTime).toBeCloseTo(13.5, 4);

    // Apply +200ms sync calibration offset
    clock.setSyncOffsetMs(200);
    expect(clock.getSnapshot().currentTime).toBeCloseTo(13.7, 4);

    // Pause freezes immediately
    clock.applyAnchor({
      connected: true,
      track: null,
      mediaTime: 13.5,
      duration: 200,
      isPlaying: false,
      playbackRate: 1.0,
      isSeeking: false,
      sentAtEpochMs: 11_500,
    });
    now = 25_000;
    expect(clock.getSnapshot().currentTime).toBeCloseTo(13.7, 4);

    // 1.5x playback rate interpolation
    clock.setSyncOffsetMs(0);
    clock.applyAnchor({
      connected: true,
      track: null,
      mediaTime: 20.0,
      duration: 200,
      isPlaying: true,
      playbackRate: 1.5,
      isSeeking: true,
      sentAtEpochMs: 25_000,
    });
    now = 27_000; // +2s * 1.5x = +3s -> 23.0s
    const snap = clock.getSnapshot();
    expect(snap.currentTime).toBeCloseTo(23.0, 4);
    expect(snap.isSeeking).toBe(true);
    // Subsequent frame clears transient isSeeking flag
    expect(clock.getSnapshot().isSeeking).toBe(false);
  });
});
