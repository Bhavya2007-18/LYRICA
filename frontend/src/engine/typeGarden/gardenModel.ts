import type {
  LyricLine,
  TimedSyllable,
  TimedWord,
  TimingSource,
} from "@/types/contracts";
import { clamp, createSeededRandom, hashString } from "@/engine/core/math";

export interface CubicCurve {
  x0: number;
  y0: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x1: number;
  y1: number;
}

export interface GardenLeaf {
  tOnStem: number; // 0.25..0.88 arc parameter along stem
  side: -1 | 1;
  length: number;
  width: number;
  angleOffset: number;
}

export interface GardenShoot {
  id: string;
  stem: CubicCurve;
  branch?: CubicCurve;
  leaves: GardenLeaf[];
  hasRose: boolean; // sustained or phrase-ending bloom
  hasBud: boolean;
  roseRadius: number;
  petalCount: number;
  depth: "back" | "front";
  phase: number;
  strokeWidth: number;
}

export interface GardenUnit {
  id: string;
  text: string;
  wordIndex: number;
  start: number;
  end: number;
  duration: number;
  sustained: boolean;
  timingSource: TimingSource;
  x: number;
  y: number;
  width: number;
  shoots: GardenShoot[];
  trailingSpace: boolean;
}

export interface LineGardenLayout {
  lineId: string;
  lineStart: number;
  lineEnd: number;
  fontSize: number;
  units: GardenUnit[];
  isEstimatedOnly: boolean;
}

/** Evaluates a point & unit tangent angle along a cubic Bezier at parameter t in [0,1]. */
export function sampleCubic(
  c: CubicCurve,
  t: number,
): { x: number; y: number; angle: number } {
  const u = 1 - t;
  const x =
    u * u * u * c.x0 +
    3 * u * u * t * c.cx1 +
    3 * u * t * t * c.cx2 +
    t * t * t * c.x1;
  const y =
    u * u * u * c.y0 +
    3 * u * u * t * c.cy1 +
    3 * u * t * t * c.cy2 +
    t * t * t * c.y1;

  const dx =
    3 * u * u * (c.cx1 - c.x0) +
    6 * u * t * (c.cx2 - c.cx1) +
    3 * t * t * (c.x1 - c.cx2);
  const dy =
    3 * u * u * (c.cy1 - c.y0) +
    6 * u * t * (c.cy2 - c.cy1) +
    3 * t * t * (c.y1 - c.cy2);
  return { x, y, angle: Math.atan2(dy, dx) };
}

/**
 * Pure deterministic builder that converts a LyricLine into positioned typographic
 * units (real syllables when aligned, real words otherwise) and precomputed
 * organic botanical shoots sprouting directly out of letterform anchors.
 */
export function buildLineGardenLayout(params: {
  line: LyricLine;
  viewportWidth: number;
  viewportHeight: number;
  measureTextWidth: (text: string, fontSize: number) => number;
  floralScale: number;
  visualDensity: number;
}): LineGardenLayout {
  const {
    line,
    viewportWidth,
    viewportHeight,
    measureTextWidth,
    floralScale,
    visualDensity,
  } = params;

  const isCompact = viewportWidth < 720;
  const fontSize = Math.round(
    isCompact
      ? clamp(viewportWidth * 0.082, 28, 48)
      : clamp(viewportWidth * 0.052, 46, 92),
  );
  const maxRowWidth = Math.min(viewportWidth * (isCompact ? 0.86 : 0.72), 1040);
  const lineHeight = fontSize * 1.24;

  // Build atomic timing units honestly from available granularity (syllable > word > line)
  interface RawUnit {
    id: string;
    text: string;
    wordIndex: number;
    start: number;
    end: number;
    sustained: boolean;
    timingSource: TimingSource;
    trailingSpace: boolean;
    isWordEnd: boolean;
  }

  const rawUnits: RawUnit[] = [];
  let isEstimatedOnly = false;
  const words: TimedWord[] = line.words ?? [];

  if (words.length > 0) {
    words.forEach((word, wi) => {
      const syls: TimedSyllable[] = word.syllables ?? [];
      if (syls.length > 0) {
        syls.forEach((s, si) => {
          const isLastSyl = si === syls.length - 1;
          rawUnits.push({
            id: s.id,
            text: s.text,
            wordIndex: wi,
            start: s.start,
            end: s.end,
            sustained: Boolean(s.sustained || s.end - s.start >= 0.48),
            timingSource: s.timing_source ?? word.timing_source ?? "asr_word",
            trailingSpace: isLastSyl && wi < words.length - 1,
            isWordEnd: isLastSyl,
          });
        });
      } else {
        rawUnits.push({
          id: word.id,
          text: word.text,
          wordIndex: wi,
          start: word.start,
          end: word.end,
          sustained: word.end - word.start >= 0.55,
          timingSource: word.timing_source ?? "asr_word",
          trailingSpace: wi < words.length - 1,
          isWordEnd: true,
        });
      }
    });
  } else {
    // Line-level only: distribute visually across the line while marking explicitly estimated
    isEstimatedOnly = true;
    const tokens = line.text.trim().split(/\s+/).filter(Boolean);
    const span = Math.max(0.4, line.end - line.start);
    const step = span / Math.max(1, tokens.length);
    tokens.forEach((tok, idx) => {
      const s = line.start + idx * step;
      const e = s + step;
      rawUnits.push({
        id: `${line.id}-est-${idx}`,
        text: tok,
        wordIndex: idx,
        start: s,
        end: e,
        sustained: false,
        timingSource: "estimated",
        trailingSpace: idx < tokens.length - 1,
        isWordEnd: true,
      });
    });
  }

  // Group units by word so line wrapping never breaks inside a single word
  const wordGroups: RawUnit[][] = [];
  for (const u of rawUnits) {
    const prev = wordGroups[wordGroups.length - 1];
    if (prev && prev[0].wordIndex === u.wordIndex) {
      prev.push(u);
    } else {
      wordGroups.push([u]);
    }
  }

  const spaceW = measureTextWidth(" ", fontSize);
  const measuredGroups = wordGroups.map((group) => {
    const unitWidths = group.map((u) => measureTextWidth(u.text, fontSize));
    const totalW = unitWidths.reduce((a, b) => a + b, 0);
    return { group, unitWidths, totalW };
  });

  // Pack word groups into balanced centered rows
  const rows: Array<typeof measuredGroups> = [];
  let currentRow: typeof measuredGroups = [];
  let currentW = 0;

  for (const mg of measuredGroups) {
    const addW = currentRow.length > 0 ? spaceW + mg.totalW : mg.totalW;
    if (currentRow.length > 0 && currentW + addW > maxRowWidth) {
      rows.push(currentRow);
      currentRow = [mg];
      currentW = mg.totalW;
    } else {
      currentRow.push(mg);
      currentW += addW;
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

  const totalHeight = rows.length * lineHeight;
  const startY = viewportHeight * 0.48 - totalHeight * 0.5 + fontSize * 0.82;
  const units: GardenUnit[] = [];

  rows.forEach((row, rIdx) => {
    const rowWidth =
      row.reduce((acc, g) => acc + g.totalW, 0) +
      Math.max(0, row.length - 1) * spaceW;
    let cursorX = (viewportWidth - rowWidth) * 0.5;
    const baselineY = startY + rIdx * lineHeight;

    row.forEach((mg, gIdx) => {
      mg.group.forEach((raw, uIdx) => {
        const w = mg.unitWidths[uIdx];
        const duration = Math.max(0.08, raw.end - raw.start);

        // Generate organic shoots sprouting directly from letterform terminals/ascenders
        const shoots = generateUnitShoots({
          seedKey: `${line.id}:${raw.id}:${rIdx}:${gIdx}:${uIdx}`,
          x: cursorX,
          y: baselineY,
          width: w,
          fontSize,
          duration,
          sustained: raw.sustained,
          isWordEnd: raw.isWordEnd,
          isLineEnd:
            rIdx === rows.length - 1 &&
            gIdx === row.length - 1 &&
            uIdx === mg.group.length - 1,
          floralScale,
          visualDensity,
          isCompact,
        });

        units.push({
          id: raw.id,
          text: raw.text,
          wordIndex: raw.wordIndex,
          start: raw.start,
          end: raw.end,
          duration,
          sustained: raw.sustained,
          timingSource: raw.timingSource,
          x: cursorX,
          y: baselineY,
          width: w,
          shoots,
          trailingSpace: raw.trailingSpace,
        });
        cursorX += w;
      });
      if (gIdx < row.length - 1) cursorX += spaceW;
    });
  });

  return {
    lineId: line.id,
    lineStart: line.start,
    lineEnd: line.end,
    fontSize,
    units,
    isEstimatedOnly,
  };
}

function generateUnitShoots(params: {
  seedKey: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  duration: number;
  sustained: boolean;
  isWordEnd: boolean;
  isLineEnd: boolean;
  floralScale: number;
  visualDensity: number;
  isCompact: boolean;
}): GardenShoot[] {
  const {
    seedKey,
    x,
    y,
    width,
    fontSize,
    duration,
    sustained,
    isWordEnd,
    isLineEnd,
    floralScale,
    visualDensity,
    isCompact,
  } = params;

  const rng = createSeededRandom(hashString(seedKey));
  // Rapid passages sprout selectively so lyrics stay spacious and readable
  const isRapid = duration < 0.2;
  const sproutChance = clamp(
    (isLineEnd ? 1.0 : sustained ? 0.95 : isWordEnd ? 0.65 : isRapid ? 0.24 : 0.42) *
      visualDensity,
    0.1,
    1.0,
  );
  if (rng() > sproutChance) return [];

  const shootCount = sustained || isLineEnd ? (isCompact ? 1 : 2) : 1;
  const shoots: GardenShoot[] = [];

  for (let i = 0; i < shootCount; i++) {
    // Anchor directly onto the letterform top ascender or lower descender/bowl
    const upward = i === 0 ? rng() > 0.34 : rng() > 0.65;
    const ax = x + width * (0.2 + rng() * 0.65);
    const ay = upward ? y - fontSize * (0.58 + rng() * 0.14) : y + fontSize * 0.06;

    // Stem length scales organically with syllable duration
    const durFactor = clamp(duration / 0.45, 0.55, 2.0);
    const len =
      fontSize *
      (0.7 + rng() * 0.75) *
      durFactor *
      floralScale *
      (isCompact ? 0.72 : 1.0);

    const spreadAngle =
      (upward ? -Math.PI * 0.5 : Math.PI * 0.5) + (rng() - 0.5) * 1.1;
    const bend = (rng() - 0.5) * len * 0.75;
    const perpX = -Math.sin(spreadAngle);
    const perpY = Math.cos(spreadAngle);

    const endX = ax + Math.cos(spreadAngle) * len;
    const endY = ay + Math.sin(spreadAngle) * len;

    const stem: CubicCurve = {
      x0: ax,
      y0: ay,
      cx1: ax + Math.cos(spreadAngle) * len * 0.34 + perpX * bend,
      cy1: ay + Math.sin(spreadAngle) * len * 0.34 + perpY * bend,
      cx2: ax + Math.cos(spreadAngle) * len * 0.72 - perpX * bend * 0.55,
      cy2: ay + Math.sin(spreadAngle) * len * 0.72 - perpY * bend * 0.55,
      x1: endX,
      y1: endY,
    };

    // Secondary curling tendril on longer syllables
    let branch: CubicCurve | undefined;
    if ((sustained || duration > 0.35) && rng() > 0.42) {
      const bp = sampleCubic(stem, 0.52);
      const bAngle = bp.angle + (rng() > 0.5 ? 0.65 : -0.65);
      const bLen = len * (0.42 + rng() * 0.25);
      branch = {
        x0: bp.x,
        y0: bp.y,
        cx1: bp.x + Math.cos(bAngle) * bLen * 0.5,
        cy1: bp.y + Math.sin(bAngle) * bLen * 0.5,
        cx2: bp.x + Math.cos(bAngle + 0.35) * bLen * 0.85,
        cy2: bp.y + Math.sin(bAngle + 0.35) * bLen * 0.85,
        x1: bp.x + Math.cos(bAngle + 0.2) * bLen,
        y1: bp.y + Math.sin(bAngle + 0.2) * bLen,
      };
    }

    const leafCount = isRapid ? 1 : sustained ? 4 : 2 + Math.floor(rng() * 2);
    const leaves: GardenLeaf[] = [];
    for (let l = 0; l < leafCount; l++) {
      leaves.push({
        tOnStem: 0.28 + (l / Math.max(1, leafCount)) * 0.56,
        side: l % 2 === 0 ? 1 : -1,
        length: (10 + rng() * 14) * floralScale * (isCompact ? 0.78 : 1),
        width: (4 + rng() * 5.5) * floralScale * (isCompact ? 0.78 : 1),
        angleOffset: 0.55 + rng() * 0.35,
      });
    }

    const hasRose = sustained || isLineEnd || (isWordEnd && rng() > 0.52);
    const hasBud = !hasRose && rng() > 0.35;

    shoots.push({
      id: `${seedKey}-sh-${i}`,
      stem,
      branch,
      leaves,
      hasRose,
      hasBud,
      roseRadius:
        (hasRose ? 13 + rng() * 13 : 7 + rng() * 5) *
        clamp(durFactor, 0.75, 1.45) *
        floralScale *
        (isCompact ? 0.75 : 1),
      petalCount: 5 + Math.floor(rng() * 3),
      depth: i === 0 && rng() > 0.68 ? "front" : "back",
      phase: rng() * Math.PI * 2,
      strokeWidth: clamp(1.3 + durFactor * 0.55, 1.2, 2.4),
    });
  }

  return shoots;
}
