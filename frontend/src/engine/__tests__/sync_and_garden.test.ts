import { describe, expect, it } from "vitest";
import type { LyricsDocument } from "@/types/contracts";
import { buildLineGardenLayout } from "@/engine/typeGarden/gardenModel";
import { LyricEventDispatcher } from "@/lyrics/timeline/eventDispatcher";
import { LyricTimeline } from "@/lyrics/timeline/lyricTimeline";
import { TimelineCursor } from "@/lyrics/timeline/timelineCursor";

const SAMPLE_V2_DOC: LyricsDocument = {
  schema_version: 2,
  id: "v2-test",
  source: "generated",
  granularity: "syllable",
  version: 1,
  duration: 14,
  lines: [
    {
      id: "l001",
      start: 2.0,
      end: 6.0,
      text: "Forever roses bloom",
      words: [
        {
          id: "l001-w1",
          text: "Forever",
          start: 2.0,
          end: 3.6,
          timing_source: "forced_alignment_chars",
          syllables: [
            { id: "s1", text: "For", start: 2.0, end: 2.25, timing_source: "forced_alignment_chars" },
            { id: "s2", text: "ev", start: 2.25, end: 3.3, timing_source: "forced_alignment_chars", sustained: true },
            { id: "s3", text: "er", start: 3.3, end: 3.6, timing_source: "forced_alignment_chars" },
          ],
        },
        {
          id: "l001-w2",
          text: "roses",
          start: 3.7,
          end: 4.5,
          timing_source: "forced_alignment_chars",
          syllables: [
            { id: "s4", text: "ro", start: 3.7, end: 4.1, timing_source: "forced_alignment_chars" },
            { id: "s5", text: "ses", start: 4.1, end: 4.5, timing_source: "forced_alignment_chars" },
          ],
        },
        {
          id: "l001-w3",
          text: "bloom",
          start: 4.6,
          end: 6.0,
          timing_source: "forced_alignment_chars",
          syllables: [
            { id: "s6", text: "bloom", start: 4.6, end: 6.0, timing_source: "forced_alignment_chars", sustained: true },
          ],
        },
      ],
    },
    {
      id: "l002",
      start: 9.0,
      end: 12.0,
      text: "Quiet midnight rain",
      words: [],
    },
  ],
};

describe("Real-Time Sync Engine & Type Garden Model", () => {
  it("locates active line, word, and syllable via O(log n) binary search and detects instrumental gaps", () => {
    const timeline = new LyricTimeline(SAMPLE_V2_DOC);
    const cursor = new TimelineCursor(timeline);

    // Instrumental intro before 2.0s
    const intro = cursor.at(0.8);
    expect(intro.isInstrumental).toBe(true);
    expect(intro.nextLine?.id).toBe("l001");

    // Inside sustained middle syllable 'ev' (2.25..3.30)
    const mid = cursor.at(2.775);
    expect(mid.isInstrumental).toBe(false);
    expect(mid.activeLine?.id).toBe("l001");
    expect(mid.activeWord?.word.text).toBe("Forever");
    expect(mid.activeSyllable?.syllable.text).toBe("ev");
    expect(mid.syllableProgress).toBeCloseTo(0.5, 2);

    // Mid-song instrumental gap (7.5s between l001 and l002)
    const gap = cursor.at(7.5);
    expect(gap.isInstrumental).toBe(true);
    expect(gap.nextLine?.id).toBe("l002");
  });

  it("emits enter/exit during playback and rebuilds via single seek event on jumps", () => {
    const timeline = new LyricTimeline(SAMPLE_V2_DOC);
    const cursor = new TimelineCursor(timeline);
    const dispatcher = new LyricEventDispatcher();

    // First sample triggers initial seek sync
    expect(dispatcher.update(cursor.at(2.05))[0].kind).toBe("seek");

    // Step smoothly into next syllable 'ev' at 2.30s -> emits syllable:enter
    const evs = dispatcher.update(cursor.at(2.30));
    expect(evs.some((e) => e.kind === "syllable:enter")).toBe(true);

    // Jump backward/forward by >0.28s -> single seek event, no replayed skipped events
    const jumpEvs = dispatcher.update(cursor.at(10.0));
    expect(jumpEvs).toHaveLength(1);
    expect(jumpEvs[0].kind).toBe("seek");
  });

  it("builds deterministic Type Garden shoots scaled by syllable duration and flags estimated lines", () => {
    const measure = (text: string, size: number) => text.length * size * 0.52;
    const layoutA = buildLineGardenLayout({
      line: SAMPLE_V2_DOC.lines[0],
      viewportWidth: 1440,
      viewportHeight: 900,
      measureTextWidth: measure,
      floralScale: 1.0,
      visualDensity: 1.0,
    });
    const layoutB = buildLineGardenLayout({
      line: SAMPLE_V2_DOC.lines[0],
      viewportWidth: 1440,
      viewportHeight: 900,
      measureTextWidth: measure,
      floralScale: 1.0,
      visualDensity: 1.0,
    });

    expect(layoutA).toEqual(layoutB);
    expect(layoutA.isEstimatedOnly).toBe(false);
    expect(layoutA.units).toHaveLength(6); // 6 real syllables

    // Sustained syllable 'bloom' (1.4s) produces blooming rose shoot(s)
    const bloomUnit = layoutA.units[5];
    expect(bloomUnit.sustained).toBe(true);
    expect(bloomUnit.shoots.some((s) => s.hasRose)).toBe(true);

    // Line with empty words[] is honestly marked estimated
    const estLayout = buildLineGardenLayout({
      line: SAMPLE_V2_DOC.lines[1],
      viewportWidth: 1440,
      viewportHeight: 900,
      measureTextWidth: measure,
      floralScale: 1.0,
      visualDensity: 1.0,
    });
    expect(estLayout.isEstimatedOnly).toBe(true);
  });
});
