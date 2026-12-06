import { normalizedProgress } from "@/engine/core/math";
import type {
  FlattenedSyllable,
  FlattenedWord,
  LyricTimeline,
} from "./lyricTimeline";
import type { LyricLine } from "@/types/contracts";

export interface CursorSnapshot {
  time: number;
  activeLineIndex: number; // -1 when instrumental
  nextLineIndex: number; // -1 after last line
  activeWordIndex: number; // -1 if none
  activeSyllableIndex: number; // -1 if none
  activeLine: LyricLine | null;
  nextLine: LyricLine | null;
  activeWord: FlattenedWord | null;
  activeSyllable: FlattenedSyllable | null;
  lineProgress: number; // 0..1
  wordProgress: number; // 0..1
  syllableProgress: number; // 0..1
  isInstrumental: boolean;
}

/**
 * Binary search for the rightmost interval whose start <= t + leadIn
 * and whose end >= t - linger (handles overlapping vocal lines gracefully).
 */
function findActiveInterval(
  starts: Float64Array,
  ends: Float64Array,
  t: number,
  leadIn = 0,
  linger = 0,
): number {
  const n = starts.length;
  if (n === 0) return -1;

  // Binary search upper bound for starts[idx] <= t + leadIn
  let lo = 0;
  let hi = n - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= t + leadIn) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // Walk backward a few items if intervals overlap
  for (let i = candidate; i >= 0 && i >= candidate - 4; i--) {
    if (t >= starts[i] - leadIn && t <= ends[i] + linger) {
      return i;
    }
  }
  return -1;
}

function findNextInterval(starts: Float64Array, t: number): number {
  const n = starts.length;
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] > t) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

/**
 * Stateless O(log n) cursor mapping authoritative audio time `t` to active
 * line, word, and syllable state with zero timing drift.
 */
export class TimelineCursor {
  constructor(private readonly timeline: LyricTimeline) {}

  at(t: number): CursorSnapshot {
    const tl = this.timeline;
    const lineIdx = findActiveInterval(tl.lineStarts, tl.lineEnds, t, 0.18, 0.45);
    const nextLineIdx =
      lineIdx >= 0
        ? lineIdx + 1 < tl.lines.length
          ? lineIdx + 1
          : -1
        : findNextInterval(tl.lineStarts, t);

    const wordIdx = findActiveInterval(tl.wordStarts, tl.wordEnds, t, 0.04, 0.08);
    const sylIdx = findActiveInterval(
      tl.syllableStarts,
      tl.syllableEnds,
      t,
      0.02,
      0.06,
    );

    const activeLine = lineIdx >= 0 ? tl.lines[lineIdx] : null;
    const nextLine = nextLineIdx >= 0 ? tl.lines[nextLineIdx] : null;
    const activeWord = wordIdx >= 0 ? tl.words[wordIdx] : null;
    const activeSyllable = sylIdx >= 0 ? tl.syllables[sylIdx] : null;

    return {
      time: t,
      activeLineIndex: lineIdx,
      nextLineIndex: nextLineIdx,
      activeWordIndex: wordIdx,
      activeSyllableIndex: sylIdx,
      activeLine,
      nextLine,
      activeWord,
      activeSyllable,
      lineProgress: activeLine
        ? normalizedProgress(t, activeLine.start, activeLine.end)
        : 0,
      wordProgress: activeWord
        ? normalizedProgress(t, activeWord.word.start, activeWord.word.end)
        : 0,
      syllableProgress: activeSyllable
        ? normalizedProgress(
            t,
            activeSyllable.syllable.start,
            activeSyllable.syllable.end,
          )
        : 0,
      isInstrumental: lineIdx === -1,
    };
  }
}
