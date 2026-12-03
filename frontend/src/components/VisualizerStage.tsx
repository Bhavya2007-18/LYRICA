"use client";

import { useEffect, useRef } from "react";
import type {
  AudioFeatures,
  LyricsDocument,
  PlaybackClock,
  ScenePlan,
  VisualizerSettings,
} from "@/types/contracts";
import { VisualizerRuntime } from "@/engine/rendering/stageRenderer";

interface VisualizerStageProps {
  clock: PlaybackClock;
  lyrics: LyricsDocument | null;
  scenes?: ScenePlan[] | null;
  settings: VisualizerSettings;
  audioProvider?: (() => AudioFeatures) | null;
  className?: string;
  onRuntimeReady?: (runtime: VisualizerRuntime | null) => void;
}

/**
 * Thin React bridge that mounts the framework-independent VisualizerRuntime.
 * High-frequency animation runs exclusively inside VisualizerRuntime's rAF loop
 * with zero per-frame React state updates.
 */
export function VisualizerStage({
  clock,
  lyrics,
  scenes,
  settings,
  audioProvider = null,
  className = "",
  onRuntimeReady,
}: VisualizerStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<VisualizerRuntime | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const runtime = new VisualizerRuntime(el);
    runtimeRef.current = runtime;
    runtime.setClock(clock);
    runtime.setAudioProvider(audioProvider);
    runtime.setSettings(settings);
    runtime.setLyrics(lyrics, scenes);
    runtime.start();
    onRuntimeReady?.(runtime);

    return () => {
      onRuntimeReady?.(null);
      runtime.destroy();
      runtimeRef.current = null;
    };
    // Mount lifecycle only; updates are pushed imperatively in targeted effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    runtimeRef.current?.setClock(clock);
  }, [clock]);

  useEffect(() => {
    runtimeRef.current?.setAudioProvider(audioProvider);
  }, [audioProvider]);

  useEffect(() => {
    runtimeRef.current?.setLyrics(lyrics, scenes);
  }, [lyrics, scenes]);

  useEffect(() => {
    runtimeRef.current?.setSettings(settings);
  }, [settings]);

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full select-none ${className}`}
      role="img"
      aria-label="Synchronized kinetic botanical lyric visualization"
    />
  );
}
