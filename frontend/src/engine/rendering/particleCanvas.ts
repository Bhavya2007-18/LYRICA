import type { AudioFeatures, VisualizerSettings } from "@/types/contracts";
import { clamp, createSeededRandom } from "@/engine/core/math";
import type { PaletteTokens, PresetDefinition } from "@/engine/scenes/presets";

interface PooledParticle {
  xNorm: number; // 0..1 base horizontal anchor
  yNorm: number; // 0..1 base vertical anchor
  size: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  rotSpeed: number;
  colorIdx: number;
  depth: number; // 0.35..1.0 parallax depth
}

const MAX_POOL = 96;

/**
 * High-performance pooled Canvas 2D renderer for drifting rose petals,
 * luminous pollen, crimson embers, and atmospheric obsidian lighting.
 * Computes positions purely from (time, seed) + smooth audio modulation so
 * timeline scrubbing always produces deterministic frames with zero allocations.
 */
export class ParticleCanvasRenderer {
  private ctx: CanvasRenderingContext2D | null = null;
  private pool: PooledParticle[] = [];
  private activeSeed = -1;
  private width = 1;
  private height = 1;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.rebuildPool(42);
  }

  private rebuildPool(seed: number): void {
    if (this.activeSeed === seed && this.pool.length === MAX_POOL) return;
    this.activeSeed = seed;
    const rng = createSeededRandom(seed + 1337);
    if (this.pool.length === 0) {
      for (let i = 0; i < MAX_POOL; i++) {
        this.pool.push({
          xNorm: 0,
          yNorm: 0,
          size: 8,
          speedY: 0.04,
          driftAmp: 24,
          driftFreq: 0.7,
          phase: 0,
          rotSpeed: 0.6,
          colorIdx: 0,
          depth: 0.7,
        });
      }
    }
    for (let i = 0; i < MAX_POOL; i++) {
      const p = this.pool[i];
      p.xNorm = rng();
      p.yNorm = rng();
      p.depth = 0.35 + rng() * 0.65;
      p.size = (5 + rng() * 11) * p.depth;
      p.speedY = (0.018 + rng() * 0.036) * p.depth;
      p.driftAmp = (18 + rng() * 54) * p.depth;
      p.driftFreq = 0.35 + rng() * 0.85;
      p.phase = rng() * Math.PI * 2;
      p.rotSpeed = (rng() - 0.5) * 1.4;
      p.colorIdx = i % 3;
    }
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  render(params: {
    time: number;
    seed: number;
    density: number;
    speed: number;
    preset: PresetDefinition;
    palette: PaletteTokens;
    audio: AudioFeatures;
    settings: VisualizerSettings;
  }): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const { time, seed, density, speed, preset, palette, audio, settings } =
      params;
    this.rebuildPool(seed);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Deep uninterrupted obsidian background
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Restrained radial atmospheric luminance modulated by musical energy
    const atmo = clamp(
      settings.atmosphere *
        (0.65 +
          audio.energy *
            0.65 *
            (settings.reducedMotion ? 0 : settings.audioReactivity)),
      0,
      1.2,
    );
    if (atmo > 0.02) {
      const cx = this.width * (0.5 + Math.sin(time * 0.12) * 0.06);
      const cy = this.height * (0.46 + Math.cos(time * 0.1) * 0.04);
      const radius = Math.max(this.width, this.height) * (0.52 + audio.bass * 0.14);
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      grad.addColorStop(0, palette.atmosphereGlow);
      grad.addColorStop(0.55, "rgba(29, 99, 255, 0.045)");
      grad.addColorStop(1, "rgba(5, 5, 6, 0)");
      ctx.globalAlpha = clamp(atmo, 0, 1);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 3. Subtle audio-reactive organic pulse rings in Organic Pulse preset
    if (preset.id === "organic-pulse" && !settings.reducedMotion) {
      const pulseR =
        Math.min(this.width, this.height) *
        (0.24 + audio.bass * 0.12 * settings.audioReactivity);
      ctx.save();
      ctx.strokeStyle = palette.stemPrimary;
      ctx.globalAlpha = 0.14 + audio.beatImpulse * 0.22;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(this.width * 0.5, this.height * 0.48, pulseR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = palette.flowerPrimary;
      ctx.globalAlpha = 0.1 + audio.mid * 0.18;
      ctx.beginPath();
      ctx.arc(
        this.width * 0.5,
        this.height * 0.48,
        pulseR * 1.28 + Math.sin(time * 1.2) * 8,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.restore();
    }

    // 4. Deterministic pooled botanical particles
    const count = settings.reducedMotion
      ? Math.min(8, density)
      : clamp(density, 0, MAX_POOL);
    const effectiveSpeed = settings.reducedMotion ? 0.05 : Math.max(0.05, speed);
    const reactivity = settings.reducedMotion
      ? 0
      : settings.audioReactivity * preset.audioMotionMultiplier;
    const burst = audio.beatImpulse * reactivity;
    const bassWind = audio.bass * reactivity * 36;

    for (let i = 0; i < count; i++) {
      const p = this.pool[i];
      const flowT = time * effectiveSpeed;

      // Vertical wrap: petals drift gently down, embers/pollen rise softly
      const rises = preset.particleStyle === "embers" || preset.particleStyle === "pollen";
      const rawY = rises
        ? p.yNorm - flowT * p.speedY
        : p.yNorm + flowT * p.speedY;
      const wrappedY = ((rawY % 1) + 1) % 1;
      const y = -30 + wrappedY * (this.height + 60);

      const sway =
        Math.sin(time * p.driftFreq + p.phase) * p.driftAmp +
        Math.cos(time * 0.45 + p.phase) * bassWind * p.depth;
      const x = ((p.xNorm * this.width + sway) % (this.width + 60) + (this.width + 60)) % (this.width + 60) - 30;

      const angle = p.phase + time * p.rotSpeed + burst * 0.4;
      const tumble = 0.55 + 0.45 * Math.sin(time * 1.4 + p.phase * 2);
      const size = p.size * (1 + burst * 0.25);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.globalAlpha = clamp(p.depth * 0.72 + burst * 0.16, 0.12, 0.9);
      ctx.fillStyle = palette.particleColors[p.colorIdx];

      if (preset.particleStyle === "petals") {
        // Sculpted curved rose petal silhouette
        ctx.scale(1, tumble);
        ctx.beginPath();
        ctx.moveTo(0, -size);
        ctx.bezierCurveTo(size * 0.9, -size * 0.6, size * 0.85, size * 0.65, 0, size);
        ctx.bezierCurveTo(-size * 0.85, size * 0.65, -size * 0.9, -size * 0.6, 0, -size);
        ctx.fill();
      } else if (preset.particleStyle === "embers") {
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 0.28, size * 0.75, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Soft luminescent pollen / minimalist gallery mote
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.2, size * 0.26), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.globalAlpha = 1;
  }

  destroy(): void {
    this.ctx = null;
  }
}
