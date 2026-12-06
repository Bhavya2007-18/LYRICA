import type {
  AudioFeatures,
  LyricsDocument,
  PlaybackClock,
  ScenePlan,
  VisualizerSettings,
} from "@/types/contracts";
import { getBotanicalAsset } from "@/engine/assets/botanicalRegistry";
import { ZERO_AUDIO_FEATURES } from "@/engine/core/math";
import {
  DEFAULT_VISUALIZER_SETTINGS,
  type PaletteTokens,
} from "@/engine/scenes/presets";
import { buildDefaultScenesFromLyrics } from "@/engine/scenes/sceneManager";
import { evaluateFrame, type EvaluatedFrame, type EvaluatedRenderElement } from "@/engine/timeline/evaluator";
import { TypeGardenLayer } from "@/engine/typeGarden/typeGardenLayer";
import { clearTypographyCache } from "@/engine/typography/layout";
import { LyricEventDispatcher } from "@/lyrics/timeline/eventDispatcher";
import { LyricTimeline } from "@/lyrics/timeline/lyricTimeline";
import { TimelineCursor } from "@/lyrics/timeline/timelineCursor";
import { FrameDiagnostics } from "./diagnostics";
import { ParticleCanvasRenderer } from "./particleCanvas";

const SVG_NS = "http://www.w3.org/2000/svg";

interface MountedIllustrationNode {
  group: SVGGElement;
  assetId: string;
  paletteId: string;
  layer: "back" | "front";
  outerBloom: SVGElement | null;
  midBloom: SVGElement | null;
  innerBloom: SVGElement | null;
  growPaths: Array<{ el: SVGGeometryElement; len: number }>;
}

/**
 * Pure TypeScript Visualizer Runtime — zero React imports, zero per-frame React state updates.
 * Owns the single requestAnimationFrame loop, ResizeObserver, pooled Canvas 2D particle layer,
 * layered SVG botanical illustrations (back & front of typography), and kinetic serif typography.
 */
export class VisualizerRuntime {
  private container: HTMLElement;
  private canvasEl: HTMLCanvasElement;
  private particleRenderer: ParticleCanvasRenderer;
  private gardenCanvasEl: HTMLCanvasElement;
  private gardenLayer: TypeGardenLayer;
  private backSvg: SVGSVGElement;
  private frontSvg: SVGSVGElement;
  private editorialFrameEl: HTMLDivElement;
  private lyricLayerEl: HTMLDivElement;
  private lyricInnerEl: HTMLDivElement;
  private upcomingEl: HTMLDivElement;
  private diagnosticsEl: HTMLDivElement;
  private resizeObserver: ResizeObserver;

  private clock: PlaybackClock | null = null;
  private audioProvider: (() => AudioFeatures) | null = null;
  private lyrics: LyricsDocument | null = null;
  private timeline: LyricTimeline = new LyricTimeline(null);
  private cursor: TimelineCursor = new TimelineCursor(this.timeline);
  private dispatcher: LyricEventDispatcher = new LyricEventDispatcher();
  private scenes: ScenePlan[] = [];
  private settings: VisualizerSettings = { ...DEFAULT_VISUALIZER_SETTINGS };

  private viewport = { width: 1280, height: 720 };
  private rafId: number | null = null;
  private diagnostics = new FrameDiagnostics();
  private lastDiagPaintMs = 0;

  // Cached DOM nodes to avoid per-frame DOM reconstruction
  private mountedIllustrations = new Map<string, MountedIllustrationNode>();
  private renderedLineKey = "";
  private renderedWordSpans: HTMLSpanElement[] = [];
  private renderedWordCharSpans: HTMLSpanElement[][] = [];

  private onFrameListeners = new Set<(time: number, frame: EvaluatedFrame) => void>();

  constructor(container: HTMLElement) {
    this.container = container;
    this.container.style.position = "relative";
    this.container.style.overflow = "hidden";
    this.container.style.backgroundColor = "#050506";

    // Layer 0: Pooled Canvas 2D background + petals
    this.canvasEl = document.createElement("canvas");
    Object.assign(this.canvasEl.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: "0",
    });
    this.container.appendChild(this.canvasEl);
    this.particleRenderer = new ParticleCanvasRenderer(this.canvasEl);

    // Layer 1: Back botanical SVG layer (behind typography)
    this.backSvg = this.createSvgLayer("1");
    this.container.appendChild(this.backSvg);

    // Subtle gallery framing border (visible in Botanical Noir, Kinetic Type, Minimal Cinema)
    this.editorialFrameEl = document.createElement("div");
    Object.assign(this.editorialFrameEl.style, {
      position: "absolute",
      inset: "22px",
      border: "1px solid rgba(244, 239, 230, 0.08)",
      pointerEvents: "none",
      zIndex: "2",
      transition: "opacity 400ms ease",
    });
    this.container.appendChild(this.editorialFrameEl);

    // Layer 2: Kinetic Editorial Typography layer
    this.lyricLayerEl = document.createElement("div");
    Object.assign(this.lyricLayerEl.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      zIndex: "3",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
    });

    this.lyricInnerEl = document.createElement("div");
    Object.assign(this.lyricInnerEl.style, {
      position: "absolute",
      transform: "translate(-50%, -50%)",
      willChange: "transform, opacity",
      lineHeight: "1.06",
      fontWeight: "300",
      textShadow: "0 12px 42px rgba(0, 0, 0, 0.72)",
    });
    this.lyricLayerEl.appendChild(this.lyricInnerEl);

    this.upcomingEl = document.createElement("div");
    Object.assign(this.upcomingEl.style, {
      position: "absolute",
      bottom: "15%",
      left: "50%",
      transform: "translateX(-50%)",
      maxWidth: "70vw",
      textAlign: "center",
      fontSize: "0.95rem",
      letterSpacing: "0.14em",
      textTransform: "uppercase",
      opacity: "0",
      transition: "opacity 350ms ease",
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
    });
    this.lyricLayerEl.appendChild(this.upcomingEl);
    this.container.appendChild(this.lyricLayerEl);

    // Layer 3: Front botanical SVG layer (vines & buds weaving OVER typography)
    this.frontSvg = this.createSvgLayer("4");
    this.container.appendChild(this.frontSvg);

    // Layer 3b: Type Garden Canvas layer (active when preset === "type-garden")
    this.gardenCanvasEl = document.createElement("canvas");
    Object.assign(this.gardenCanvasEl.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: "5",
      display: "none",
    });
    this.container.appendChild(this.gardenCanvasEl);
    this.gardenLayer = new TypeGardenLayer(this.gardenCanvasEl);

    // Diagnostics HUD overlay (updated at 4Hz directly via DOM)
    this.diagnosticsEl = document.createElement("div");
    Object.assign(this.diagnosticsEl.style, {
      position: "absolute",
      top: "14px",
      left: "14px",
      zIndex: "20",
      padding: "6px 10px",
      background: "rgba(5, 5, 6, 0.82)",
      border: "1px solid rgba(244, 239, 230, 0.16)",
      color: "#f4efe6",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: "11px",
      letterSpacing: "0.04em",
      pointerEvents: "none",
      display: "none",
    });
    this.container.appendChild(this.diagnosticsEl);

    this.measureViewport();
    this.resizeObserver = new ResizeObserver(() => {
      this.measureViewport();
      clearTypographyCache();
      this.renderOnce();
    });
    this.resizeObserver.observe(this.container);
  }

  private createSvgLayer(zIndex: string): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    Object.assign(svg.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      overflow: "visible",
      zIndex,
    });
    return svg;
  }

  private measureViewport(): void {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || window.innerWidth || 1280));
    const h = Math.max(320, Math.round(rect.height || window.innerHeight || 720));
    this.viewport = { width: w, height: h };
    this.particleRenderer.resize(w, h);
    this.gardenLayer.resize(w, h);
    this.backSvg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    this.frontSvg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  }

  setClock(clock: PlaybackClock): void {
    this.clock = clock;
    this.renderOnce();
  }

  setAudioProvider(provider: (() => AudioFeatures) | null): void {
    this.audioProvider = provider;
  }

  setLyrics(lyrics: LyricsDocument | null, scenes?: ScenePlan[] | null): void {
    this.lyrics = lyrics;
    this.timeline = new LyricTimeline(lyrics);
    this.cursor = new TimelineCursor(this.timeline);
    this.dispatcher.reset();
    this.gardenLayer.clearCache();
    this.scenes =
      scenes && scenes.length > 0
        ? scenes
        : buildDefaultScenesFromLyrics(lyrics);
    this.renderedLineKey = "";
    this.renderOnce();
  }

  exportGardenPng(): string {
    return this.gardenLayer.exportPng();
  }

  exportGardenSvg(): string {
    return this.gardenLayer.exportSvg();
  }

  setScenes(scenes: ScenePlan[]): void {
    this.scenes =
      scenes.length > 0 ? scenes : buildDefaultScenesFromLyrics(this.lyrics);
    this.renderOnce();
  }

  setSettings(settings: VisualizerSettings): void {
    this.settings = { ...settings };
    this.diagnosticsEl.style.display = settings.showDiagnostics ? "block" : "none";
    this.renderedLineKey = "";
    this.renderOnce();
  }

  subscribeFrame(fn: (time: number, frame: EvaluatedFrame) => void): () => void {
    this.onFrameListeners.add(fn);
    return () => this.onFrameListeners.delete(fn);
  }

  start(): void {
    if (this.rafId !== null) return;
    this.diagnostics.reset();
    const tick = (nowMs: number) => {
      this.diagnostics.recordFrame(nowMs);
      this.renderOnce(nowMs);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  renderAt(timeSeconds: number): EvaluatedFrame {
    const audio = this.audioProvider ? this.audioProvider() : ZERO_AUDIO_FEATURES;
    const frame = evaluateFrame({
      time: timeSeconds,
      lyrics: this.lyrics,
      scenes: this.scenes,
      settings: this.settings,
      audio,
      viewport: this.viewport,
    });
    this.paintFrame(frame, audio, performance.now());
    return frame;
  }

  renderOnce(nowMs = performance.now()): void {
    const snapshot = this.clock?.getSnapshot();
    const t = snapshot?.currentTime ?? 0;
    const audio =
      this.audioProvider && (snapshot?.isPlaying ?? true)
        ? this.audioProvider()
        : ZERO_AUDIO_FEATURES;

    const frame = evaluateFrame({
      time: t,
      lyrics: this.lyrics,
      scenes: this.scenes,
      settings: this.settings,
      audio,
      viewport: this.viewport,
    });

    this.paintFrame(frame, audio, nowMs);
    for (const listener of this.onFrameListeners) {
      listener(t, frame);
    }
  }

  private paintFrame(
    frame: EvaluatedFrame,
    audio: AudioFeatures,
    nowMs: number,
  ): void {
    // 1. Pooled Canvas 2D backdrop + drifting botanical petals
    this.particleRenderer.render({
      time: frame.time,
      seed: frame.particleSeed,
      density: frame.particleDensity,
      speed: frame.particleSpeed,
      preset: frame.preset,
      palette: frame.palette,
      audio,
      settings: this.settings,
    });

    // 2. Editorial frame border
    this.editorialFrameEl.style.opacity = frame.preset.showEditorialFrame
      ? "1"
      : "0";

    // 3. Layered SVG botanical artwork
    this.syncIllustrations(frame.illustrations, frame.palette);

    // 4. Typography Layer: Type Garden Canvas mode OR Editorial DOM mode
    const isTypeGarden = this.settings.preset === "type-garden";
    this.gardenCanvasEl.style.display = isTypeGarden ? "block" : "none";
    this.lyricLayerEl.style.display = isTypeGarden ? "none" : "flex";

    const cursorSnap = this.cursor.at(frame.time);
    this.dispatcher.update(
      cursorSnap,
      Boolean(this.clock?.getSnapshot().isSeeking),
    );

    if (isTypeGarden) {
      this.gardenLayer.render({
        time: frame.time,
        snapshot: cursorSnap,
        palette: frame.palette,
        audio,
        settings: this.settings,
      });
    } else {
      this.syncTypography(frame);
    }

    // 5. Throttled diagnostics HUD (4Hz direct textContent)
    if (this.settings.showDiagnostics && nowMs - this.lastDiagPaintMs > 250) {
      this.lastDiagPaintMs = nowMs;
      const d = this.diagnostics.getSnapshot();
      this.diagnosticsEl.textContent = `${d.fps} FPS | avg ${d.avgFrameMs}ms | p95 ${d.p95FrameMs}ms | max ${d.maxFrameMs}ms | t=${frame.time.toFixed(2)}s`;
    }
  }

  private syncIllustrations(
    items: EvaluatedRenderElement[],
    palette: PaletteTokens,
  ): void {
    const activeKeys = new Set<string>();

    for (const item of items) {
      activeKeys.add(item.key);
      let node = this.mountedIllustrations.get(item.key);

      if (
        !node ||
        node.assetId !== item.element.asset ||
        node.paletteId !== palette.id ||
        node.layer !== item.transform.layer
      ) {
        if (node) node.group.remove();
        node = this.mountIllustration(item, palette);
        this.mountedIllustrations.set(item.key, node);
      }

      const { definition } = getBotanicalAsset(item.element.asset);
      const { transform } = item;
      const ox = definition.width * definition.anchorX;
      const oy = definition.height * definition.anchorY;

      const tx = item.x + transform.translateX;
      const ty = item.y + transform.translateY;

      node.group.setAttribute(
        "transform",
        `translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) rotate(${transform.rotation.toFixed(2)}) scale(${transform.scale.toFixed(3)}) translate(${(-ox).toFixed(1)}, ${(-oy).toFixed(1)})`,
      );
      node.group.style.opacity = transform.opacity.toFixed(3);

      // Animate concentric rose blooming layers
      if (node.outerBloom) {
        const s = 0.55 + 0.45 * transform.bloomProgress;
        node.outerBloom.style.transform = `scale(${s.toFixed(3)})`;
      }
      if (node.midBloom) {
        const s = 0.42 + 0.58 * Math.min(1.08, transform.bloomProgress * 1.05);
        node.midBloom.style.transform = `scale(${s.toFixed(3)})`;
      }
      if (node.innerBloom) {
        const s = 0.35 + 0.65 * transform.bloomProgress;
        node.innerBloom.style.transform = `scale(${s.toFixed(3)})`;
      }

      // Animate calligraphic cobalt vine stroke growth
      for (const gp of node.growPaths) {
        const dashOffset = gp.len * (1 - transform.drawProgress);
        gp.el.style.strokeDasharray = `${gp.len}`;
        gp.el.style.strokeDashoffset = `${dashOffset.toFixed(1)}`;
      }
    }

    // Remove stale scene elements cleanly
    for (const [key, node] of this.mountedIllustrations.entries()) {
      if (!activeKeys.has(key)) {
        node.group.remove();
        this.mountedIllustrations.delete(key);
      }
    }
  }

  private mountIllustration(
    item: EvaluatedRenderElement,
    palette: PaletteTokens,
  ): MountedIllustrationNode {
    const { definition } = getBotanicalAsset(item.element.asset);
    const uid = item.key.replace(/[^a-zA-Z0-9_-]/g, "_");
    const group = document.createElementNS(SVG_NS, "g");
    group.innerHTML = definition.buildMarkup(palette, uid);

    const targetSvg =
      item.transform.layer === "front" ? this.frontSvg : this.backSvg;
    targetSvg.appendChild(group);

    const growPaths: Array<{ el: SVGGeometryElement; len: number }> = [];
    group.querySelectorAll("[data-grow-path]").forEach((el) => {
      const lenAttr = Number(el.getAttribute("data-grow-len") || "260");
      growPaths.push({ el: el as SVGGeometryElement, len: lenAttr });
    });

    return {
      group,
      assetId: item.element.asset,
      paletteId: palette.id,
      layer: item.transform.layer,
      outerBloom: group.querySelector('[data-bloom="outer"]'),
      midBloom: group.querySelector('[data-bloom="mid"]'),
      innerBloom: group.querySelector('[data-bloom="inner"]'),
      growPaths,
    };
  }

  private syncTypography(frame: EvaluatedFrame): void {
    const { lyricState, layout, palette, preset } = frame;
    const { textBox } = layout;

    const basePx = layout.isCompact
      ? Math.max(30, Math.min(46, this.viewport.width * 0.088))
      : Math.max(46, Math.min(104, this.viewport.width * 0.056));
    const fontSize = Math.round(basePx * preset.typographyScale);

    const fontStack =
      this.settings.typographyStyle === "serif-editorial"
        ? "var(--font-serif-editorial)"
        : "var(--font-serif-display)";
    const fontStyle =
      this.settings.typographyStyle === "serif-italic" ? "italic" : "normal";

    this.lyricInnerEl.style.left = `${textBox.x}px`;
    this.lyricInnerEl.style.top = `${textBox.y}px`;
    this.lyricInnerEl.style.width = `${textBox.maxWidth}px`;
    this.lyricInnerEl.style.textAlign = textBox.align;
    this.lyricInnerEl.style.fontFamily = fontStack;
    this.lyricInnerEl.style.fontStyle = fontStyle;
    this.lyricInnerEl.style.fontSize = `${fontSize}px`;
    this.lyricInnerEl.style.color = palette.ivory;
    this.lyricInnerEl.style.letterSpacing = `${lyricState.letterSpacingEm.toFixed(4)}em`;

    if (!lyricState.hasActiveLine || !lyricState.activeLine) {
      this.lyricInnerEl.style.opacity = "0";
      // Subtle upcoming lyric whisper during instrumental interludes
      if (lyricState.nextLine) {
        this.upcomingEl.textContent = lyricState.nextLine.text;
        this.upcomingEl.style.color = palette.mutedText;
        this.upcomingEl.style.opacity = "0.52";
      } else {
        this.upcomingEl.style.opacity = "0";
      }
      return;
    }

    this.lyricInnerEl.style.opacity = lyricState.lineOpacity.toFixed(3);
    this.lyricInnerEl.style.transform = `translate(-50%, calc(-50% + ${lyricState.lineTranslateY.toFixed(1)}px))`;

    // Whisper upcoming line gently below the stage
    if (lyricState.nextLine) {
      this.upcomingEl.textContent = lyricState.nextLine.text;
      this.upcomingEl.style.color = palette.mutedText;
      this.upcomingEl.style.opacity = (0.34 * lyricState.lineOpacity).toFixed(3);
    } else {
      this.upcomingEl.style.opacity = "0";
    }

    const lineKey = `${lyricState.activeLine.id}:${this.settings.revealMode}:${lyricState.wrappedRows.length}`;
    if (this.renderedLineKey !== lineKey) {
      this.renderedLineKey = lineKey;
      this.rebuildLyricDom(lyricState);
    }

    // Mutate existing word/character spans directly in-place (zero React/DOM churn)
    let flatIdx = 0;
    for (const row of lyricState.wrappedRows) {
      for (const word of row) {
        const span = this.renderedWordSpans[flatIdx];
        if (span) {
          span.style.opacity = word.opacity.toFixed(3);
          span.style.transform = `translate3d(${word.translateX.toFixed(1)}px, ${word.translateY.toFixed(1)}px, 0) scale(${word.scale.toFixed(3)}) rotate(${word.rotation.toFixed(2)}deg)`;
          span.style.color =
            word.emphasis > 0.35 ? palette.ivory : palette.ivory;
          span.style.textShadow =
            word.emphasis > 0.25
              ? `0 0 ${Math.round(28 * word.emphasis)}px ${palette.flowerPrimary}`
              : "0 10px 36px rgba(0, 0, 0, 0.7)";

          const charSpans = this.renderedWordCharSpans[flatIdx];
          if (charSpans && charSpans.length > 0) {
            for (let c = 0; c < charSpans.length; c++) {
              charSpans[c].style.opacity = c < word.charsVisible ? "1" : "0.08";
            }
          }
        }
        flatIdx++;
      }
    }
  }

  private rebuildLyricDom(lyricState: EvaluatedFrame["lyricState"]): void {
    this.lyricInnerEl.innerHTML = "";
    this.renderedWordSpans = [];
    this.renderedWordCharSpans = [];
    const isCharMode = this.settings.revealMode === "character-by-character";

    for (const row of lyricState.wrappedRows) {
      const rowDiv = document.createElement("div");
      Object.assign(rowDiv.style, {
        display: "flex",
        flexWrap: "wrap",
        justifyContent:
          this.lyricInnerEl.style.textAlign === "left"
            ? "flex-start"
            : this.lyricInnerEl.style.textAlign === "right"
              ? "flex-end"
              : "center",
        gap: "0.26em",
        marginBottom: "0.1em",
      });

      for (const word of row) {
        const span = document.createElement("span");
        Object.assign(span.style, {
          display: "inline-block",
          willChange: "transform, opacity",
        });

        const charSpans: HTMLSpanElement[] = [];
        if (isCharMode) {
          for (const ch of word.text) {
            const cs = document.createElement("span");
            cs.textContent = ch;
            cs.style.transition = "opacity 90ms ease";
            span.appendChild(cs);
            charSpans.push(cs);
          }
        } else {
          span.textContent = word.text;
        }

        rowDiv.appendChild(span);
        this.renderedWordSpans.push(span);
        this.renderedWordCharSpans.push(charSpans);
      }
      this.lyricInnerEl.appendChild(rowDiv);
    }
  }

  destroy(): void {
    this.stop();
    this.resizeObserver.disconnect();
    this.particleRenderer.destroy();
    this.gardenLayer.destroy();
    this.mountedIllustrations.clear();
    this.onFrameListeners.clear();
    this.container.innerHTML = "";
  }
}
