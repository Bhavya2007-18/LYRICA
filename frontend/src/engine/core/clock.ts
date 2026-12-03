import type { PlaybackClock, PlaybackClockSnapshot } from "@/types/contracts";
import { clamp } from "./math";

/**
 * Deterministic standalone virtual clock for the Playground and Landing Hero.
 * Derives currentTime from performance.now() delta without accumulating timer drift.
 */
export class VirtualClock implements PlaybackClock {
  private baseMediaTime = 0;
  private playStartPerfMs: number | null = null;
  private _duration: number;
  private _playbackRate = 1;
  private _loop: boolean;
  private _isSeeking = false;
  private nowFn: () => number;

  constructor(
    duration: number,
    options?: { loop?: boolean; autoPlay?: boolean; nowFn?: () => number },
  ) {
    this._duration = Math.max(0.1, duration);
    this._loop = options?.loop ?? true;
    this.nowFn = options?.nowFn ?? (() => performance.now());
    if (options?.autoPlay) {
      this.play();
    }
  }

  get isPlaying(): boolean {
    return this.playStartPerfMs !== null;
  }

  get duration(): number {
    return this._duration;
  }

  get playbackRate(): number {
    return this._playbackRate;
  }

  setDuration(duration: number): void {
    this._duration = Math.max(0.1, duration);
    this.baseMediaTime = clamp(this.baseMediaTime, 0, this._duration);
  }

  setLoop(loop: boolean): void {
    this._loop = loop;
  }

  play(): void {
    if (this.playStartPerfMs !== null) return;
    if (this.baseMediaTime >= this._duration && !this._loop) {
      this.baseMediaTime = 0;
    }
    this.playStartPerfMs = this.nowFn();
  }

  pause(): void {
    if (this.playStartPerfMs === null) return;
    this.baseMediaTime = this.computeCurrentTime();
    this.playStartPerfMs = null;
  }

  restart(): void {
    this.baseMediaTime = 0;
    if (this.playStartPerfMs !== null) {
      this.playStartPerfMs = this.nowFn();
    }
  }

  seek(seconds: number): void {
    this._isSeeking = true;
    this.baseMediaTime = clamp(seconds, 0, this._duration);
    if (this.playStartPerfMs !== null) {
      this.playStartPerfMs = this.nowFn();
    }
    this._isSeeking = false;
  }

  setPlaybackRate(rate: number): void {
    const safeRate = clamp(rate, 0.25, 3.0);
    if (this.playStartPerfMs !== null) {
      this.baseMediaTime = this.computeCurrentTime();
      this.playStartPerfMs = this.nowFn();
    }
    this._playbackRate = safeRate;
  }

  private computeCurrentTime(): number {
    if (this.playStartPerfMs === null) {
      return this.baseMediaTime;
    }
    const elapsedSec = Math.max(0, (this.nowFn() - this.playStartPerfMs) / 1000);
    const raw = this.baseMediaTime + elapsedSec * this._playbackRate;
    if (this._loop) {
      return raw % this._duration;
    }
    if (raw >= this._duration) {
      this.baseMediaTime = this._duration;
      this.playStartPerfMs = null;
      return this._duration;
    }
    return raw;
  }

  getSnapshot(): PlaybackClockSnapshot {
    return {
      currentTime: this.computeCurrentTime(),
      duration: this._duration,
      isPlaying: this.playStartPerfMs !== null,
      playbackRate: this._playbackRate,
      isSeeking: this._isSeeking,
    };
  }
}

/** Fixed-timestamp clock for deterministic unit tests and snapshot verification. */
export class StaticClock implements PlaybackClock {
  constructor(
    public currentTime: number,
    public duration = 60,
    public isPlaying = false,
    public playbackRate = 1,
  ) {}

  getSnapshot(): PlaybackClockSnapshot {
    return {
      currentTime: clamp(this.currentTime, 0, this.duration),
      duration: this.duration,
      isPlaying: this.isPlaying,
      playbackRate: this.playbackRate,
      isSeeking: false,
    };
  }
}
