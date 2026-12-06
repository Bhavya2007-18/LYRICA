import type {
  AudioFeatures,
  VisualizerSettings,
} from "@/types/contracts";
import { clamp, normalizedProgress } from "@/engine/core/math";
import { easings } from "@/engine/motion/easings";
import type { PaletteTokens } from "@/engine/scenes/presets";
import type { CursorSnapshot } from "@/lyrics/timeline/timelineCursor";
import {
  buildLineGardenLayout,
  sampleCubic,
  type CubicCurve,
  type GardenShoot,
  type LineGardenLayout,
} from "./gardenModel";

/**
 * Type Garden-inspired Canvas 2D Generative Typography Layer.
 *
 * Purely deterministic from (t, cursorSnapshot):
 * - Syllables/words ink in with stroke-draw -> ivory fill at actual vocal onsets
 * - Organic cobalt stems, veined leaves, buds, and multi-layered crimson roses
 *   sprout directly from letterform anchors, scaled by syllable duration
 * - Line end trims growth cleanly; line exit withers and scatters petals
 * - Supports high-resolution PNG and standalone SVG poster export
 */
export class TypeGardenLayer {
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private layoutCache = new Map<string, LineGardenLayout>();
  private lastRenderedLayout: LineGardenLayout | null = null;
  private lastPalette: PaletteTokens | null = null;
  private lastTime = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d");
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, Math.floor(width));
    this.height = Math.max(320, Math.floor(height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.layoutCache.clear();
  }

  clearCache(): void {
    this.layoutCache.clear();
  }

  private getFontSpec(fontSize: number, settings: VisualizerSettings): string {
    const style = settings.typographyStyle === "serif-italic" ? "italic" : "normal";
    const family =
      settings.typographyStyle === "serif-editorial"
        ? '"Playfair Display", Georgia, serif'
        : '"Cormorant Garamond", Georgia, serif';
    return `${style} 300 ${fontSize}px ${family}`;
  }

  private getOrBuildLayout(
    snapshot: CursorSnapshot,
    settings: VisualizerSettings,
  ): LineGardenLayout | null {
    const line = snapshot.activeLine;
    if (!line || !this.ctx) return null;

    const key = `${line.id}:${line.text}:${this.width}x${this.height}:${settings.typographyStyle}:${settings.floralScale.toFixed(2)}:${settings.visualDensity.toFixed(2)}`;
    const cached = this.layoutCache.get(key);
    if (cached) return cached;

    const ctx = this.ctx;
    const built = buildLineGardenLayout({
      line,
      viewportWidth: this.width,
      viewportHeight: this.height,
      measureTextWidth: (text, fontSize) => {
        ctx.font = this.getFontSpec(fontSize, settings);
        return ctx.measureText(text).width;
      },
      floralScale: settings.floralScale,
      visualDensity: settings.visualDensity,
    });

    if (this.layoutCache.size > 120) this.layoutCache.clear();
    this.layoutCache.set(key, built);
    return built;
  }

  render(params: {
    time: number;
    snapshot: CursorSnapshot;
    palette: PaletteTokens;
    audio: AudioFeatures;
    settings: VisualizerSettings;
  }): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const { time, snapshot, palette, audio, settings } = params;
    this.lastPalette = palette;
    this.lastTime = time;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const layout = this.getOrBuildLayout(snapshot, settings);
    this.lastRenderedLayout = layout;

    if (!layout || !snapshot.activeLine) {
      // Instrumental resting state: whisper upcoming line subtly at bottom
      if (snapshot.nextLine) {
        ctx.save();
        ctx.font = `italic 300 18px "Cormorant Garamond", Georgia, serif`;
        ctx.fillStyle = palette.mutedText;
        ctx.textAlign = "center";
        ctx.globalAlpha = 0.55;
        ctx.fillText(snapshot.nextLine.text, this.width * 0.5, this.height * 0.82);
        ctx.restore();
      }
      return;
    }

    const line = snapshot.activeLine;
    const exitP = normalizedProgress(time, line.end, line.end + 0.45);
    const wither = easings.easeInOutCubic(exitP);
    const lineAlpha = clamp(1 - wither, 0, 1);
    if (lineAlpha <= 0.01) return;

    const motionMult = settings.reducedMotion ? 0.15 : settings.animationIntensity;
    const reactivity = settings.reducedMotion ? 0 : settings.audioReactivity;
    const swayGlobal = (1 + audio.bass * 1.4 * reactivity) * motionMult;

    // 1. Back botanical shoots sprouting behind typography
    for (const unit of layout.units) {
      const growthP = this.computeUnitGrowth(time, unit.start, unit.end, settings);
      if (growthP <= 0.01) continue;
      for (const shoot of unit.shoots) {
        if (shoot.depth !== "back") continue;
        this.drawShoot(
          ctx,
          shoot,
          growthP,
          wither,
          lineAlpha,
          time,
          swayGlobal,
          audio,
          reactivity,
          palette,
        );
      }
    }

    // 2. Kinetic serif letterforms (stroke-draw ink reveal -> solid warm ivory)
    ctx.save();
    ctx.font = this.getFontSpec(layout.fontSize, settings);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";

    for (const unit of layout.units) {
      const enterP = normalizedProgress(
        time,
        unit.start - 0.06,
        unit.start + Math.min(0.28, Math.max(0.1, unit.duration * 0.7)),
      );
      const revealed = easings.easeOutCubic(enterP);
      const isCurrent = time >= unit.start - 0.04 && time <= unit.end + 0.08;
      const activePhase = normalizedProgress(time, unit.start, unit.end);
      const emphasis = isCurrent ? Math.sin(activePhase * Math.PI) : 0;

      const liftY =
        (1 - revealed) * 14 * motionMult -
        emphasis * 3.5 * motionMult -
        wither * 12 * motionMult;
      const alpha = clamp((0.16 + 0.84 * revealed) * lineAlpha, 0, 1);

      ctx.save();
      ctx.translate(unit.x, unit.y + liftY);
      const scale =
        1 +
        emphasis * 0.045 * motionMult +
        audio.beatImpulse * 0.02 * reactivity;
      if (scale !== 1) {
        ctx.translate(unit.width * 0.5, -layout.fontSize * 0.3);
        ctx.scale(scale, scale);
        ctx.translate(-unit.width * 0.5, layout.fontSize * 0.3);
      }

      // Delicate stroke-outline draw as the syllable enters
      if (revealed > 0.02 && revealed < 0.92) {
        ctx.strokeStyle = palette.ivory;
        ctx.globalAlpha = clamp(revealed * 0.65 * lineAlpha, 0, 1);
        ctx.lineWidth = 0.9;
        ctx.strokeText(unit.text, 0, 0);
      }

      // Main ivory glyph fill with subtle crimson aura on sustained/active syllables
      ctx.globalAlpha = alpha;
      ctx.fillStyle = palette.ivory;
      if (emphasis > 0.2) {
        ctx.shadowColor = palette.flowerPrimary;
        ctx.shadowBlur = Math.round(22 * emphasis);
      } else {
        ctx.shadowColor = "rgba(0,0,0,0.65)";
        ctx.shadowBlur = 16;
      }
      ctx.fillText(unit.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();

    // 3. Front botanical tendrils weaving OVER the letterforms for print-poster depth
    for (const unit of layout.units) {
      const growthP = this.computeUnitGrowth(time, unit.start, unit.end, settings);
      if (growthP <= 0.01) continue;
      for (const shoot of unit.shoots) {
        if (shoot.depth !== "front") continue;
        this.drawShoot(
          ctx,
          shoot,
          growthP,
          wither,
          lineAlpha,
          time,
          swayGlobal,
          audio,
          reactivity,
          palette,
        );
      }
    }

    // 4. Upcoming lyric preview whisper
    if (snapshot.nextLine) {
      ctx.save();
      ctx.font = `300 13px Inter, system-ui, sans-serif`;
      ctx.fillStyle = palette.mutedText;
      ctx.textAlign = "center";
      ctx.globalAlpha = clamp(0.42 * lineAlpha, 0, 0.45);
      ctx.fillText(
        snapshot.nextLine.text.toUpperCase(),
        this.width * 0.5,
        this.height * 0.84,
      );
      ctx.restore();
    }

    // 5. Honest indicator when timing is estimated line-level only
    if (layout.isEstimatedOnly) {
      ctx.save();
      ctx.font = `400 10px ui-monospace, monospace`;
      ctx.fillStyle = palette.mutedText;
      ctx.textAlign = "right";
      ctx.globalAlpha = 0.55;
      ctx.fillText("ESTIMATED LINE TIMING", this.width - 28, this.height - 96);
      ctx.restore();
    }
  }

  private computeUnitGrowth(
    time: number,
    start: number,
    end: number,
    settings: VisualizerSettings,
  ): number {
    if (time < start - 0.08) return 0;
    const growDur = Math.max(0.32, Math.min(1.6, (end - start) * 1.35 + 0.3));
    const raw = normalizedProgress(time, start - 0.05, start + growDur);
    return settings.reducedMotion ? raw : easings.easeOutQuart(raw);
  }

  private drawShoot(
    ctx: CanvasRenderingContext2D,
    shoot: GardenShoot,
    growth: number,
    wither: number,
    lineAlpha: number,
    time: number,
    swayGlobal: number,
    audio: AudioFeatures,
    reactivity: number,
    palette: PaletteTokens,
  ): void {
    const sway = Math.sin(time * 1.15 + shoot.phase) * 7 * swayGlobal;
    const stem = this.swayCurve(shoot.stem, sway, wither);

    // Draw partial cubic Bezier up to `growth` (0..1)
    ctx.save();
    ctx.globalAlpha = clamp(0.92 * lineAlpha, 0, 1);
    ctx.strokeStyle = palette.stemPrimary;
    ctx.lineWidth = shoot.strokeWidth;
    ctx.lineCap = "round";
    this.strokePartialCubic(ctx, stem, growth);

    // Secondary curling tendril
    if (shoot.branch && growth > 0.45) {
      const bGrowth = clamp((growth - 0.45) / 0.55, 0, 1);
      const bCurve = this.swayCurve(shoot.branch, sway * 0.8, wither);
      ctx.strokeStyle = palette.stemAccent;
      ctx.lineWidth = Math.max(0.9, shoot.strokeWidth * 0.68);
      this.strokePartialCubic(ctx, bCurve, bGrowth);
    }

    // Unfolding veined leaves along the grown stem
    for (const leaf of shoot.leaves) {
      if (growth < leaf.tOnStem) continue;
      const leafGrow = easings.easeOutCubic(
        clamp((growth - leaf.tOnStem) / 0.28, 0, 1),
      );
      const pt = sampleCubic(stem, leaf.tOnStem);
      const leafAngle = pt.angle + leaf.side * leaf.angleOffset;
      const len = leaf.length * leafGrow;
      const wid = leaf.width * leafGrow;

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(leafAngle);
      ctx.fillStyle = palette.stemPrimary;
      ctx.globalAlpha = clamp(0.28 * lineAlpha * leafGrow, 0, 0.4);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.5, -wid, len, 0);
      ctx.quadraticCurveTo(len * 0.5, wid, 0, 0);
      ctx.fill();

      ctx.strokeStyle = palette.stemAccent;
      ctx.globalAlpha = clamp(0.85 * lineAlpha * leafGrow, 0, 1);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Terminal rose bloom or scarlet bud
    if (growth > 0.65 && (shoot.hasRose || shoot.hasBud)) {
      const bloomP = easings.organicBloom(clamp((growth - 0.65) / 0.35, 0, 1));
      const tip = sampleCubic(stem, Math.min(1, growth));
      const r =
        shoot.roseRadius *
        bloomP *
        (1 + audio.beatImpulse * 0.14 * reactivity);

      ctx.save();
      // During Backspace-wither exit, petals gently detach and descend
      ctx.translate(tip.x, tip.y + wither * 26);
      ctx.rotate(tip.angle + shoot.phase + wither * 0.6);

      if (shoot.hasRose) {
        // Outer crimson petals
        for (let p = 0; p < shoot.petalCount; p++) {
          const a = (p / shoot.petalCount) * Math.PI * 2;
          const scatter = wither * 18;
          ctx.save();
          ctx.rotate(a);
          ctx.translate(scatter, 0);
          ctx.fillStyle = p % 2 === 0 ? palette.flowerPrimary : palette.flowerDeep;
          ctx.strokeStyle = palette.flowerHighlight;
          ctx.lineWidth = 0.7;
          ctx.globalAlpha = clamp(0.9 * lineAlpha, 0, 1);
          ctx.beginPath();
          ctx.ellipse(r * 0.42, 0, r * 0.55, r * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        // Inner velvet highlight core
        ctx.fillStyle = palette.flowerHighlight;
        ctx.globalAlpha = clamp(0.85 * lineAlpha, 0, 1);
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Closed scarlet rosebud
        ctx.fillStyle = palette.flowerPrimary;
        ctx.strokeStyle = palette.flowerHighlight;
        ctx.lineWidth = 0.8;
        ctx.globalAlpha = clamp(0.92 * lineAlpha, 0, 1);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(r * 0.65, -r * 0.55, r * 1.15, 0);
        ctx.quadraticCurveTo(r * 0.65, r * 0.55, 0, 0);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  private swayCurve(c: CubicCurve, sway: number, wither: number): CubicCurve {
    const droop = wither * 22;
    return {
      x0: c.x0,
      y0: c.y0,
      cx1: c.cx1 + sway * 0.35,
      cy1: c.cy1 + droop * 0.3,
      cx2: c.cx2 + sway * 0.75,
      cy2: c.cy2 + droop * 0.65,
      x1: c.x1 + sway,
      y1: c.y1 + droop,
    };
  }

  private strokePartialCubic(
    ctx: CanvasRenderingContext2D,
    c: CubicCurve,
    progress: number,
  ): void {
    const steps = 16;
    const maxT = clamp(progress, 0, 1);
    ctx.beginPath();
    ctx.moveTo(c.x0, c.y0);
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * maxT;
      const pt = sampleCubic(c, t);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  }

  /** Export the current rendered garden frame as a PNG data URL. */
  exportPng(backgroundColor = "#050506"): string {
    const out = document.createElement("canvas");
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    const octx = out.getContext("2d");
    if (!octx) return this.canvas.toDataURL("image/png");
    octx.fillStyle = backgroundColor;
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(this.canvas, 0, 0);
    return out.toDataURL("image/png");
  }

  /** Export the currently active lyric garden composition as a standalone SVG poster. */
  exportSvg(): string {
    const layout = this.lastRenderedLayout;
    const pal = this.lastPalette;
    const bg = pal?.background ?? "#050506";
    const ivory = pal?.ivory ?? "#f4efe6";
    const stem = pal?.stemPrimary ?? "#1d63ff";
    const flower = pal?.flowerPrimary ?? "#dc1e35";

    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}">`,
      `<rect width="100%" height="100%" fill="${bg}"/>`,
    ];

    if (layout) {
      for (const u of layout.units) {
        for (const sh of u.shoots) {
          const c = sh.stem;
          parts.push(
            `<path d="M ${c.x0.toFixed(1)} ${c.y0.toFixed(1)} C ${c.cx1.toFixed(1)} ${c.cy1.toFixed(1)}, ${c.cx2.toFixed(1)} ${c.cy2.toFixed(1)}, ${c.x1.toFixed(1)} ${c.y1.toFixed(1)}" fill="none" stroke="${stem}" stroke-width="${sh.strokeWidth.toFixed(1)}" stroke-linecap="round"/>`,
          );
          if (sh.hasRose || sh.hasBud) {
            parts.push(
              `<circle cx="${c.x1.toFixed(1)}" cy="${c.y1.toFixed(1)}" r="${sh.roseRadius.toFixed(1)}" fill="${flower}" fill-opacity="0.88"/>`,
            );
          }
        }
      }
      for (const u of layout.units) {
        const escaped = u.text
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        parts.push(
          `<text x="${u.x.toFixed(1)}" y="${u.y.toFixed(1)}" fill="${ivory}" font-family="Cormorant Garamond, Georgia, serif" font-size="${layout.fontSize}" font-weight="300">${escaped}</text>`,
        );
      }
    }

    parts.push("</svg>");
    return parts.join("\n");
  }

  destroy(): void {
    this.layoutCache.clear();
    this.ctx = null;
  }
}
