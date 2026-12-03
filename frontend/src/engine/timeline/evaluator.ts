import type {
  AudioFeatures,
  LyricsDocument,
  SceneAnchorId,
  SceneElement,
  ScenePlan,
  VisualizerSettings,
} from "@/types/contracts";
import {
  resolveCompositionLayout,
  type CompositionLayout,
  type ViewportRect,
} from "@/engine/composition/strategies";
import {
  evaluateElementMotion,
  type EvaluatedElementTransform,
} from "@/engine/motion/primitives";
import {
  PALETTES,
  PRESETS,
  type PaletteTokens,
  type PresetDefinition,
} from "@/engine/scenes/presets";
import {
  resolveActiveScenes,
  type ActiveSceneEntry,
} from "@/engine/scenes/sceneManager";
import {
  evaluateLyricTypography,
  type EvaluatedLyricState,
} from "@/engine/typography/layout";

export interface EvaluatedRenderElement {
  key: string;
  element: SceneElement;
  x: number;
  y: number;
  transform: EvaluatedElementTransform;
}

export interface EvaluatedFrame {
  time: number;
  preset: PresetDefinition;
  palette: PaletteTokens;
  layout: CompositionLayout;
  activeScenes: ActiveSceneEntry[];
  primaryScene: ScenePlan | null;
  lyricState: EvaluatedLyricState;
  illustrations: EvaluatedRenderElement[];
  particleDensity: number;
  particleSpeed: number;
  particleSeed: number;
}

export function evaluateFrame(params: {
  time: number;
  lyrics: LyricsDocument | null;
  scenes: ScenePlan[];
  settings: VisualizerSettings;
  audio: AudioFeatures;
  viewport: ViewportRect;
}): EvaluatedFrame {
  const { time, lyrics, scenes, settings, audio, viewport } = params;
  const preset = PRESETS[settings.preset] ?? PRESETS["botanical-noir"];
  const palette = PALETTES[settings.palette] ?? PALETTES["noir-crimson"];

  const activeScenes = resolveActiveScenes(scenes, time);
  const primaryEntry =
    activeScenes.length > 0
      ? activeScenes.reduce((best, cur) =>
          cur.weight > best.weight ? cur : best,
        )
      : null;
  const primaryScene = primaryEntry?.scene ?? null;

  const composition = primaryScene?.composition ?? "centered-editorial";
  const layout = resolveCompositionLayout(composition, viewport);

  const lyricState = evaluateLyricTypography({
    lyrics,
    time,
    revealMode: settings.revealMode,
    viewportWidth: viewport.width,
    audio,
    settings,
    kineticFragmentation: preset.kineticFragmentation,
  });

  const illustrations: EvaluatedRenderElement[] = [];
  let particleDensity = 24;
  let particleSpeed = 0.32;
  let particleSeed = 42;

  for (const entry of activeScenes) {
    const { scene, weight } = entry;
    const sceneLayout = resolveCompositionLayout(scene.composition, viewport);

    for (const element of scene.elements) {
      if (element.role === "particle") {
        const d = element.parameters?.density;
        const s = element.parameters?.speed;
        const seed = element.parameters?.seed;
        if (typeof d === "number") particleDensity = d;
        if (typeof s === "number") particleSpeed = s;
        if (typeof seed === "number") particleSeed = seed;
        continue;
      }

      const anchorKey = element.anchor as SceneAnchorId;
      const point =
        sceneLayout.anchors[anchorKey] ?? sceneLayout.anchors["background"];
      const transform = evaluateElementMotion({
        element,
        sceneStart: scene.start,
        sceneEnd: scene.end,
        sceneWeight: weight * preset.botanicalOpacity,
        time,
        audio,
        settings,
        audioMotionMultiplier: preset.audioMotionMultiplier,
      });

      // Responsive scale reduction on compact viewports so art frames text cleanly
      const responsiveScale = sceneLayout.isCompact ? 0.68 : 1.0;

      illustrations.push({
        key: `${scene.id}:${element.id}`,
        element,
        x: point.x,
        y: point.y,
        transform: {
          ...transform,
          scale: transform.scale * responsiveScale,
        },
      });
    }
  }

  return {
    time,
    preset,
    palette,
    layout,
    activeScenes,
    primaryScene,
    lyricState,
    illustrations,
    particleDensity: Math.round(
      particleDensity * preset.particleMultiplier * settings.visualDensity,
    ),
    particleSpeed: particleSpeed * settings.animationIntensity,
    particleSeed,
  };
}
