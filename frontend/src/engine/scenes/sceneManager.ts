import type {
  CompositionId,
  LyricsDocument,
  SceneElement,
  ScenePlan,
} from "@/types/contracts";
import { clamp, hashString, normalizedProgress } from "@/engine/core/math";
import { easings } from "@/engine/motion/easings";

const ALLOWED_ASSETS = new Set([
  "flower.rose.red",
  "flower.rose.crimson",
  "flower.bud.red",
  "leaf.botanical.bluegreen",
  "leaf.botanical.emerald",
  "vine.organic.left",
  "vine.organic.right",
  "particles.petals",
  "particles.pollen",
  "particles.embers",
  "decoration.frame.minimal",
]);

const ALLOWED_ANIMATIONS = new Set([
  "fade-scale",
  "bloom",
  "vine-growth",
  "leaf-unfold",
  "petal-drift",
  "slow-drift",
  "gentle-float",
  "rotation-parallax",
  "dissolve-exit",
]);

const ALLOWED_ANCHORS = new Set([
  "left",
  "right",
  "left-of-text",
  "right-of-text",
  "above-text",
  "below-text",
  "around-text",
  "background",
]);

export interface ActiveSceneEntry {
  scene: ScenePlan;
  weight: number; // 0..1 blended weight during overlapping transitions
  progress: number; // 0..1 scene progress
}

/**
 * Runtime validator for untrusted / AI-generated ScenePlans.
 * Rejects malformed timestamps, unknown assets/animations, and invalid bounds.
 */
export function validateScenePlansClient(raw: unknown): {
  valid: boolean;
  scenes: ScenePlan[];
  errors: string[];
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      valid: false,
      scenes: [],
      errors: ["Scene plan must be a non-empty array."],
    };
  }

  const errors: string[] = [];
  const validScenes: ScenePlan[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<ScenePlan> | null;
    if (!item || typeof item !== "object") {
      errors.push(`scene[${i}]: expected object`);
      continue;
    }
    if (
      typeof item.id !== "string" ||
      typeof item.start !== "number" ||
      typeof item.end !== "number" ||
      !Number.isFinite(item.start) ||
      !Number.isFinite(item.end) ||
      item.start < 0 ||
      item.start >= item.end
    ) {
      errors.push(`scene[${i}]: invalid id or start/end interval`);
      continue;
    }

    const rawElements = Array.isArray(item.elements) ? item.elements : [];
    const safeElements: SceneElement[] = [];

    for (const el of rawElements) {
      if (!el || typeof el !== "object") continue;
      if (!ALLOWED_ASSETS.has(el.asset)) {
        errors.push(`scene[${i}]: disallowed asset '${String(el.asset)}'`);
        continue;
      }
      if (!ALLOWED_ANIMATIONS.has(el.animation)) {
        errors.push(`scene[${i}]: disallowed animation '${String(el.animation)}'`);
        continue;
      }
      if (!ALLOWED_ANCHORS.has(el.anchor)) {
        errors.push(`scene[${i}]: disallowed anchor '${String(el.anchor)}'`);
        continue;
      }
      safeElements.push(el);
    }

    validScenes.push({
      id: item.id,
      start: item.start,
      end: item.end,
      mood: item.mood ?? "romantic",
      composition: item.composition ?? "centered-editorial",
      typography: item.typography ?? {},
      elements: safeElements,
      transition: item.transition ?? "cinematic-dissolve",
    });
  }

  validScenes.sort((a, b) => a.start - b.start);
  return {
    valid: errors.length === 0 && validScenes.length > 0,
    scenes: validScenes,
    errors,
  };
}

/** Deterministic local fallback scene builder mirroring backend creative planner. */
export function buildDefaultScenesFromLyrics(
  lyrics: LyricsDocument | null,
  fallbackDuration = 28,
): ScenePlan[] {
  const lines = lyrics?.lines ?? [];
  const totalDuration = Math.max(
    fallbackDuration,
    lyrics?.duration ?? 0,
    lines.length > 0 ? lines[lines.length - 1].end + 1.5 : 0,
  );

  if (lines.length === 0) {
    return [
      {
        id: "scene-001",
        start: 0,
        end: totalDuration,
        mood: "romantic",
        composition: "centered-editorial",
        typography: {
          fontFamily: "serif-display",
          reveal: "word-by-word",
          alignment: "center",
        },
        elements: [
          {
            id: "rose-main",
            asset: "flower.rose.red",
            role: "illustration",
            animation: "bloom",
            anchor: "right-of-text",
            parameters: { scale: 1.0, rotation: -8, opacity: 0.96 },
          },
          {
            id: "vine-left",
            asset: "vine.organic.left",
            role: "illustration",
            animation: "vine-growth",
            anchor: "left-of-text",
            parameters: { scale: 1.05, rotation: -4, opacity: 0.92 },
          },
          {
            id: "vine-right",
            asset: "vine.organic.right",
            role: "illustration",
            animation: "vine-growth",
            anchor: "around-text",
            parameters: { scale: 0.95, rotation: 6, opacity: 0.82 },
          },
          {
            id: "leaf-top",
            asset: "leaf.botanical.bluegreen",
            role: "illustration",
            animation: "leaf-unfold",
            anchor: "above-text",
            parameters: { scale: 0.85, rotation: 14, opacity: 0.85 },
          },
          {
            id: "petals-bg",
            asset: "particles.petals",
            role: "particle",
            animation: "slow-drift",
            anchor: "background",
            parameters: { density: 26, speed: 0.35 },
          },
        ],
        transition: "cinematic-dissolve",
      },
    ];
  }

  // Group lines into scenes by phrasing pauses or every 2 lines
  const groups: typeof lines[] = [[lines[0]]];
  for (let i = 1; i < lines.length; i++) {
    const curr = groups[groups.length - 1];
    const gap = lines[i].start - curr[curr.length - 1].end;
    if (curr.length >= 2 || gap >= 2.8) {
      groups.push([lines[i]]);
    } else {
      curr.push(lines[i]);
    }
  }

  const compositions: CompositionId[] = [
    "centered-editorial",
    "split-botanical",
    "asymmetric-left",
    "asymmetric-right",
  ];

  return groups.map((group, idx) => {
    const prevEnd = idx > 0 ? groups[idx - 1][groups[idx - 1].length - 1].end : 0;
    const start = idx === 0 ? 0 : Math.max(0, Math.min(group[0].start - 0.6, prevEnd));
    const nextStart =
      idx + 1 < groups.length ? groups[idx + 1][0].start : totalDuration;
    const end = Math.max(
      group[group.length - 1].end + 0.8,
      Math.min(totalDuration, nextStart + 0.6),
    );

    const comp = compositions[idx % compositions.length];
    const seed = hashString(`${lyrics?.id ?? "demo"}:${idx}`);
    const flip = idx % 2 === 1;

    const elements: SceneElement[] = [
        {
          id: `rose-${idx}`,
          asset: flip ? "flower.rose.crimson" : "flower.rose.red",
          role: "illustration",
          animation: "bloom",
          anchor: flip ? "left-of-text" : "right-of-text",
          parameters: {
            scale: 0.98,
            rotation: flip ? 9 : -8,
            opacity: 0.96,
          },
        },
        {
          id: `bud-${idx}`,
          asset: "flower.bud.red",
          role: "illustration",
          animation: "gentle-float",
          anchor: flip ? "above-text" : "below-text",
          parameters: {
            scale: 0.72,
            rotation: flip ? -14 : 12,
            opacity: 0.88,
          },
        },
        {
          id: `vine-a-${idx}`,
          asset: "vine.organic.left",
          role: "illustration",
          animation: "vine-growth",
          anchor: flip ? "right-of-text" : "left-of-text",
          parameters: { scale: 1.05, rotation: flip ? 8 : -6, opacity: 0.92 },
        },
        {
          id: `vine-b-${idx}`,
          asset: "vine.organic.right",
          role: "illustration",
          animation: "vine-growth",
          anchor: "around-text",
          parameters: { scale: 0.94, rotation: flip ? -5 : 5, opacity: 0.84 },
        },
        {
          id: `leaf-${idx}`,
          asset: "leaf.botanical.bluegreen",
          role: "illustration",
          animation: "leaf-unfold",
          anchor: flip ? "below-text" : "above-text",
          parameters: { scale: 0.85, rotation: flip ? -12 : 14, opacity: 0.84 },
        },
        {
          id: `petals-${idx}`,
          asset: "particles.petals",
          role: "particle",
          animation: "slow-drift",
          anchor: "background",
          parameters: {
            density: 26 + (seed % 10),
            speed: 0.34,
            seed: seed % 100000,
          },
        },
      ];

    return {
      id: `scene-${String(idx + 1).padStart(3, "0")}`,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      mood: flip ? "nocturnal" : "romantic",
      composition: comp,
      typography: {
        fontFamily: flip ? "serif-italic" : "serif-display",
        reveal: "word-by-word",
        alignment:
          comp === "asymmetric-left"
            ? "left"
            : comp === "asymmetric-right"
              ? "right"
              : "center",
      },
      elements,
      transition: flip ? "layered-fade" : "cinematic-dissolve",
    };
  });
}

/**
 * Selects active scenes at timestamp `t`, smoothly blending overlapping transition windows.
 */
export function resolveActiveScenes(
  scenes: ScenePlan[],
  time: number,
  transitionOverlapSeconds = 0.85,
): ActiveSceneEntry[] {
  if (scenes.length === 0) return [];

  const active: ActiveSceneEntry[] = [];
  for (const scene of scenes) {
    if (time >= scene.start && time <= scene.end) {
      const span = Math.max(0.2, scene.end - scene.start);
      const fadeIn = Math.min(transitionOverlapSeconds, span * 0.35);
      const fadeOut = Math.min(transitionOverlapSeconds, span * 0.35);
      const inWeight = easings.easeInOutSine(
        normalizedProgress(time, scene.start, scene.start + fadeIn),
      );
      const outWeight =
        1 -
        easings.easeInOutSine(
          normalizedProgress(time, scene.end - fadeOut, scene.end),
        );
      const weight = clamp(Math.min(inWeight, outWeight), 0, 1);
      active.push({
        scene,
        weight: Math.max(0.02, weight),
        progress: normalizedProgress(time, scene.start, scene.end),
      });
    }
  }

  if (active.length === 0) {
    // Clamp to nearest boundary scene so the stage is never empty at t = 0 or end
    const fallback = time < scenes[0].start ? scenes[0] : scenes[scenes.length - 1];
    return [
      {
        scene: fallback,
        weight: 1,
        progress: time < fallback.start ? 0 : 1,
      },
    ];
  }

  return active;
}
