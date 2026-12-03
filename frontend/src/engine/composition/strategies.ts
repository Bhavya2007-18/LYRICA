import type { CompositionId, SceneAnchorId } from "@/types/contracts";

export interface ViewportRect {
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface CompositionLayout {
  textBox: {
    x: number;
    y: number;
    maxWidth: number;
    align: "left" | "center" | "right";
  };
  anchors: Record<SceneAnchorId, Point2D>;
  isCompact: boolean;
}

/**
 * Computes responsive editorial stage layout with safe margins.
 * Adapts botanical composition intentionally for mobile, tablet, laptop, and 4K displays.
 */
export function resolveCompositionLayout(
  composition: CompositionId | string,
  viewport: ViewportRect,
): CompositionLayout {
  const w = Math.max(320, viewport.width);
  const h = Math.max(320, viewport.height);
  const isCompact = w < 720;

  const cx = w * 0.5;
  const cy = h * 0.47;

  let textX = cx;
  let textY = cy;
  let maxWidth = Math.min(w * (isCompact ? 0.86 : 0.68), 980);
  let align: "left" | "center" | "right" = "center";

  if (!isCompact) {
    switch (composition) {
      case "asymmetric-left":
        textX = w * 0.36;
        maxWidth = Math.min(w * 0.5, 760);
        align = "left";
        break;
      case "asymmetric-right":
        textX = w * 0.64;
        maxWidth = Math.min(w * 0.5, 760);
        align = "right";
        break;
      case "split-botanical":
        textX = w * 0.48;
        maxWidth = Math.min(w * 0.58, 860);
        align = "center";
        break;
      case "minimal-dark":
        textX = cx;
        maxWidth = Math.min(w * 0.62, 840);
        align = "center";
        break;
      case "centered-editorial":
      default:
        textX = cx;
        maxWidth = Math.min(w * 0.68, 960);
        align = "center";
        break;
    }
  } else {
    // Mobile composition shifts botanical art cleanly to top/bottom margins around centered type
    textX = cx;
    textY = h * 0.46;
    maxWidth = w * 0.86;
    align = "center";
  }

  const anchors: Record<SceneAnchorId, Point2D> = isCompact
    ? {
        left: { x: w * 0.14, y: h * 0.22 },
        right: { x: w * 0.86, y: h * 0.72 },
        "left-of-text": { x: w * 0.2, y: h * 0.22 },
        "right-of-text": { x: w * 0.8, y: h * 0.71 },
        "above-text": { x: cx, y: h * 0.18 },
        "below-text": { x: cx, y: h * 0.76 },
        "around-text": { x: cx, y: cy },
        background: { x: cx, y: cy },
      }
    : {
        left: { x: w * 0.12, y: cy },
        right: { x: w * 0.88, y: cy },
        "left-of-text": {
          x: Math.max(w * 0.14, textX - maxWidth * 0.44),
          y: cy - h * 0.04,
        },
        "right-of-text": {
          x: Math.min(w * 0.86, textX + maxWidth * 0.44),
          y: cy + h * 0.03,
        },
        "above-text": { x: textX, y: Math.max(h * 0.18, cy - h * 0.26) },
        "below-text": { x: textX, y: Math.min(h * 0.8, cy + h * 0.26) },
        "around-text": { x: textX, y: cy },
        background: { x: cx, y: cy },
      };

  return {
    textBox: { x: textX, y: textY, maxWidth, align },
    anchors,
    isCompact,
  };
}
