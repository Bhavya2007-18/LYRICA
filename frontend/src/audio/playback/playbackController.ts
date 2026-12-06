import type {
  AudioFeatures,
  PlaybackClock,
  PlaybackClockSnapshot,
} from "@/types/contracts";
import { AudioAnalyzer } from "@/audio/analysis/audioAnalyzer";
import { clamp, ZERO_AUDIO_FEATURES } from "@/engine/core/math";

export interface PlaybackStateEvent {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  error: string | null;
}

/**
 * Browser BYOM Audio Playback Controller.
 * Wraps HTMLAudioElement + Web Audio API AnalyserNode and serves as the sole
 * authoritative PlaybackClock during real song playback.
 */
export class PlaybackController implements PlaybackClock {
  private audioEl: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private analyzer = new AudioAnalyzer();
  private currentObjectUrl: string | null = null;
  private listeners = new Set<(state: PlaybackStateEvent) => void>();
  private lastError: string | null = null;
  private _isSeeking = false;
  private calibrationOffsetMs = 0;

  constructor() {
    this.audioEl = new Audio();
    this.audioEl.preload = "auto";
    this.audioEl.crossOrigin = "anonymous";

    this.audioEl.addEventListener("play", this.emit);
    this.audioEl.addEventListener("pause", this.emit);
    this.audioEl.addEventListener("ended", this.emit);
    this.audioEl.addEventListener("loadedmetadata", this.emit);
    this.audioEl.addEventListener("volumechange", this.emit);
    this.audioEl.addEventListener("ratechange", this.emit);
    this.audioEl.addEventListener("seeking", this.onSeeking);
    this.audioEl.addEventListener("seeked", this.onSeeked);
    this.audioEl.addEventListener("error", this.onError);
  }

  private onSeeking = () => {
    this._isSeeking = true;
    this.emit();
  };

  private onSeeked = () => {
    this._isSeeking = false;
    this.emit();
  };

  private onError = () => {
    this.lastError = "Audio playback error: unable to decode or stream track.";
    this.emit();
  };

  private ensureWebAudio(): void {
    if (this.audioCtx || typeof window === "undefined") return;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;

    try {
      this.audioCtx = new Ctx();
      this.sourceNode = this.audioCtx.createMediaElementSource(this.audioEl);
      this.analyserNode = this.audioCtx.createAnalyser();
      this.sourceNode.connect(this.analyserNode);
      this.analyserNode.connect(this.audioCtx.destination);
      this.analyzer.attach(this.analyserNode, this.audioCtx.sampleRate);
    } catch {
      // Graceful degradation: playback still works even if Web Audio graph is restricted
      this.audioCtx = null;
    }
  }

  loadBlob(blob: Blob): void {
    this.lastError = null;
    this.pause();
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
    }
    this.currentObjectUrl = URL.createObjectURL(blob);
    this.audioEl.src = this.currentObjectUrl;
    this.audioEl.load();
    this.analyzer.reset();
    this.emit();
  }

  /** Stream original audio from backend HTTP Range endpoint when local blob is absent. */
  loadUrl(url: string): void {
    this.lastError = null;
    this.pause();
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
    this.audioEl.src = url;
    this.audioEl.load();
    this.analyzer.reset();
    this.emit();
  }

  setCalibrationOffsetMs(offsetMs: number): void {
    this.calibrationOffsetMs = clamp(offsetMs, -150, 150);
  }

  async play(): Promise<void> {
    this.lastError = null;
    this.ensureWebAudio();
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      try {
        await this.audioCtx.resume();
      } catch {
        // Ignore resume rejection; audio element play will surface autoplay error
      }
    }
    try {
      await this.audioEl.play();
    } catch {
      this.lastError =
        "Playback blocked by browser autoplay policy. Click Play to begin.";
      this.emit();
    }
  }

  pause(): void {
    this.audioEl.pause();
  }

  togglePlay(): Promise<void> | void {
    if (this.audioEl.paused) {
      return this.play();
    }
    this.pause();
  }

  seek(seconds: number): void {
    const dur = Number.isFinite(this.audioEl.duration)
      ? this.audioEl.duration
      : 0;
    this.audioEl.currentTime = clamp(seconds, 0, Math.max(0, dur));
    this.emit();
  }

  restart(): void {
    this.seek(0);
  }

  setVolume(volume: number): void {
    this.audioEl.volume = clamp(volume, 0, 1);
    if (volume > 0 && this.audioEl.muted) {
      this.audioEl.muted = false;
    }
  }

  toggleMute(): void {
    this.audioEl.muted = !this.audioEl.muted;
  }

  setPlaybackRate(rate: number): void {
    this.audioEl.playbackRate = clamp(rate, 0.5, 2.0);
  }

  sampleAudioFeatures(): AudioFeatures {
    if (this.audioEl.paused) {
      return ZERO_AUDIO_FEATURES;
    }
    return this.analyzer.sample();
  }

  getSnapshot(): PlaybackClockSnapshot {
    const duration = Number.isFinite(this.audioEl.duration)
      ? this.audioEl.duration
      : 0;
    const rawTime = Number.isFinite(this.audioEl.currentTime)
      ? this.audioEl.currentTime
      : 0;
    const outputLatency =
      this.audioCtx &&
      typeof (this.audioCtx as AudioContext & { outputLatency?: number })
        .outputLatency === "number"
        ? (this.audioCtx as AudioContext & { outputLatency?: number })
            .outputLatency || 0
        : 0;
    const compensated = clamp(
      rawTime - outputLatency + this.calibrationOffsetMs / 1000,
      0,
      duration > 0 ? duration : Math.max(0, rawTime),
    );
    return {
      currentTime: compensated,
      duration,
      isPlaying: !this.audioEl.paused && !this.audioEl.ended,
      playbackRate: this.audioEl.playbackRate || 1,
      isSeeking: this._isSeeking,
    };
  }

  getState(): PlaybackStateEvent {
    const snap = this.getSnapshot();
    return {
      isPlaying: snap.isPlaying,
      currentTime: snap.currentTime,
      duration: snap.duration,
      volume: this.audioEl.volume,
      muted: this.audioEl.muted,
      playbackRate: snap.playbackRate,
      error: this.lastError,
    };
  }

  subscribe(fn: (state: PlaybackStateEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit = () => {
    const state = this.getState();
    for (const fn of this.listeners) {
      fn(state);
    }
  };

  destroy(): void {
    this.pause();
    this.audioEl.removeEventListener("play", this.emit);
    this.audioEl.removeEventListener("pause", this.emit);
    this.audioEl.removeEventListener("ended", this.emit);
    this.audioEl.removeEventListener("loadedmetadata", this.emit);
    this.audioEl.removeEventListener("volumechange", this.emit);
    this.audioEl.removeEventListener("ratechange", this.emit);
    this.audioEl.removeEventListener("seeking", this.onSeeking);
    this.audioEl.removeEventListener("seeked", this.onSeeked);
    this.audioEl.removeEventListener("error", this.onError);
    this.audioEl.src = "";

    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }

    this.analyzer.detach();
    try {
      this.sourceNode?.disconnect();
      this.analyserNode?.disconnect();
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        void this.audioCtx.close();
      }
    } catch {
      // Ignore cleanup errors
    }
    this.listeners.clear();
  }
}
