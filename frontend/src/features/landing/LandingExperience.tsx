"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Play, Sparkles, Upload } from "lucide-react";
import type { VisualizerPresetId, VisualizerSettings } from "@/types/contracts";
import { TopNav } from "@/components/TopNav";
import { VisualizerStage } from "@/components/VisualizerStage";
import { VirtualClock } from "@/engine/core/clock";
import {
  applyPresetDefaults,
  DEFAULT_VISUALIZER_SETTINGS,
  PRESET_LIST,
} from "@/engine/scenes/presets";
import { SIGNATURE_DEMO_LYRICS } from "@/lyrics/models/sampleLyrics";

export function LandingExperience() {
  const heroClock = useMemo(
    () =>
      new VirtualClock(SIGNATURE_DEMO_LYRICS.duration ?? 28, {
        loop: true,
        autoPlay: true,
      }),
    [],
  );

  const previewClock = useMemo(
    () =>
      new VirtualClock(SIGNATURE_DEMO_LYRICS.duration ?? 28, {
        loop: true,
        autoPlay: true,
      }),
    [],
  );

  const [heroSettings, setHeroSettings] = useState<VisualizerSettings>(() => ({
    ...DEFAULT_VISUALIZER_SETTINGS,
    preset: "botanical-noir",
    palette: "noir-crimson",
    animationIntensity: 0.9,
    visualDensity: 0.9,
  }));

  const [previewPreset, setPreviewPreset] =
    useState<VisualizerPresetId>("botanical-noir");
  const [previewSettings, setPreviewSettings] = useState<VisualizerSettings>(
    () => ({
      ...DEFAULT_VISUALIZER_SETTINGS,
      preset: "botanical-noir",
    }),
  );

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setHeroSettings((s) => ({ ...s, reducedMotion: true }));
      setPreviewSettings((s) => ({ ...s, reducedMotion: true }));
    }
  }, []);

  const handlePresetSwitch = (presetId: VisualizerPresetId) => {
    setPreviewPreset(presetId);
    setPreviewSettings((prev) => applyPresetDefaults(prev, presetId));
    previewClock.seek(2.2);
  };

  return (
    <div className="min-h-screen bg-[#050506] text-[#f4efe6]">
      <TopNav transparent />

      {/* Fullscreen Live Botanical Hero */}
      <section className="relative flex min-h-screen flex-col justify-between overflow-hidden">
        <div className="absolute inset-0 z-0 opacity-95">
          <VisualizerStage
            clock={heroClock}
            lyrics={SIGNATURE_DEMO_LYRICS}
            settings={heroSettings}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050506] via-transparent to-[#050506]/65" />
        </div>

        {/* Top spacer for fixed nav */}
        <div className="h-24" />

        {/* Editorial Hero Overlay */}
        <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col items-start justify-end px-6 pb-16 pt-48 sm:px-10 sm:pb-24">
          <div className="mb-5 flex items-center gap-3">
            <span className="h-px w-8 bg-[#dc1e35]" />
            <span className="text-[11px] uppercase tracking-[0.28em] text-[#9e988f]">
              Kinetic Botanical Typography &mdash; BYOM
            </span>
          </div>

          <h1 className="font-editorial max-w-4xl text-5xl font-light leading-[0.98] tracking-tight text-[#f4efe6] sm:text-7xl lg:text-[5.5rem]">
            Bring your lyrics <span className="italic text-[#ff475d]">to life</span>,
            not merely to screen.
          </h1>

          <p className="mt-6 max-w-xl text-sm leading-relaxed text-[#b9b2a8] sm:text-base">
            Upload your own audio files. Synchronize word-level lyrics with
            living crimson roses, electric cobalt vines, and audio-reactive
            editorial typography rendered deterministically at 60 FPS.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Link
              href="/studio"
              className="group inline-flex items-center gap-3 bg-[#dc1e35] px-7 py-3.5 text-xs uppercase tracking-[0.22em] text-[#f4efe6] transition-colors hover:bg-[#ff2e47]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Your Music</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
            </Link>

            <Link
              href="/visualizer"
              className="inline-flex items-center gap-3 border border-[rgba(244,239,230,0.22)] bg-[#050506]/70 px-7 py-3.5 text-xs uppercase tracking-[0.22em] text-[#f4efe6] transition-colors hover:border-[#f4efe6]"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Explore Visualizer Playground</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Editorial Product Philosophy */}
      <section className="mx-auto max-w-7xl border-t border-[rgba(244,239,230,0.1)] px-6 py-24 sm:px-10 sm:py-32">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <span className="text-[11px] uppercase tracking-[0.26em] text-[#1d63ff]">
              The Instrument
            </span>
            <h2 className="font-editorial mt-4 text-4xl font-light leading-tight text-[#f4efe6] sm:text-5xl">
              An art-directed stage for every song you own.
            </h2>
          </div>

          <div className="grid gap-10 sm:grid-cols-3 lg:col-span-8">
            <article className="border-t border-[rgba(244,239,230,0.14)] pt-6">
              <span className="font-mono text-[11px] text-[#dc1e35]">01</span>
              <h3 className="font-editorial mt-3 text-2xl font-normal text-[#f4efe6]">
                Bring Your Own Music
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#9e988f]">
                MP3, WAV, FLAC, and M4A tracks stay playable locally in your
                browser. Optional backend transcription is explicit, disclosed,
                and auto-deleted after processing.
              </p>
            </article>

            <article className="border-t border-[rgba(244,239,230,0.14)] pt-6">
              <span className="font-mono text-[11px] text-[#1d63ff]">02</span>
              <h3 className="font-editorial mt-3 text-2xl font-normal text-[#f4efe6]">
                Deterministic Engine
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#9e988f]">
                Every bloom, vine stroke, drifting petal, and word reveal is
                evaluated directly from your audio clock. Scrub backward or
                forward to reconstruct any moment accurately.
              </p>
            </article>

            <article className="border-t border-[rgba(244,239,230,0.14)] pt-6">
              <span className="font-mono text-[11px] text-[#f4efe6]">03</span>
              <h3 className="font-editorial mt-3 text-2xl font-normal text-[#f4efe6]">
                Audio-Reactive Flora
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#9e988f]">
                Smoothed Web Audio frequency analysis lets bass sway cobalt
                stems, vocal mid-energy highlight syllables, and musical peaks
                disperse crimson petals organically.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* Interactive Live Preset Showcase */}
      <section className="mx-auto max-w-7xl border-t border-[rgba(244,239,230,0.1)] px-6 py-24 sm:px-10 sm:py-32">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <span className="text-[11px] uppercase tracking-[0.26em] text-[#dc1e35]">
              Five Distinct Visual Treatments
            </span>
            <h2 className="font-editorial mt-3 text-4xl font-light text-[#f4efe6] sm:text-5xl">
              Curated Presets, Live in Motion
            </h2>
          </div>
          <Link
            href="/visualizer"
            className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.22em] text-[#9e988f] transition-colors hover:text-[#f4efe6]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#dc1e35]" />
            <span>Open Fullscreen Studio</span>
          </Link>
        </div>

        {/* Preset Selector Strip */}
        <div
          className="mt-10 grid gap-2 sm:grid-cols-5"
          role="tablist"
          aria-label="Visualizer presets"
        >
          {PRESET_LIST.map((preset) => {
            const active = preset.id === previewPreset;
            return (
              <button
                key={preset.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handlePresetSwitch(preset.id)}
                className={`border px-4 py-4 text-left transition-colors ${
                  active
                    ? "border-[#dc1e35] bg-[#120a0c] text-[#f4efe6]"
                    : "border-[rgba(244,239,230,0.1)] bg-[#090a0c] text-[#9e988f] hover:border-[rgba(244,239,230,0.28)] hover:text-[#f4efe6]"
                }`}
              >
                <div className="font-editorial text-lg tracking-wide">
                  {preset.name}
                </div>
                <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#8b857c]">
                  {preset.subtitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* Embedded Widescreen Live Visualizer Frame */}
        <div className="mt-6 aspect-[16/9] w-full overflow-hidden border border-[rgba(244,239,230,0.14)] bg-[#050506]">
          <VisualizerStage
            clock={previewClock}
            lyrics={SIGNATURE_DEMO_LYRICS}
            settings={previewSettings}
          />
        </div>
      </section>

      {/* Restrained Editorial Footer */}
      <footer className="border-t border-[rgba(244,239,230,0.1)] px-6 py-12 sm:px-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="font-editorial text-xl tracking-[0.18em] text-[#f4efe6]">
              LYRICA
            </span>
            <p className="mt-1 text-xs text-[#66615a]">
              Local-first BYOM visualizer. Uploaded audio is never redistributed
              or stored permanently.
            </p>
          </div>
          <div className="flex items-center gap-6 text-[11px] uppercase tracking-[0.2em] text-[#9e988f]">
            <Link href="/studio" className="hover:text-[#f4efe6]">
              Studio &amp; Library
            </Link>
            <Link href="/visualizer" className="hover:text-[#f4efe6]">
              Playground
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
