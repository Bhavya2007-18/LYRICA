import type { AudioFeatures, SceneElement, VisualizerSettings } from "@/types/contracts";
import { clamp, hashString, lerp, normalizedProgress } from "@/engine/core/math";
import { easings } from "./easings";

export interface EvaluatedElementTransform {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
  rotation: number;
  bloomProgress: number; // 0..1 petal unfold amount
  drawProgress: number; // 0..1 SVG stroke-dashoffset vine growth
  layer: "back" | "front";
}

function numericParam(
  element: SceneElement,
  key: string,
  fallback: number,
): number {
  const val = element.parameters?.[key];
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

/**
 * Pure deterministic evaluator for any botanical/decorative element at time `t`.
 * Produces identical output on forward playback, pause, or arbitrary scrubbing.
 */
export function evaluateElementMotion(params: {
  element: SceneElement;
  sceneStart: number;
  sceneEnd: number;
  sceneWeight: number; // 0..1 transition envelope
  time: number;
  audio: AudioFeatures;
  settings: VisualizerSettings;
  audioMotionMultiplier: number;
}): EvaluatedElementTransform {
  const {
    element,
    sceneStart,
    sceneEnd,
    sceneWeight,
    time,
    audio,
    settings,
    audioMotionMultiplier,
  } = params;

  const baseScale = numericParam(element, "scale", 0.85) * settings.floralScale;
  const baseRotation = numericParam(element, "rotation", 0);
  const baseOpacity = clamp(numericParam(element, "opacity", 0.94), 0, 1);
  const phase = (hashString(element.id) % 628) / 100;
  const intensity = settings.reducedMotion ? 0.15 : settings.animationIntensity;
  const reactivity = settings.reducedMotion
    ? 0
    : settings.audioReactivity * audioMotionMultiplier;

  const sceneSpan = Math.max(0.5, sceneEnd - sceneStart);
  const enterEnd = sceneStart + Math.min(2.4, sceneSpan * 0.42);
  const exitStart = sceneEnd - Math.min(1.4, sceneSpan * 0.25);

  const enterP = normalizedProgress(time, sceneStart, enterEnd);
  const exitP = normalizedProgress(time, exitStart, sceneEnd);
  const enterEased = easings.easeOutCubic(enterP);
  const exitFactor = 1 - easings.easeInOutSine(exitP) * 0.85;

  // Deterministic continuous ambient sway derived solely from `time` & `phase`
  const swayX = Math.sin(time * 0.65 + phase) * 8 * intensity;
  const swayY = Math.cos(time * 0.48 + phase * 1.3) * 10 * intensity;
  const swayRot = Math.sin(time * 0.55 + phase * 0.7) * 3.5 * intensity;

  // Smoothed audio-reactive modulation (organic, non-jerky)
  const bassLift = audio.bass * reactivity;
  const beatBloom = audio.beatImpulse * reactivity;
  const midSway = audio.mid * reactivity;

  let opacity = baseOpacity * enterEased * exitFactor * sceneWeight;
  let scale = baseScale;
  let rotation = baseRotation + swayRot + midSway * 5.5;
  let translateX = swayX;
  let translateY = swayY;
  let bloomProgress = 1;
  let drawProgress = 1;

  switch (element.animation) {
    case "bloom": {
      const bloomEase = settings.reducedMotion
        ? enterEased
        : easings.organicBloom(enterP);
      bloomProgress = clamp(bloomEase + beatBloom * 0.14, 0.08, 1.12);
      scale = baseScale * (0.48 + 0.52 * bloomEase + bassLift * 0.12 + beatBloom * 0.07);
      rotation = baseRotation + lerp(-14, 0, enterEased) + swayRot + bassLift * 4;
      translateY = swayY + lerp(18, 0, enterEased);
      break;
    }
    case "vine-growth": {
      const growEnd = sceneStart + Math.min(3.8, sceneSpan * 0.65);
      const growP = normalizedProgress(time, sceneStart, growEnd);
      drawProgress = settings.reducedMotion ? 1 : easings.easeOutQuart(growP);
      bloomProgress = drawProgress;
      scale = baseScale * (0.94 + 0.06 * drawProgress + bassLift * 0.08);
      translateX = swayX * (1 + bassLift * 0.6);
      translateY = swayY * 0.7;
      rotation = baseRotation + swayRot * 1.3 + bassLift * 6.5;
      break;
    }
    case "leaf-unfold": {
      const unfoldEase = easings.easeOutQuart(enterP);
      bloomProgress = unfoldEase;
      drawProgress = unfoldEase;
      scale = baseScale * (0.62 + 0.38 * unfoldEase + bassLift * 0.1);
      rotation = baseRotation + lerp(-22, 0, unfoldEase) + swayRot * 1.4 + midSway * 7;
      break;
    }
    case "rotation-parallax": {
      const sceneP = normalizedProgress(time, sceneStart, sceneEnd);
      rotation =
        baseRotation +
        lerp(-18, 18, sceneP) * intensity +
        swayRot +
        bassLift * 8;
      scale = baseScale * (0.88 + 0.14 * enterEased + bassLift * 0.12);
      translateX = swayX * 1.6;
      translateY = swayY * 1.4;
      break;
    }
    case "gentle-float": {
      translateY =
        Math.sin(time * 0.9 + phase) * 16 * intensity - bassLift * 12;
      translateX = Math.cos(time * 0.55 + phase) * 10 * intensity;
      scale = baseScale * (0.92 + 0.08 * enterEased + beatBloom * 0.06);
      break;
    }
    case "dissolve-exit": {
      const dissolveOut = 1 - easings.easeInOutCubic(exitP);
      opacity = baseOpacity * enterEased * dissolveOut * sceneWeight;
      scale = baseScale * (1 + exitP * 0.14);
      break;
    }
    case "fade-scale":
    default: {
      scale = baseScale * (0.82 + 0.18 * enterEased + bassLift * 0.09);
      translateY = swayY + lerp(14, 0, enterEased);
      break;
    }
  }

  // Some vines & petals intentionally weave in front of typography for depth
  const layer: "back" | "front" =
    element.anchor === "around-text" ||
    element.asset === "vine.organic.right" ||
    element.asset === "flower.bud.red"
      ? "front"
      : "back";

  return {
    opacity: clamp(opacity, 0, 1),
    translateX,
    translateY,
    scale: clamp(scale, 0.15, 3.0),
    rotation,
    bloomProgress: clamp(bloomProgress, 0, 1.15),
    drawProgress: clamp(drawProgress, 0, 1),
    layer,
  };
}
