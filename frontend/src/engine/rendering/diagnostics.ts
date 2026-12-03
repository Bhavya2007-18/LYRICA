export interface DiagnosticsSnapshot {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  maxFrameMs: number;
}

/** Allocation-free ring buffer tracking FPS and frame-time percentiles. */
export class FrameDiagnostics {
  private samples = new Float64Array(60);
  private sorted = new Float64Array(60);
  private index = 0;
  private count = 0;
  private lastPerfMs: number | null = null;

  recordFrame(nowPerfMs: number): void {
    if (this.lastPerfMs !== null) {
      const dt = Math.max(0.1, Math.min(250, nowPerfMs - this.lastPerfMs));
      this.samples[this.index] = dt;
      this.index = (this.index + 1) % this.samples.length;
      if (this.count < this.samples.length) this.count++;
    }
    this.lastPerfMs = nowPerfMs;
  }

  reset(): void {
    this.count = 0;
    this.index = 0;
    this.lastPerfMs = null;
  }

  getSnapshot(): DiagnosticsSnapshot {
    if (this.count === 0) {
      return { fps: 0, avgFrameMs: 0, p95FrameMs: 0, maxFrameMs: 0 };
    }
    let sum = 0;
    let max = 0;
    for (let i = 0; i < this.count; i++) {
      const v = this.samples[i];
      this.sorted[i] = v;
      sum += v;
      if (v > max) max = v;
    }
    const view = this.sorted.subarray(0, this.count);
    view.sort();
    const avg = sum / this.count;
    const p95Idx = Math.min(this.count - 1, Math.floor(this.count * 0.95));
    return {
      fps: avg > 0 ? Math.round(1000 / avg) : 0,
      avgFrameMs: Number(avg.toFixed(1)),
      p95FrameMs: Number(view[p95Idx].toFixed(1)),
      maxFrameMs: Number(max.toFixed(1)),
    };
  }
}
