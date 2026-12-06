"use client";

import { Download, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import type {
  PaletteId,
  TypographyFontFamily,
  TypographyReveal,
  VisualizerPresetId,
  VisualizerSettings,
} from "@/types/contracts";
import {
  applyPresetDefaults,
  DEFAULT_VISUALIZER_SETTINGS,
  PALETTES,
  PRESET_LIST,
} from "@/engine/scenes/presets";

interface CustomizationDrawerProps {
  open: boolean;
  settings: VisualizerSettings;
  onChange: (next: VisualizerSettings) => void;
  onClose: () => void;
  onExportPoster?: (format: "png" | "svg") => void;
}

export function CustomizationDrawer({
  open,
  settings,
  onChange,
  onClose,
  onExportPoster,
}: CustomizationDrawerProps) {
  if (!open) return null;

  const update = <K extends keyof VisualizerSettings>(
    key: K,
    value: VisualizerSettings[K],
  ) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <aside
      aria-label="Visualization settings and presets"
      className="fixed top-0 right-0 bottom-0 z-50 flex w-full max-w-md flex-col border-l border-[rgba(244,239,230,0.16)] bg-[#090a0d]/96 text-[#f4efe6] backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-[rgba(244,239,230,0.12)] px-6 py-5">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal className="h-4 w-4 text-[#dc1e35]" />
          <h2 className="font-editorial text-2xl font-light">
            Art Direction
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_VISUALIZER_SETTINGS })}
            title="Reset to Botanical Noir defaults"
            className="p-2 text-[#8b857c] transition-colors hover:text-[#f4efe6]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customization drawer"
            className="p-2 text-[#8b857c] transition-colors hover:text-[#f4efe6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-7 overflow-y-auto px-6 py-6">
        {/* 1. Five Distinct Visual Presets */}
        <div>
          <label className="text-[10px] uppercase tracking-[0.24em] text-[#9e988f]">
            Visualizer Preset
          </label>
          <div className="mt-3 space-y-2">
            {PRESET_LIST.map((preset) => {
              const active = settings.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onChange(
                      applyPresetDefaults(
                        settings,
                        preset.id as VisualizerPresetId,
                      ),
                    )
                  }
                  className={`flex w-full flex-col border px-4 py-3 text-left transition-colors ${
                    active
                      ? "border-[#dc1e35] bg-[#160a0d]"
                      : "border-[rgba(244,239,230,0.1)] bg-[#050506] hover:border-[rgba(244,239,230,0.26)]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-editorial text-lg text-[#f4efe6]">
                      {preset.name}
                    </span>
                    {active && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#dc1e35]" />
                    )}
                  </div>
                  <span className="mt-0.5 text-[11px] text-[#8b857c]">
                    {preset.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Color Palette */}
        <div>
          <label className="text-[10px] uppercase tracking-[0.24em] text-[#9e988f]">
            Color Palette
          </label>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {Object.values(PALETTES).map((pal) => {
              const active = settings.palette === pal.id;
              return (
                <button
                  key={pal.id}
                  type="button"
                  onClick={() => update("palette", pal.id as PaletteId)}
                  className={`flex items-center justify-between border px-3 py-2.5 text-left text-xs transition-colors ${
                    active
                      ? "border-[#f4efe6] bg-[#14151a] text-[#f4efe6]"
                      : "border-[rgba(244,239,230,0.12)] bg-[#050506] text-[#9e988f] hover:border-[rgba(244,239,230,0.28)]"
                  }`}
                >
                  <span>{pal.name}</span>
                  <span className="flex items-center gap-1">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: pal.flowerPrimary }}
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: pal.stemPrimary }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Typography & Reveal */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-[10px] uppercase tracking-[0.22em] text-[#9e988f]">
              Typography
            </label>
            <select
              value={settings.typographyStyle}
              onChange={(e) =>
                update("typographyStyle", e.target.value as TypographyFontFamily)
              }
              className="mt-2 w-full border border-[rgba(244,239,230,0.16)] bg-[#050506] px-3 py-2 text-xs text-[#f4efe6] focus:border-[#f4efe6] focus:outline-none"
            >
              <option value="serif-display">Cormorant Display</option>
              <option value="serif-editorial">Playfair Editorial</option>
              <option value="serif-italic">Cormorant Italic</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase tracking-[0.22em] text-[#9e988f]">
              Reveal Cadence
            </label>
            <select
              value={settings.revealMode}
              onChange={(e) =>
                update("revealMode", e.target.value as TypographyReveal)
              }
              className="mt-2 w-full border border-[rgba(244,239,230,0.16)] bg-[#050506] px-3 py-2 text-xs text-[#f4efe6] focus:border-[#f4efe6] focus:outline-none"
            >
              <option value="word-by-word">Word by Word</option>
              <option value="character-by-character">Character Reveal</option>
              <option value="line-fade">Cinematic Line Fade</option>
              <option value="line-slide">Editorial Line Slide</option>
            </select>
          </div>
        </div>

        {/* 4. Fine Sliders */}
        <div className="space-y-4 border-t border-[rgba(244,239,230,0.1)] pt-5">
          {(
            [
              ["animationIntensity", "Motion Intensity", 0.2, 1.8, 0.05],
              ["visualDensity", "Petal & Particle Density", 0.2, 1.8, 0.05],
              ["floralScale", "Botanical Scale", 0.5, 1.5, 0.05],
              ["atmosphere", "Background Atmosphere", 0, 1.0, 0.05],
              ["audioReactivity", "Audio Reactivity", 0, 1.5, 0.05],
            ] as const
          ).map(([key, label, min, max, step]) => (
            <div key={key}>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#b9b2a8]">{label}</span>
                <span className="font-mono text-[11px] text-[#9e988f]">
                  {Math.round((settings[key] as number) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={settings[key] as number}
                onChange={(e) => update(key, Number(e.target.value))}
                className="studio-slider mt-2 w-full"
              />
            </div>
          ))}
        </div>

        {/* 5. Audio Sync Calibration & Poster Export */}
        <div className="space-y-4 border-t border-[rgba(244,239,230,0.1)] pt-5">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#b9b2a8]">Audio Sync Calibration</span>
              <span className="font-mono text-[11px] text-[#9e988f]">
                {(settings.audioLatencyOffsetMs ?? 0) >= 0 ? "+" : ""}
                {settings.audioLatencyOffsetMs ?? 0} ms
              </span>
            </div>
            <input
              type="range"
              min={-150}
              max={150}
              step={5}
              value={settings.audioLatencyOffsetMs ?? 0}
              onChange={(e) =>
                update("audioLatencyOffsetMs", Number(e.target.value))
              }
              className="studio-slider mt-2 w-full"
            />
          </div>

          {onExportPoster && settings.preset === "type-garden" && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onExportPoster("png")}
                className="inline-flex items-center justify-center gap-1.5 border border-[rgba(244,239,230,0.2)] py-2 text-[10px] uppercase tracking-[0.18em] text-[#f4efe6] hover:border-[#dc1e35]"
              >
                <Download className="h-3 w-3" />
                Export PNG
              </button>
              <button
                type="button"
                onClick={() => onExportPoster("svg")}
                className="inline-flex items-center justify-center gap-1.5 border border-[rgba(244,239,230,0.2)] py-2 text-[10px] uppercase tracking-[0.18em] text-[#f4efe6] hover:border-[#1d63ff]"
              >
                <Download className="h-3 w-3" />
                Export SVG
              </button>
            </div>
          )}
        </div>

        {/* 6. Accessibility & Diagnostics */}
        <div className="space-y-3 border-t border-[rgba(244,239,230,0.1)] pt-5">
          <label className="flex cursor-pointer items-center justify-between text-xs">
            <span className="text-[#b9b2a8]">Reduced Motion</span>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => update("reducedMotion", e.target.checked)}
              className="h-4 w-4 accent-[#dc1e35]"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between text-xs">
            <span className="text-[#b9b2a8]">FPS &amp; Frame-Time Diagnostics</span>
            <input
              type="checkbox"
              checked={settings.showDiagnostics}
              onChange={(e) => update("showDiagnostics", e.target.checked)}
              className="h-4 w-4 accent-[#1d63ff]"
            />
          </label>
        </div>
      </div>
    </aside>
  );
}
