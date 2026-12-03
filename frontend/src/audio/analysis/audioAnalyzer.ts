import type { AudioFeatures } from "@/types/contracts";
import { clamp, lerp, ZERO_AUDIO_FEATURES } from "@/engine/core/math";

/**
 * Extracts smoothly interpolated musical features from a Web Audio AnalyserNode
 * without per-frame typed-array allocations.
 */
export class AudioAnalyzer {
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(0));
  private timeData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(0));
  private sampleRate = 44100;

  // Smoothed state for organic motion
  private smoothBass = 0;
  private smoothMid = 0;
  private smoothTreble = 0;
  private smoothAmp = 0;
  private smoothEnergy = 0;
  private beatImpulse = 0;
  private bassHistory = 0;
  private prevEnergy = 0;

  attach(analyser: AnalyserNode, sampleRate: number): void {
    this.analyser = analyser;
    this.sampleRate = sampleRate;
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.78;
    const binCount = this.analyser.frequencyBinCount;
    this.freqData = new Uint8Array(new ArrayBuffer(binCount));
    this.timeData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
  }

  detach(): void {
    this.analyser = null;
    this.reset();
  }

  reset(): void {
    this.smoothBass = 0;
    this.smoothMid = 0;
    this.smoothTreble = 0;
    this.smoothAmp = 0;
    this.smoothEnergy = 0;
    this.beatImpulse = 0;
    this.bassHistory = 0;
    this.prevEnergy = 0;
  }

  sample(): AudioFeatures {
    if (!this.analyser || this.freqData.length === 0) {
      return ZERO_AUDIO_FEATURES;
    }

    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getByteTimeDomainData(this.timeData);

    const binHz = this.sampleRate / this.analyser.fftSize;
    const bassEnd = Math.max(2, Math.min(this.freqData.length - 1, Math.round(250 / binHz)));
    const midEnd = Math.max(bassEnd + 1, Math.min(this.freqData.length - 1, Math.round(2200 / binHz)));
    const trebleEnd = Math.max(midEnd + 1, Math.min(this.freqData.length, Math.round(9000 / binHz)));

    let bassSum = 0;
    for (let i = 1; i < bassEnd; i++) bassSum += this.freqData[i];
    const rawBass = bassSum / Math.max(1, (bassEnd - 1) * 255);

    let midSum = 0;
    for (let i = bassEnd; i < midEnd; i++) midSum += this.freqData[i];
    const rawMid = midSum / Math.max(1, (midEnd - bassEnd) * 255);

    let trebleSum = 0;
    for (let i = midEnd; i < trebleEnd; i++) trebleSum += this.freqData[i];
    const rawTreble = trebleSum / Math.max(1, (trebleEnd - midEnd) * 255);

    // RMS amplitude from time domain
    let sqSum = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const centered = (this.timeData[i] - 128) / 128;
      sqSum += centered * centered;
    }
    const rawAmp = clamp(Math.sqrt(sqSum / this.timeData.length) * 2.2, 0, 1);

    // Exponential smoothing for silky visual modulation
    this.smoothBass = lerp(this.smoothBass, rawBass, 0.22);
    this.smoothMid = lerp(this.smoothMid, rawMid, 0.18);
    this.smoothTreble = lerp(this.smoothTreble, rawTreble, 0.16);
    this.smoothAmp = lerp(this.smoothAmp, rawAmp, 0.2);

    const rawEnergy = clamp(
      this.smoothBass * 0.45 + this.smoothMid * 0.35 + this.smoothTreble * 0.2,
      0,
      1,
    );
    this.smoothEnergy = lerp(this.smoothEnergy, rawEnergy, 0.15);

    // Beat onset detection with threshold over moving bass average
    this.bassHistory = lerp(this.bassHistory, rawBass, 0.05);
    const onset = rawBass - this.bassHistory;
    if (onset > 0.11 && rawBass > 0.24) {
      this.beatImpulse = Math.min(1, Math.max(this.beatImpulse, onset * 3.4));
    } else {
      this.beatImpulse *= 0.88;
    }

    const dynamicDelta = clamp((this.smoothEnergy - this.prevEnergy) * 6, -1, 1);
    this.prevEnergy = this.smoothEnergy;

    return {
      bass: this.smoothBass,
      mid: this.smoothMid,
      treble: this.smoothTreble,
      amplitude: this.smoothAmp,
      energy: this.smoothEnergy,
      beatImpulse: this.beatImpulse,
      dynamicDelta,
    };
  }
}
