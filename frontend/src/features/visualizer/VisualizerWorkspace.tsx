"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  FileEdit,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  LyricsDocument,
  PlaybackClock,
  ScenePlan,
  TrackItem,
  VisualizerPresetId,
  VisualizerSettings,
} from "@/types/contracts";
import { PlaybackController } from "@/audio/playback/playbackController";
import { VisualizerStage } from "@/components/VisualizerStage";
import { VirtualClock } from "@/engine/core/clock";
import type { VisualizerRuntime } from "@/engine/rendering/stageRenderer";
import {
  applyPresetDefaults,
  PRESET_LIST,
} from "@/engine/scenes/presets";
import { buildDefaultScenesFromLyrics } from "@/engine/scenes/sceneManager";
import { CustomizationDrawer } from "@/features/visualizer/CustomizationDrawer";
import { LyricsEditorDrawer } from "@/features/lyrics-editor/LyricsEditorDrawer";
import { SIGNATURE_DEMO_LYRICS } from "@/lyrics/models/sampleLyrics";
import {
  loadLibraryTracks,
  loadTrackAudioBlob,
  loadVisualizerSettings,
  saveLibraryTracks,
  saveVisualizerSettings,
} from "@/lyrics/storage/libraryStore";
import { formatTime } from "@/lyrics/synchronization/lyricUtils";

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export function VisualizerWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const trackParam = searchParams.get("track");

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<VisualizerRuntime | null>(null);
  const playbackRef = useRef<PlaybackController | null>(null);
  const sliderRef = useRef<HTMLInputElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);

  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [activeTrack, setActiveTrack] = useState<TrackItem | null>(null);
  const [audioLoadError, setAudioLoadError] = useState<string | null>(null);

  const [lyrics, setLyrics] = useState<LyricsDocument>(SIGNATURE_DEMO_LYRICS);
  const [scenes, setScenes] = useState<ScenePlan[]>(() =>
    buildDefaultScenesFromLyrics(SIGNATURE_DEMO_LYRICS),
  );
  const [settings, setSettings] = useState<VisualizerSettings>(() =>
    loadVisualizerSettings(),
  );

  // Low-frequency player UI state (never updated per frame)
  const [isPlaying, setIsPlaying] = useState(true);
  const [duration, setDuration] = useState<number>(
    SIGNATURE_DEMO_LYRICS.duration ?? 28,
  );
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);

  const isPlaygroundMode = !activeTrack;

  const virtualClock = useMemo(
    () =>
      new VirtualClock(SIGNATURE_DEMO_LYRICS.duration ?? 28, {
        loop: true,
        autoPlay: true,
      }),
    [],
  );

  // Create PlaybackController lazily on client mount
  const [mediaClockReady, setMediaClockReady] = useState(false);
  useEffect(() => {
    const controller = new PlaybackController();
    playbackRef.current = controller;
    setMediaClockReady(true);

    const unsub = controller.subscribe((state) => {
      if (!trackParam) return;
      setIsPlaying(state.isPlaying);
      if (state.duration > 0) setDuration(state.duration);
      setVolume(state.volume);
      setMuted(state.muted);
      setPlaybackRate(state.playbackRate);
      if (state.error) setAudioLoadError(state.error);
    });

    return () => {
      unsub();
      controller.destroy();
      playbackRef.current = null;
    };
  }, [trackParam]);

  // Load library tracks and active track audio blob if ?track=... is provided
  useEffect(() => {
    const all = loadLibraryTracks();
    setTracks(all);

    if (!trackParam) {
      setActiveTrack(null);
      setAudioLoadError(null);
      setLyrics(SIGNATURE_DEMO_LYRICS);
      setScenes(buildDefaultScenesFromLyrics(SIGNATURE_DEMO_LYRICS));
      virtualClock.setDuration(SIGNATURE_DEMO_LYRICS.duration ?? 28);
      virtualClock.restart();
      virtualClock.play();
      setDuration(SIGNATURE_DEMO_LYRICS.duration ?? 28);
      setIsPlaying(true);
      return;
    }

    const found = all.find((t) => t.id === trackParam) ?? null;
    if (!found) {
      setActiveTrack(null);
      setAudioLoadError(
        "Requested track was not found in your local library. Switched to Playground mode.",
      );
      return;
    }

    setActiveTrack(found);
    setAudioLoadError(null);
    virtualClock.pause();
    const doc = found.lyrics ?? {
      id: `empty-${found.id}`,
      source: "manual",
      version: 1,
      duration: found.duration,
      lines: [],
    };
    setLyrics(doc);
    setScenes(
      found.scenes && found.scenes.length > 0
        ? found.scenes
        : buildDefaultScenesFromLyrics(doc, found.duration),
    );
    setDuration(found.duration);
    setIsPlaying(false);

    if (!mediaClockReady || !playbackRef.current) return;
    let cancelled = false;

    void loadTrackAudioBlob(found.id).then((blob) => {
      if (cancelled || !playbackRef.current) return;
      if (!blob) {
        setAudioLoadError(
          "Audio file blob is missing from browser storage. Re-import this song in Studio & Library.",
        );
        return;
      }
      playbackRef.current.loadBlob(blob);
      void playbackRef.current.play();
    });

    return () => {
      cancelled = true;
    };
  }, [trackParam, mediaClockReady, virtualClock]);

  const activeClock: PlaybackClock =
    activeTrack && playbackRef.current ? playbackRef.current : virtualClock;

  const audioProvider = useCallback(() => {
    if (activeTrack && playbackRef.current) {
      return playbackRef.current.sampleAudioFeatures();
    }
    // Gentle deterministic synthetic breath in standalone playground so presets feel alive
    const t = virtualClock.getSnapshot().currentTime;
    const pulse = (Math.sin(t * 2.1) + 1) * 0.5;
    return {
      bass: 0.14 + pulse * 0.14,
      mid: 0.16 + Math.abs(Math.sin(t * 1.4)) * 0.14,
      treble: 0.1,
      amplitude: 0.18 + pulse * 0.1,
      energy: 0.16 + pulse * 0.12,
      beatImpulse: pulse > 0.92 ? 0.35 : 0.04,
      dynamicDelta: 0,
    };
  }, [activeTrack, virtualClock]);

  // Direct DOM scrubber updates from engine frame hook — ZERO React renders per frame!
  const handleRuntimeReady = useCallback((runtime: VisualizerRuntime | null) => {
    runtimeRef.current = runtime;
  }, []);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    let lastHudUpdate = 0;
    const unsub = rt.subscribeFrame((time) => {
      const now = performance.now();
      if (now - lastHudUpdate < 100) return;
      lastHudUpdate = now;
      if (sliderRef.current && !isScrubbingRef.current) {
        sliderRef.current.value = String(time);
      }
      if (timeTextRef.current) {
        timeTextRef.current.textContent = formatTime(time);
      }
    });
    return unsub;
  }, [activeTrack, mediaClockReady]);

  // Auto-hide understated controls after 4s of inactivity during playback
  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (isPlaying && !settingsOpen && !lyricsOpen) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 4000);
    }
  }, [isPlaying, settingsOpen, lyricsOpen]);

  useEffect(() => {
    if (!isPlaying || settingsOpen || lyricsOpen) {
      setControlsVisible(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      return;
    }
    revealControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [isPlaying, settingsOpen, lyricsOpen, revealControls]);

  const handleTogglePlay = useCallback(() => {
    if (activeTrack && playbackRef.current) {
      void playbackRef.current.togglePlay();
      return;
    }
    if (virtualClock.isPlaying) {
      virtualClock.pause();
      setIsPlaying(false);
    } else {
      virtualClock.play();
      setIsPlaying(true);
    }
  }, [activeTrack, virtualClock]);

  const handleSeek = useCallback(
    (seconds: number) => {
      if (activeTrack && playbackRef.current) {
        playbackRef.current.seek(seconds);
      } else {
        virtualClock.seek(seconds);
      }
      if (sliderRef.current) sliderRef.current.value = String(seconds);
      if (timeTextRef.current) timeTextRef.current.textContent = formatTime(seconds);
      runtimeRef.current?.renderOnce();
    },
    [activeTrack, virtualClock],
  );

  const handleRestart = useCallback(() => {
    handleSeek(0);
    if (!isPlaying) handleTogglePlay();
  }, [handleSeek, isPlaying, handleTogglePlay]);

  const handleRateCycle = useCallback(() => {
    const idx = PLAYBACK_RATES.indexOf(
      playbackRate as (typeof PLAYBACK_RATES)[number],
    );
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    setPlaybackRate(nextRate);
    if (activeTrack && playbackRef.current) {
      playbackRef.current.setPlaybackRate(nextRate);
    } else {
      virtualClock.setPlaybackRate(nextRate);
    }
  }, [playbackRate, activeTrack, virtualClock]);

  const handleVolume = (val: number) => {
    setVolume(val);
    playbackRef.current?.setVolume(val);
    if (val > 0 && muted) setMuted(false);
  };

  const handleToggleMute = useCallback(() => {
    playbackRef.current?.toggleMute();
    setMuted((m) => !m);
  }, []);

  const handleFullscreen = useCallback(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  }, []);

  useEffect(() => {
    const onFsChange = () =>
      setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const updateSettings = useCallback((next: VisualizerSettings) => {
    setSettings(next);
    saveVisualizerSettings(next);
  }, []);

  const handleSaveLyrics = (doc: LyricsDocument) => {
    setLyrics(doc);
    const nextScenes = buildDefaultScenesFromLyrics(
      doc,
      activeTrack?.duration ?? doc.duration ?? 28,
    );
    setScenes(nextScenes);

    if (activeTrack) {
      const updated = tracks.map((t) =>
        t.id === activeTrack.id ? { ...t, lyrics: doc, scenes: nextScenes } : t,
      );
      setTracks(updated);
      saveLibraryTracks(updated);
      setActiveTrack({ ...activeTrack, lyrics: doc, scenes: nextScenes });
    } else {
      const nextDur = doc.duration ?? 28;
      virtualClock.setDuration(nextDur);
      virtualClock.restart();
      setDuration(nextDur);
    }
  };

  // Previous / Next track navigation when playing from library
  const currentTrackIndex = activeTrack
    ? tracks.findIndex((t) => t.id === activeTrack.id)
    : -1;
  const hasPrevNext = activeTrack !== null && tracks.length > 1;

  const navigateTrack = (delta: number) => {
    if (!hasPrevNext || currentTrackIndex < 0) return;
    const nextIdx = (currentTrackIndex + delta + tracks.length) % tracks.length;
    router.push(`/visualizer?track=${encodeURIComponent(tracks[nextIdx].id)}`);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        const cur = activeClock.getSnapshot().currentTime;
        handleSeek(Math.min(duration, cur + 5));
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        const cur = activeClock.getSnapshot().currentTime;
        handleSeek(Math.max(0, cur - 5));
      } else if (e.key.toLowerCase() === "m") {
        handleToggleMute();
      } else if (e.key.toLowerCase() === "f") {
        handleFullscreen();
      } else if (e.key.toLowerCase() === "d") {
        updateSettings({ ...settings, showDiagnostics: !settings.showDiagnostics });
      } else if (e.key.toLowerCase() === "c") {
        setSettingsOpen((o) => !o);
      }
      revealControls();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleTogglePlay,
    handleSeek,
    handleToggleMute,
    handleFullscreen,
    activeClock,
    duration,
    settings,
    updateSettings,
    revealControls,
  ]);

  return (
    <div
      ref={stageWrapRef}
      onMouseMove={revealControls}
      onTouchStart={revealControls}
      className="relative h-screen w-screen overflow-hidden bg-[#050506] text-[#f4efe6]"
    >
      {/* Fullscreen Deterministic Botanical Stage */}
      <VisualizerStage
        clock={activeClock}
        lyrics={lyrics}
        scenes={scenes}
        settings={settings}
        audioProvider={audioProvider}
        onRuntimeReady={handleRuntimeReady}
      />

      {/* Top Subtle Overlay Bar */}
      <header
        className={`fixed top-0 left-0 right-0 z-30 flex items-center justify-between bg-gradient-to-b from-[#050506]/85 via-[#050506]/35 to-transparent px-6 py-5 transition-opacity duration-500 sm:px-8 ${
          controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="flex items-center gap-4">
          <Link
            href="/studio"
            className="inline-flex items-center gap-2 border border-[rgba(244,239,230,0.16)] bg-[#050506]/70 px-3.5 py-2 text-[10px] uppercase tracking-[0.2em] text-[#b9b2a8] transition-colors hover:border-[#f4efe6] hover:text-[#f4efe6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Library</span>
          </Link>

          <div className="hidden sm:block">
            <div className="font-editorial text-xl tracking-wide text-[#f4efe6]">
              {activeTrack ? activeTrack.title : "Visualizer Playground"}
            </div>
            <div className="text-[11px] text-[#9e988f]">
              {activeTrack
                ? `${activeTrack.artist} · Local BYOM`
                : "Standalone Deterministic Stage · Type any lyrics"}
            </div>
          </div>
        </div>

        {/* Quick Preset Strip */}
        <div className="hidden items-center gap-1.5 border border-[rgba(244,239,230,0.12)] bg-[#050506]/75 p-1 lg:flex">
          {PRESET_LIST.map((preset) => {
            const active = settings.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  updateSettings(
                    applyPresetDefaults(
                      settings,
                      preset.id as VisualizerPresetId,
                    ),
                  )
                }
                className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] transition-colors ${
                  active
                    ? "bg-[#dc1e35] text-[#f4efe6]"
                    : "text-[#9e988f] hover:text-[#f4efe6]"
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setLyricsOpen(true);
            }}
            className="inline-flex items-center gap-1.5 border border-[rgba(244,239,230,0.16)] bg-[#050506]/75 px-3.5 py-2 text-[10px] uppercase tracking-[0.18em] text-[#f4efe6] transition-colors hover:border-[#dc1e35]"
          >
            <FileEdit className="h-3.5 w-3.5" />
            <span>{isPlaygroundMode ? "Edit Text" : "Lyrics"}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({
                ...settings,
                showDiagnostics: !settings.showDiagnostics,
              })
            }
            title="Toggle FPS & Frame-Time Diagnostics (D)"
            aria-label="Toggle FPS Diagnostics"
            className={`border p-2 transition-colors ${
              settings.showDiagnostics
                ? "border-[#1d63ff] bg-[#1d63ff]/20 text-[#8ab4ff]"
                : "border-[rgba(244,239,230,0.16)] bg-[#050506]/75 text-[#9e988f] hover:text-[#f4efe6]"
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setLyricsOpen(false);
              setSettingsOpen(true);
            }}
            title="Art Direction & Presets (C)"
            aria-label="Open Visualization Settings"
            className="inline-flex items-center gap-1.5 border border-[rgba(244,239,230,0.16)] bg-[#050506]/75 px-3.5 py-2 text-[10px] uppercase tracking-[0.18em] text-[#f4efe6] transition-colors hover:border-[#f4efe6]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Customize</span>
          </button>
        </div>
      </header>

      {/* Error Toast if audio failed or autoplay blocked */}
      {audioLoadError && (
        <div
          role="alert"
          className="fixed top-20 left-1/2 z-40 -translate-x-1/2 border border-[#dc1e35]/50 bg-[#18090c]/95 px-5 py-3 text-xs text-[#ffb8c1]"
        >
          {audioLoadError}
        </div>
      )}

      {/* Minimal Understated Bottom Player Bar */}
      <footer
        className={`fixed right-0 bottom-0 left-0 z-30 bg-gradient-to-t from-[#050506]/92 via-[#050506]/60 to-transparent px-6 pb-6 pt-12 transition-opacity duration-500 sm:px-8 ${
          controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="mx-auto max-w-5xl space-y-3">
          {/* Seekable Timeline */}
          <div className="flex items-center gap-3">
            <span
              ref={timeTextRef}
              className="w-10 font-mono text-[11px] text-[#9e988f]"
            >
              0:00
            </span>
            <input
              ref={sliderRef}
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.05}
              defaultValue={0}
              aria-label="Seek playback timeline"
              onMouseDown={() => {
                isScrubbingRef.current = true;
              }}
              onTouchStart={() => {
                isScrubbingRef.current = true;
              }}
              onMouseUp={() => {
                isScrubbingRef.current = false;
              }}
              onTouchEnd={() => {
                isScrubbingRef.current = false;
              }}
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="studio-slider flex-1"
            />
            <span className="w-10 text-right font-mono text-[11px] text-[#9e988f]">
              {formatTime(duration)}
            </span>
          </div>

          {/* Transport & Utility Row */}
          <div className="flex items-center justify-between gap-4">
            {/* Left: Speed & Restart */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRestart}
                aria-label="Restart"
                title="Restart from 0:00"
                className="p-2 text-[#9e988f] transition-colors hover:text-[#f4efe6]"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleRateCycle}
                title="Adjust playback speed"
                className="border border-[rgba(244,239,230,0.16)] px-2.5 py-1 font-mono text-[11px] text-[#b9b2a8] transition-colors hover:border-[#f4efe6] hover:text-[#f4efe6]"
              >
                {playbackRate}x
              </button>
            </div>

            {/* Center: Prev / Play-Pause / Next */}
            <div className="flex items-center gap-4">
              <button
                type="button"
                disabled={!hasPrevNext}
                onClick={() => navigateTrack(-1)}
                aria-label="Previous track"
                className="p-2 text-[#9e988f] transition-colors hover:text-[#f4efe6] disabled:opacity-25"
              >
                <SkipBack className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(244,239,230,0.3)] bg-[#f4efe6] text-[#050506] transition-transform hover:scale-105"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                )}
              </button>

              <button
                type="button"
                disabled={!hasPrevNext}
                onClick={() => navigateTrack(1)}
                aria-label="Next track"
                className="p-2 text-[#9e988f] transition-colors hover:text-[#f4efe6] disabled:opacity-25"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            {/* Right: Volume & Fullscreen */}
            <div className="flex items-center gap-3">
              {!isPlaygroundMode && (
                <div className="hidden items-center gap-2 sm:flex">
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    aria-label={muted ? "Unmute" : "Mute"}
                    className="text-[#9e988f] transition-colors hover:text-[#f4efe6]"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={muted ? 0 : volume}
                    aria-label="Volume"
                    onChange={(e) => handleVolume(Number(e.target.value))}
                    className="studio-slider w-20"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleFullscreen}
                aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                title="Toggle Fullscreen (F)"
                className="p-2 text-[#9e988f] transition-colors hover:text-[#f4efe6]"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Customization Drawer */}
      <CustomizationDrawer
        open={settingsOpen}
        settings={settings}
        onChange={updateSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Lyrics / Playground Text Editor Drawer */}
      <LyricsEditorDrawer
        open={lyricsOpen}
        isPlaygroundMode={isPlaygroundMode}
        trackDuration={duration}
        lyrics={lyrics}
        onClose={() => setLyricsOpen(false)}
        onSaveLyrics={handleSaveLyrics}
        onSeekAndPlay={(sec) => {
          handleSeek(sec);
          if (!isPlaying) handleTogglePlay();
        }}
      />
    </div>
  );
}
