import { describe, expect, it } from "vitest";
import { parseTrackTitleAndArtist } from "@/audio/decoder/validateAudio";
import { getBotanicalAsset } from "@/engine/assets/botanicalRegistry";
import { VirtualClock } from "@/engine/core/clock";
import { clamp, normalizedProgress, ZERO_AUDIO_FEATURES } from "@/engine/core/math";
import { easings } from "@/engine/motion/easings";
import { DEFAULT_VISUALIZER_SETTINGS, PRESET_LIST } from "@/engine/scenes/presets";
import {
  buildDefaultScenesFromLyrics,
  resolveActiveScenes,
  validateScenePlansClient,
} from "@/engine/scenes/sceneManager";
import { evaluateFrame } from "@/engine/timeline/evaluator";
import { SIGNATURE_DEMO_LYRICS } from "@/lyrics/models/sampleLyrics";
import {
  importPlainLyrics,
  parseLrcLyrics,
  validateLyricsDocumentClient,
} from "@/lyrics/synchronization/lyricUtils";

describe("Deterministic Visualizer Engine", () => {
  it("clamps progress safely across boundaries and non-finite values", () => {
    expect(normalizedProgress(-5, 0, 10)).toBe(0);
    expect(normalizedProgress(5, 0, 10)).toBe(0.5);
    expect(normalizedProgress(15, 0, 10)).toBe(1);
    expect(normalizedProgress(Number.NaN, 0, 10)).toBe(0);
    expect(clamp(Number.POSITIVE_INFINITY, 0, 1)).toBe(0);
  });

  it("satisfies easing boundary invariants", () => {
    for (const fn of Object.values(easings)) {
      expect(fn(0)).toBeCloseTo(0, 4);
      expect(fn(1)).toBeCloseTo(1, 2);
    }
  });

  it("supports VirtualClock play, pause, seek, restart, and playback rate", () => {
    let nowMs = 1000;
    const clock = new VirtualClock(30, { loop: false, nowFn: () => nowMs });
    clock.play();
    nowMs = 3000; // +2s at 1x
    expect(clock.getSnapshot().currentTime).toBeCloseTo(2.0, 4);

    clock.setPlaybackRate(2.0);
    nowMs = 5000; // +2s * 2x = +4s -> 6.0s
    expect(clock.getSnapshot().currentTime).toBeCloseTo(6.0, 4);

    clock.pause();
    nowMs = 9000; // paused -> frozen at 6.0s
    expect(clock.getSnapshot().currentTime).toBeCloseTo(6.0, 4);

    clock.seek(14.5);
    expect(clock.getSnapshot().currentTime).toBeCloseTo(14.5, 4);

    clock.restart();
    expect(clock.getSnapshot().currentTime).toBe(0);
  });

  it("reconstructs identical scene state after scrubbing forward and backward", () => {
    const scenes = buildDefaultScenesFromLyrics(SIGNATURE_DEMO_LYRICS);
    const viewport = { width: 1440, height: 900 };

    const first = evaluateFrame({
      time: 7.2,
      lyrics: SIGNATURE_DEMO_LYRICS,
      scenes,
      settings: DEFAULT_VISUALIZER_SETTINGS,
      audio: ZERO_AUDIO_FEATURES,
      viewport,
    });

    // Scrub far forward
    evaluateFrame({
      time: 24.0,
      lyrics: SIGNATURE_DEMO_LYRICS,
      scenes,
      settings: DEFAULT_VISUALIZER_SETTINGS,
      audio: ZERO_AUDIO_FEATURES,
      viewport,
    });

    // Scrub back to exact timestamp 7.2s
    const second = evaluateFrame({
      time: 7.2,
      lyrics: SIGNATURE_DEMO_LYRICS,
      scenes,
      settings: DEFAULT_VISUALIZER_SETTINGS,
      audio: ZERO_AUDIO_FEATURES,
      viewport,
    });

    expect(second.lyricState.activeLine?.id).toBe(first.lyricState.activeLine?.id);
    expect(second.illustrations).toEqual(first.illustrations);
  });

  it("resolves overlapping scene transitions smoothly", () => {
    const scenes = [
      {
        id: "s1",
        start: 0,
        end: 10,
        composition: "centered-editorial",
        typography: {},
        elements: [],
      },
      {
        id: "s2",
        start: 9,
        end: 20,
        composition: "split-botanical",
        typography: {},
        elements: [],
      },
    ];
    const active = resolveActiveScenes(scenes, 9.5);
    expect(active.map((a) => a.scene.id)).toEqual(["s1", "s2"]);
    expect(active[0].weight).toBeGreaterThan(0);
    expect(active[1].weight).toBeGreaterThan(0);
  });

  it("adapts typography wrapping and layout between mobile and desktop viewports", () => {
    const scenes = buildDefaultScenesFromLyrics(SIGNATURE_DEMO_LYRICS);
    const mobile = evaluateFrame({
      time: 2.0,
      lyrics: SIGNATURE_DEMO_LYRICS,
      scenes,
      settings: DEFAULT_VISUALIZER_SETTINGS,
      audio: ZERO_AUDIO_FEATURES,
      viewport: { width: 375, height: 812 },
    });
    const desktop = evaluateFrame({
      time: 2.0,
      lyrics: SIGNATURE_DEMO_LYRICS,
      scenes,
      settings: DEFAULT_VISUALIZER_SETTINGS,
      audio: ZERO_AUDIO_FEATURES,
      viewport: { width: 1440, height: 900 },
    });
    expect(mobile.layout.isCompact).toBe(true);
    expect(desktop.layout.isCompact).toBe(false);
    expect(mobile.lyricState.wrappedRows.length).toBeGreaterThanOrEqual(
      desktop.lyricState.wrappedRows.length,
    );
  });

  it("falls back gracefully on missing assets and rejects invalid scene plans", () => {
    const missing = getBotanicalAsset("does.not.exist");
    expect(missing.isFallback).toBe(true);
    expect(missing.definition.buildMarkup).toBeTypeOf("function");

    const bad = validateScenePlansClient([
      {
        id: "bad-1",
        start: 10,
        end: 5,
        composition: "centered-editorial",
        elements: [],
      },
    ]);
    expect(bad.valid).toBe(false);
    expect(PRESET_LIST.length).toBe(5);
  });

  it("parses LRC and plain lyrics without fabricating word-level timestamps", () => {
    const lrc = parseLrcLyrics(
      "[00:02.50] Crimson roses awake\n[00:07.00] Cobalt vines unfold",
      30,
    );
    expect(lrc.lines).toHaveLength(2);
    expect(lrc.lines[0].start).toBe(2.5);
    expect(lrc.lines[0].words).toEqual([]);
    expect(validateLyricsDocumentClient(lrc)).toEqual([]);

    const plain = importPlainLyrics("Line one\nLine two", 20);
    expect(plain.lines).toHaveLength(2);
    expect(plain.lines[0].uncertain).toBe(true);
    expect(plain.lines[0].words).toEqual([]);

    expect(parseTrackTitleAndArtist("Arijit Singh - Tum Hi Ho.mp3")).toEqual({
      artist: "Arijit Singh",
      title: "Tum Hi Ho",
    });
  });
});
