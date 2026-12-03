import type { LyricLine, LyricsDocument, TimedWord } from "@/types/contracts";

function makeTimedLine(
  id: string,
  start: number,
  end: number,
  text: string,
): LyricLine {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const span = Math.max(0.4, end - start);
  const weights = tokens.map((t) => Math.max(2, t.length));
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = start;
  const words: TimedWord[] = tokens.map((tok, idx) => {
    const share = (span * weights[idx]) / total;
    const wStart = Number(cursor.toFixed(3));
    const wEnd = Number(
      (idx === tokens.length - 1 ? end : cursor + share).toFixed(3),
    );
    cursor = wEnd;
    return {
      id: `${id}-w${idx + 1}`,
      text: tok,
      start: wStart,
      end: Math.max(wStart, wEnd),
      confidence: 1,
    };
  });

  return { id, start, end, text, words };
}

/** Curated poetic showcase used on the Landing Hero & Standalone Visualizer Playground. */
export const SIGNATURE_DEMO_LYRICS: LyricsDocument = {
  id: "demo-botanical-noir",
  language: "en",
  source: "manual",
  version: 1,
  duration: 28,
  lines: [
    makeTimedLine("demo-l1", 0.4, 4.8, "Where crimson roses wake in obsidian light"),
    makeTimedLine("demo-l2", 5.2, 9.6, "Cobalt vines trace every quiet breath"),
    makeTimedLine("demo-l3", 10.6, 15.2, "Let every syllable bloom across the dark"),
    makeTimedLine("demo-l4", 15.8, 20.6, "Petals scatter when the low notes rise"),
    makeTimedLine("demo-l5", 21.4, 26.8, "Hold the silence until the chorus returns"),
  ],
};

export const BILINGUAL_DEMO_LYRICS: LyricsDocument = {
  id: "demo-hinglish-nocturne",
  language: "hi-en",
  source: "manual",
  version: 1,
  duration: 24,
  lines: [
    makeTimedLine("bi-l1", 0.4, 5.2, "Raat ke sannate mein surkh gulaab khile"),
    makeTimedLine("bi-l2", 5.8, 10.8, "Falling softly through electric midnight blue"),
    makeTimedLine("bi-l3", 11.6, 16.8, "Har lafz ek tasveer ban ke bikhar gaya"),
    makeTimedLine("bi-l4", 17.4, 23.2, "Stay in the stillness where the music breathes"),
  ],
};

/**
 * Converts arbitrary user-entered multi-line text in the Standalone Playground
 * into an evenly paced, deterministic LyricsDocument so users can test typography,
 * botanical composition, and timeline scrubbing immediately without an audio file.
 */
export function buildPlaygroundLyricsFromText(
  rawText: string,
  secondsPerLine = 4.6,
): LyricsDocument {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return SIGNATURE_DEMO_LYRICS;
  }

  let cursor = 0.4;
  const lines: LyricLine[] = rawLines.map((text, idx) => {
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    const dur = Math.max(2.6, Math.min(6.5, secondsPerLine * (0.65 + wordCount * 0.08)));
    const start = Number(cursor.toFixed(3));
    const end = Number((cursor + dur).toFixed(3));
    cursor = end + 0.55;
    return makeTimedLine(`pg-l${idx + 1}`, start, end, text);
  });

  return {
    id: `playground-${rawLines.length}-${rawText.length}`,
    language: "en",
    source: "manual",
    version: 1,
    duration: Number((cursor + 0.6).toFixed(3)),
    lines,
  };
}
