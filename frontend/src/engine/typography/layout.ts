import type {
  AudioFeatures,
  LyricLine,
  LyricsDocument,
  TypographyReveal,
  VisualizerSettings,
} from "@/types/contracts";
import { clamp, hashString, lerp, normalizedProgress } from "@/engine/core/math";
import { easings } from "@/engine/motion/easings";

export interface EvaluatedWordState {
  id: string;
  text: string;
  revealProgress: number; // 0..1
  emphasis: number; // 0..1 active word highlight
  opacity: number;
  translateY: number;
  translateX: number;
  scale: number;
  rotation: number;
  isCurrent: boolean;
  charsVisible: number;
}

export interface EvaluatedLyricState {
  hasActiveLine: boolean;
  isInstrumental: boolean;
  activeLine: LyricLine | null;
  nextLine: LyricLine | null;
  prevLine: LyricLine | null;
  lineProgress: number;
  lineOpacity: number;
  lineTranslateY: number;
  letterSpacingEm: number;
  words: EvaluatedWordState[];
  wrappedRows: EvaluatedWordState[][];
}

// Memoized row-wrap cache keyed by line id + width bucket so frame loops avoid reflow math
const wrapCache = new Map<string, number[]>();

function computeWordRowIndices(
  words: { text: string }[],
  maxCharsPerLine: number,
  cacheKey: string,
): number[] {
  const cached = wrapCache.get(cacheKey);
  if (cached && cached.length === words.length) {
    return cached;
  }

  const rows: number[] = [];
  let rowIndex = 0;
  let currentChars = 0;

  for (let i = 0; i < words.length; i++) {
    const len = words[i].text.length;
    if (currentChars > 0 && currentChars + 1 + len > maxCharsPerLine) {
      rowIndex++;
      currentChars = len;
    } else {
      currentChars += currentChars === 0 ? len : len + 1;
    }
    rows.push(rowIndex);
  }

  if (wrapCache.size > 400) {
    wrapCache.clear();
  }
  wrapCache.set(cacheKey, rows);
  return rows;
}

export function clearTypographyCache(): void {
  wrapCache.clear();
}

export function evaluateLyricTypography(params: {
  lyrics: LyricsDocument | null;
  time: number;
  revealMode: TypographyReveal;
  viewportWidth: number;
  audio: AudioFeatures;
  settings: VisualizerSettings;
  kineticFragmentation: boolean;
}): EvaluatedLyricState {
  const {
    lyrics,
    time,
    revealMode,
    viewportWidth,
    audio,
    settings,
    kineticFragmentation,
  } = params;

  const lines = lyrics?.lines ?? [];
  if (lines.length === 0) {
    return {
      hasActiveLine: false,
      isInstrumental: true,
      activeLine: null,
      nextLine: null,
      prevLine: null,
      lineProgress: 0,
      lineOpacity: 0,
      lineTranslateY: 0,
      letterSpacingEm: 0.02,
      words: [],
      wrappedRows: [],
    };
  }

  // Find active line (allowing slight 0.25s lead-in for smooth entrance)
  let activeIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (time >= line.start - 0.18 && time <= line.end + 0.35) {
      activeIdx = i;
      break;
    }
  }

  if (activeIdx === -1) {
    // Instrumental gap or before first lyric
    const nextIdx = lines.findIndex((l) => l.start > time);
    const prevIdx =
      nextIdx === -1
        ? lines.length - 1
        : nextIdx > 0
          ? nextIdx - 1
          : -1;
    return {
      hasActiveLine: false,
      isInstrumental: true,
      activeLine: null,
      nextLine: nextIdx >= 0 ? lines[nextIdx] : null,
      prevLine: prevIdx >= 0 ? lines[prevIdx] : null,
      lineProgress: 0,
      lineOpacity: 0,
      lineTranslateY: 0,
      letterSpacingEm: 0.03,
      words: [],
      wrappedRows: [],
    };
  }

  const line = lines[activeIdx];
  const prevLine = activeIdx > 0 ? lines[activeIdx - 1] : null;
  const nextLine = activeIdx + 1 < lines.length ? lines[activeIdx + 1] : null;

  const lineSpan = Math.max(0.4, line.end - line.start);
  const lineProgress = normalizedProgress(time, line.start, line.end);

  const enterDur = Math.min(0.45, lineSpan * 0.22);
  const enterP = normalizedProgress(time, line.start - 0.18, line.start + enterDur);
  const exitP = normalizedProgress(time, line.end, line.end + 0.35);

  const enterEased = easings.easeOutCubic(enterP);
  const exitEased = easings.easeInOutCubic(exitP);
  const lineOpacity = clamp(enterEased * (1 - exitEased), 0, 1);

  const motionMult = settings.reducedMotion ? 0 : settings.animationIntensity;
  const lineTranslateY =
    lerp(22 * motionMult, 0, enterEased) - exitEased * 16 * motionMult;

  // Expressive letter spacing breathes gently with audio mid/energy and line exit
  const reactivity = settings.reducedMotion ? 0 : settings.audioReactivity;
  const letterSpacingEm =
    0.015 +
    audio.energy * 0.03 * reactivity +
    exitEased * (kineticFragmentation ? 0.14 : 0.04) * motionMult;

  // Build word items: use real TimedWords if present; otherwise split line text cleanly
  // without fabricating word-level timestamps in the source document.
  const hasRealWordTiming = line.words && line.words.length > 0;
  const wordSources = hasRealWordTiming
    ? line.words
    : line.text
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((tok, idx, arr) => {
          const share = lineSpan / Math.max(1, arr.length);
          return {
            id: `${line.id}-u-${idx}`,
            text: tok,
            start: line.start + idx * share,
            end: line.start + (idx + 1) * share,
          };
        });

  const evaluatedWords: EvaluatedWordState[] = wordSources.map((word, idx) => {
    const wordSpan = Math.max(0.12, word.end - word.start);
    let revealP = 1;

    if (revealMode === "line-fade" || revealMode === "line-slide") {
      revealP = enterEased;
    } else if (revealMode === "character-by-character") {
      revealP = normalizedProgress(time, word.start - 0.04, word.end);
    } else {
      // word-by-word
      revealP = normalizedProgress(
        time,
        word.start - 0.06,
        word.start + Math.min(0.28, wordSpan * 0.85),
      );
    }

    const revealed = easings.easeOutCubic(revealP);
    const isCurrent = time >= word.start - 0.04 && time <= word.end + 0.08;

    // Peak emphasis near the middle of the active word
    const activePhase = normalizedProgress(time, word.start, word.end);
    const emphasis = isCurrent
      ? Math.sin(activePhase * Math.PI) * (0.85 + audio.mid * 0.35 * reactivity)
      : 0;

    // Kinetic fragmentation scatter during exit or high-energy preset
    const seed = hashString(`${word.id}:${idx}`);
    const dirX = ((seed % 200) / 100 - 1) * 34;
    const dirY = (((seed >> 8) % 200) / 100 - 1) * 22;
    const rotDrift = (((seed >> 16) % 100) / 50 - 1) * 7;

    const fragAmount = kineticFragmentation ? exitEased * motionMult : 0;
    const translateX = dirX * fragAmount;
    const translateY =
      lerp(14 * motionMult, 0, revealed) +
      dirY * fragAmount -
      emphasis * 4 * motionMult;
    const scale =
      1 +
      emphasis * 0.065 * motionMult +
      audio.beatImpulse * 0.03 * reactivity;
    const rotation = rotDrift * fragAmount;

    const opacity =
      revealMode === "line-fade" || revealMode === "line-slide"
        ? lineOpacity
        : clamp(0.2 + 0.8 * revealed, 0, 1) * lineOpacity;

    const charsVisible =
      revealMode === "character-by-character"
        ? Math.max(0, Math.ceil(word.text.length * clamp(revealP * 1.15, 0, 1)))
        : word.text.length;

    return {
      id: word.id,
      text: word.text,
      revealProgress: revealed,
      emphasis: clamp(emphasis, 0, 1),
      opacity,
      translateX,
      translateY,
      scale,
      rotation,
      isCurrent,
      charsVisible,
    };
  });

  // Responsive automatic wrapping tuned to editorial serif scale
  const maxChars =
    viewportWidth < 520
      ? 16
      : viewportWidth < 900
        ? 24
        : viewportWidth < 1440
          ? 32
          : 38;
  const widthBucket = Math.round(viewportWidth / 80);
  const rowIndices = computeWordRowIndices(
    evaluatedWords,
    maxChars,
    `${line.id}:${widthBucket}`,
  );

  const wrappedRows: EvaluatedWordState[][] = [];
  for (let i = 0; i < evaluatedWords.length; i++) {
    const r = rowIndices[i];
    if (!wrappedRows[r]) wrappedRows[r] = [];
    wrappedRows[r].push(evaluatedWords[i]);
  }

  return {
    hasActiveLine: true,
    isInstrumental: false,
    activeLine: line,
    nextLine,
    prevLine,
    lineProgress,
    lineOpacity,
    lineTranslateY,
    letterSpacingEm,
    words: evaluatedWords,
    wrappedRows,
  };
}
