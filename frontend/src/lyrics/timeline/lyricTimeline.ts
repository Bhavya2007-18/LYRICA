import type {
  Granularity,
  LyricLine,
  LyricsDocument,
  TimedSyllable,
  TimedWord,
} from "@/types/contracts";

export interface FlattenedWord {
  index: number;
  lineIndex: number;
  word: TimedWord;
  syllableStartIdx: number;
  syllableCount: number;
}

export interface FlattenedSyllable {
  index: number;
  lineIndex: number;
  wordIndex: number;
  syllable: TimedSyllable;
}

/**
 * Immutable flattened timeline index backed by Float64Arrays for zero-allocation
 * O(log n) lookup inside the 60 FPS rendering loop.
 */
export class LyricTimeline {
  readonly doc: LyricsDocument | null;
  readonly version: number;
  readonly granularity: Granularity;
  readonly lines: readonly LyricLine[];
  readonly lineStarts: Float64Array;
  readonly lineEnds: Float64Array;

  readonly words: readonly FlattenedWord[];
  readonly wordStarts: Float64Array;
  readonly wordEnds: Float64Array;

  readonly syllables: readonly FlattenedSyllable[];
  readonly syllableStarts: Float64Array;
  readonly syllableEnds: Float64Array;

  constructor(doc: LyricsDocument | null) {
    this.doc = doc;
    this.version = doc?.version ?? 0;
    this.granularity = doc?.granularity ?? "word";

    const lines = doc?.lines ?? [];
    this.lines = lines;
    this.lineStarts = new Float64Array(lines.length);
    this.lineEnds = new Float64Array(lines.length);

    const flatWords: FlattenedWord[] = [];
    const flatSyllables: FlattenedSyllable[] = [];

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      this.lineStarts[li] = line.start;
      this.lineEnds[li] = line.end;

      const lineWords = line.words ?? [];
      for (let wi = 0; wi < lineWords.length; wi++) {
        const word = lineWords[wi];
        const wordIdx = flatWords.length;
        const sylStartIdx = flatSyllables.length;
        const wordSyls = word.syllables ?? [];

        for (let si = 0; si < wordSyls.length; si++) {
          flatSyllables.push({
            index: flatSyllables.length,
            lineIndex: li,
            wordIndex: wordIdx,
            syllable: wordSyls[si],
          });
        }

        flatWords.push({
          index: wordIdx,
          lineIndex: li,
          word,
          syllableStartIdx: sylStartIdx,
          syllableCount: wordSyls.length,
        });
      }
    }

    this.words = flatWords;
    this.wordStarts = new Float64Array(flatWords.length);
    this.wordEnds = new Float64Array(flatWords.length);
    for (let i = 0; i < flatWords.length; i++) {
      this.wordStarts[i] = flatWords[i].word.start;
      this.wordEnds[i] = flatWords[i].word.end;
    }

    this.syllables = flatSyllables;
    this.syllableStarts = new Float64Array(flatSyllables.length);
    this.syllableEnds = new Float64Array(flatSyllables.length);
    for (let i = 0; i < flatSyllables.length; i++) {
      this.syllableStarts[i] = flatSyllables[i].syllable.start;
      this.syllableEnds[i] = flatSyllables[i].syllable.end;
    }
  }
}
