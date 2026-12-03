import type { LyricLine, LyricsDocument } from "@/types/contracts";

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Parses standard LRC timestamps (`[mm:ss.xx] Line text`) into a LyricsDocument.
 * Explicitly leaves `words: []` because LRC provides line-level timing only —
 * never fabricating word-level timestamps when none exist.
 */
export function parseLrcLyrics(
  rawLrc: string,
  trackDuration: number,
  docId = "lrc-import",
): LyricsDocument {
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const entries: Array<{ start: number; text: string }> = [];

  for (const rawLine of rawLrc.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;
    while ((match = regex.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracStr = match[3] ?? "0";
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      timestamps.push(mins * 60 + secs + frac);
    }
    const text = rawLine.replace(regex, "").trim();
    if (!text) continue;
    for (const start of timestamps) {
      entries.push({ start: Number(start.toFixed(3)), text });
    }
  }

  entries.sort((a, b) => a.start - b.start);

  const lines: LyricLine[] = entries.map((entry, idx) => {
    const nextStart =
      idx + 1 < entries.length
        ? entries[idx + 1].start
        : Math.max(entry.start + 4, trackDuration || entry.start + 4);
    const end = Number(Math.max(entry.start + 0.5, nextStart - 0.15).toFixed(3));
    return {
      id: `lrc-${idx + 1}`,
      start: entry.start,
      end,
      text: entry.text,
      words: [], // Line-level timing only; do not fabricate word timestamps
    };
  });

  return {
    id: docId,
    source: "imported",
    version: 1,
    duration: trackDuration > 0 ? trackDuration : undefined,
    lines,
  };
}

/**
 * Distributes plain unsynchronized lyrics across track duration for editing,
 * marking every line `uncertain: true` and keeping `words: []` so users know
 * timing needs manual adjustment or backend alignment.
 */
export function importPlainLyrics(
  rawText: string,
  trackDuration: number,
  docId = "manual-lyrics",
): LyricsDocument {
  const nonEmpty = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (nonEmpty.length === 0) {
    return { id: docId, source: "manual", version: 1, lines: [] };
  }

  const totalSpan = Math.max(nonEmpty.length * 3, trackDuration || nonEmpty.length * 4);
  const step = totalSpan / nonEmpty.length;

  const lines: LyricLine[] = nonEmpty.map((text, idx) => {
    const start = Number((idx * step).toFixed(3));
    const end = Number(Math.max(start + 0.5, (idx + 1) * step - 0.2).toFixed(3));
    return {
      id: `manual-${idx + 1}`,
      start,
      end,
      text,
      words: [],
      uncertain: true,
    };
  });

  return {
    id: docId,
    source: "manual",
    version: 1,
    duration: trackDuration > 0 ? trackDuration : totalSpan,
    lines,
  };
}

export function validateLyricsDocumentClient(doc: LyricsDocument): string[] {
  const errors: string[] = [];
  for (let i = 0; i < doc.lines.length; i++) {
    const line = doc.lines[i];
    if (!Number.isFinite(line.start) || !Number.isFinite(line.end) || line.start < 0 || line.start > line.end) {
      errors.push(`Line ${i + 1}: invalid timestamp range (${line.start}–${line.end}).`);
    }
    if (i > 0 && line.start < doc.lines[i - 1].start) {
      errors.push(`Line ${i + 1}: lines must be ordered by start time.`);
    }
    for (let w = 0; w < line.words.length; w++) {
      const word = line.words[w];
      if (!Number.isFinite(word.start) || !Number.isFinite(word.end) || word.start < 0 || word.start > word.end) {
        errors.push(`Line ${i + 1}, word "${word.text}": invalid timestamp range.`);
      }
      if (w > 0 && word.start < line.words[w - 1].start) {
        errors.push(`Line ${i + 1}: words must be ordered by start time.`);
      }
    }
  }
  return errors;
}
