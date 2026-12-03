import { clamp } from "@/engine/core/math";

export type EasingFn = (t: number) => number;

export const easings = {
  linear: (t: number): number => clamp(t, 0, 1),
  easeOutCubic: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 3);
  },
  easeInOutCubic: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  easeOutQuart: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 4);
  },
  easeOutExpo: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
  },
  easeInOutSine: (t: number): number => {
    const x = clamp(t, 0, 1);
    return -(Math.cos(Math.PI * x) - 1) / 2;
  },
  organicBloom: (t: number): number => {
    const x = clamp(t, 0, 1);
    // Gentle botanical unfurl with a subtle late settle
    const c1 = 1.15;
    const c3 = c1 + 1;
    return clamp(1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2), 0, 1.06);
  },
} as const;
