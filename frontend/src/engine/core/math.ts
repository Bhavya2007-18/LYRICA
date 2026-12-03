import type { AudioFeatures } from "@/types/contracts";

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function normalizedProgress(
  t: number,
  t0: number,
  t1: number,
): number {
  if (!Number.isFinite(t) || !Number.isFinite(t0) || !Number.isFinite(t1)) {
    return 0;
  }
  const span = t1 - t0;
  if (span <= 0) return t >= t0 ? 1 : 0;
  return clamp((t - t0) / span, 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = normalizedProgress(x, edge0, edge1);
  return t * t * (3 - 2 * t);
}

/** Deterministic Mulberry32 PRNG for reproducible particle and botanical variation. */
export function createSeededRandom(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export const ZERO_AUDIO_FEATURES: AudioFeatures = Object.freeze({
  bass: 0,
  mid: 0,
  treble: 0,
  amplitude: 0,
  energy: 0,
  beatImpulse: 0,
  dynamicDelta: 0,
});
