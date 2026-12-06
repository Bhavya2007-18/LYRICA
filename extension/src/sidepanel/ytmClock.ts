import type { PlaybackClock, PlaybackClockSnapshot } from "@/types/contracts";
import { clamp } from "@/engine/core/math";
import type { PlaybackSyncAnchor } from "../shared/messages";

/**
 * Drift-free local PlaybackClock for the Chrome Side Panel.
 * Interpolates YouTube Music's mediaTime locally at 60 FPS inside rAF using
 * sync anchors pushed by the content script, eliminating MV3 service-worker lag.
 */
export class YouTubeMusicClock implements PlaybackClock {
  private anchorTime = 0;
  private anchorEpochMs = 0;
  private duration = 0;
  private isPlaying = false;
  private playbackRate = 1;
  private isSeeking = false;
  private syncOffsetMs = 0;
  private nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
    this.anchorEpochMs = nowFn();
  }

  applyAnchor(anchor: PlaybackSyncAnchor): void {
    this.anchorTime = Number.isFinite(anchor.mediaTime)
      ? Math.max(0, anchor.mediaTime)
      : 0;
    this.anchorEpochMs = anchor.sentAtEpochMs || this.nowFn();
    this.duration =
      Number.isFinite(anchor.duration) && anchor.duration > 0
        ? anchor.duration
        : 0;
    this.isPlaying = Boolean(anchor.isPlaying);
    this.playbackRate = clamp(anchor.playbackRate || 1, 0.25, 3.0);
    this.isSeeking = Boolean(anchor.isSeeking);
  }

  setSyncOffsetMs(offsetMs: number): void {
    this.syncOffsetMs = clamp(offsetMs, -500, 500);
  }

  getSnapshot(): PlaybackClockSnapshot {
    const elapsedSec = this.isPlaying
      ? Math.max(0, (this.nowFn() - this.anchorEpochMs) / 1000)
      : 0;
    const raw =
      this.anchorTime +
      elapsedSec * this.playbackRate +
      this.syncOffsetMs / 1000;
    const maxBound = this.duration > 0 ? this.duration : Math.max(0, raw);

    const snap: PlaybackClockSnapshot = {
      currentTime: clamp(raw, 0, maxBound),
      duration: this.duration,
      isPlaying: this.isPlaying,
      playbackRate: this.playbackRate,
      isSeeking: this.isSeeking,
    };
    this.isSeeking = false;
    return snap;
  }
}
