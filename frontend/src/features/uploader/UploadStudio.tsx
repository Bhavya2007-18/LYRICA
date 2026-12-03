"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileAudio,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type { TrackItem } from "@/types/contracts";
import {
  LocalAudioValidationError,
  SUPPORTED_EXTENSIONS,
  validateAndProbeAudioFile,
} from "@/audio/decoder/validateAudio";
import { BotanicalSleeve } from "@/components/BotanicalSleeve";
import { hashString } from "@/engine/core/math";
import { formatTime } from "@/lyrics/synchronization/lyricUtils";

interface UploadStudioProps {
  activeTrack: TrackItem | null;
  uploadProgress: number | null;
  onImportAudio: (file: File, meta: {
    title: string;
    artist: string;
    duration: number;
    mimeType: string;
    fileSize: number;
    seed: number;
  }) => Promise<void>;
  onRequestTranscribe: (track: TrackItem) => void;
  onPlayTrack: (track: TrackItem) => void;
  onRemoveTrack: (track: TrackItem) => void;
}

export function UploadStudio({
  activeTrack,
  uploadProgress,
  onImportAudio,
  onRequestTranscribe,
  onPlayTrack,
  onRemoveTrack,
}: UploadStudioProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setError(null);
    setValidating(true);

    try {
      const validated = await validateAndProbeAudioFile(file);
      await onImportAudio(validated.file, {
        title: validated.title,
        artist: validated.artist,
        duration: validated.duration,
        mimeType: validated.mimeType,
        fileSize: validated.fileSize,
        seed: hashString(`${file.name}:${file.size}:${validated.duration}`),
      });
    } catch (err) {
      if (err instanceof LocalAudioValidationError) {
        setError(err.message);
      } else {
        setError("Could not import audio file. Please verify the file is valid audio.");
      }
    } finally {
      setValidating(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <section aria-labelledby="upload-studio-heading" className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <span className="text-[11px] uppercase tracking-[0.26em] text-[#dc1e35]">
            Studio Import &mdash; Bring Your Own Music
          </span>
          <h1
            id="upload-studio-heading"
            className="font-editorial mt-2 text-4xl font-light text-[#f4efe6] sm:text-5xl"
          >
            Import Local Audio
          </h1>
        </div>
        <p className="text-xs text-[#9e988f]">
          Supported formats:{" "}
          <span className="font-mono uppercase text-[#f4efe6]">
            {SUPPORTED_EXTENSIONS.map((e) => e.slice(1)).join(" · ")}
          </span>
        </p>
      </div>

      {/* Editorial Drag-and-Drop Surface */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        aria-label="Drop an audio file here or click to select from device"
        className={`group relative cursor-pointer border px-8 py-14 text-center transition-colors ${
          isDragging
            ? "border-[#dc1e35] bg-[#160a0d]"
            : "border-[rgba(244,239,230,0.16)] bg-[#090a0d] hover:border-[rgba(244,239,230,0.34)]"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".mp3,.wav,.flac,.m4a,audio/mpeg,audio/wav,audio/flac,audio/mp4,audio/x-m4a"
          className="sr-only"
          onChange={(e) => void handleFiles(e.target.files)}
        />

        {/* Subtle corner hairlines */}
        <span className="pointer-events-none absolute top-3 left-3 h-4 w-4 border-t border-l border-[#dc1e35]/60" />
        <span className="pointer-events-none absolute top-3 right-3 h-4 w-4 border-t border-r border-[#1d63ff]/60" />
        <span className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 border-b border-l border-[#1d63ff]/60" />
        <span className="pointer-events-none absolute bottom-3 right-3 h-4 w-4 border-b border-r border-[#dc1e35]/60" />

        <div className="mx-auto flex max-w-md flex-col items-center">
          {validating ? (
            <Loader2 className="h-7 w-7 animate-spin text-[#dc1e35]" />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center border border-[rgba(244,239,230,0.18)] bg-[#050506] text-[#f4efe6] transition-colors group-hover:border-[#dc1e35] group-hover:text-[#ff475d]">
              <Upload className="h-5 w-5" />
            </div>
          )}

          <p className="font-editorial mt-5 text-2xl font-light text-[#f4efe6]">
            {validating
              ? "Inspecting audio stream & metadata..."
              : "Drop a song here, or choose from your device"}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-[#9e988f]">
            Audio stays local in your browser for playback and Web Audio
            analysis. Backend upload happens only if you trigger automatic
            transcription.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 border border-[#dc1e35]/50 bg-[#18090c] px-5 py-4 text-sm text-[#ffb8c1]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff475d]" />
          <div>
            <div className="font-medium text-[#f4efe6]">Import Error</div>
            <p className="mt-0.5 text-xs">{error}</p>
          </div>
        </div>
      )}

      {/* Selected / Most Recently Imported Track Card */}
      {activeTrack && (
        <div className="grid gap-6 border border-[rgba(244,239,230,0.14)] bg-[#0b0c0f] p-6 sm:grid-cols-[128px_1fr] sm:items-center">
          <BotanicalSleeve
            seed={activeTrack.seed}
            title={activeTrack.title}
            className="h-32 w-32 shrink-0"
          />

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-[#1d63ff]">
                <FileAudio className="h-3 w-3" />
                Active Import
              </span>
              <span className="font-mono text-[11px] text-[#9e988f]">
                {formatTime(activeTrack.duration)} &middot;{" "}
                {(activeTrack.fileSize / (1024 * 1024)).toFixed(1)} MB
              </span>
              {activeTrack.lyrics && activeTrack.lyrics.lines.length > 0 && (
                <span className="inline-flex items-center gap-1 border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {activeTrack.lyrics.lines.length} lyric lines
                </span>
              )}
            </div>

            <h2 className="font-editorial mt-2 truncate text-3xl font-light text-[#f4efe6]">
              {activeTrack.title}
            </h2>
            <p className="truncate text-xs text-[#9e988f]">
              {activeTrack.artist} &mdash;{" "}
              <span className="text-[#66615a]">{activeTrack.fileName}</span>
            </p>

            {/* Upload / Backend Processing Progress */}
            {(uploadProgress !== null ||
              activeTrack.processingStatus === "queued" ||
              activeTrack.processingStatus === "processing") && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.18em] text-[#9e988f]">
                  <span>
                    {uploadProgress !== null && uploadProgress < 1
                      ? "Uploading audio..."
                      : `Pipeline stage: ${activeTrack.processingStage || "queued"}`}
                  </span>
                  <span className="font-mono text-[#f4efe6]">
                    {Math.round(
                      (uploadProgress !== null && uploadProgress < 1
                        ? uploadProgress
                        : activeTrack.processingProgress ?? 0.1) * 100,
                    )}
                    %
                  </span>
                </div>
                <div className="h-1 w-full bg-[rgba(244,239,230,0.12)]">
                  <div
                    className="h-full bg-[#1d63ff] transition-all duration-300"
                    style={{
                      width: `${Math.max(
                        6,
                        Math.round(
                          (uploadProgress !== null && uploadProgress < 1
                            ? uploadProgress
                            : activeTrack.processingProgress ?? 0.1) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {activeTrack.processingStatus === "failed" &&
              activeTrack.processingError && (
                <p className="mt-3 border border-[#dc1e35]/40 bg-[#dc1e35]/10 px-3 py-2 text-xs text-[#ffb4be]">
                  {activeTrack.processingError}
                </p>
              )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onPlayTrack(activeTrack)}
                className="inline-flex items-center gap-2 bg-[#dc1e35] px-5 py-2.5 text-[11px] uppercase tracking-[0.2em] text-[#f4efe6] transition-colors hover:bg-[#ff2e47]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Open in Visualizer
              </button>

              <button
                type="button"
                disabled={
                  activeTrack.processingStatus === "queued" ||
                  activeTrack.processingStatus === "processing"
                }
                onClick={() => onRequestTranscribe(activeTrack)}
                className="inline-flex items-center gap-2 border border-[#1d63ff]/60 px-4 py-2.5 text-[11px] uppercase tracking-[0.2em] text-[#b4ceff] transition-colors hover:border-[#1d63ff] hover:text-white disabled:opacity-45"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {activeTrack.lyrics ? "Re-Transcribe Lyrics" : "Transcribe Lyrics"}
              </button>

              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 border border-[rgba(244,239,230,0.16)] px-3.5 py-2.5 text-[11px] uppercase tracking-[0.18em] text-[#9e988f] transition-colors hover:border-[#f4efe6] hover:text-[#f4efe6]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Replace
              </button>

              <button
                type="button"
                onClick={() => onRemoveTrack(activeTrack)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-[11px] uppercase tracking-[0.18em] text-[#9e988f] transition-colors hover:text-[#ff475d]"
                aria-label={`Remove ${activeTrack.title}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
