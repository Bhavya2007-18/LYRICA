"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileText,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { LyricLine, LyricsDocument } from "@/types/contracts";
import { getSongExportUrl } from "@/services/songsApi";
import {
  BILINGUAL_DEMO_LYRICS,
  buildPlaygroundLyricsFromText,
  SIGNATURE_DEMO_LYRICS,
} from "@/lyrics/models/sampleLyrics";
import {
  importPlainLyrics,
  parseLrcLyrics,
  validateLyricsDocumentClient,
} from "@/lyrics/synchronization/lyricUtils";

interface LyricsEditorDrawerProps {
  open: boolean;
  isPlaygroundMode: boolean;
  trackDuration: number;
  backendSongId?: string | null;
  lyrics: LyricsDocument | null;
  onClose: () => void;
  onSaveLyrics: (doc: LyricsDocument) => void;
  onSeekAndPlay: (seconds: number) => void;
  onRealignLine?: (lineId: string, updatedDoc: LyricsDocument) => void;
  onAlignOfficialLyrics?: (rawText: string) => void;
  onRequestBackendTranscribe?: () => void;
}

export function LyricsEditorDrawer({
  open,
  isPlaygroundMode,
  trackDuration,
  backendSongId = null,
  lyrics,
  onClose,
  onSaveLyrics,
  onSeekAndPlay,
  onRealignLine,
  onAlignOfficialLyrics,
  onRequestBackendTranscribe,
}: LyricsEditorDrawerProps) {
  const [tab, setTab] = useState<"lines" | "import" | "playground">(
    isPlaygroundMode ? "playground" : "lines",
  );
  const [draftLines, setDraftLines] = useState<LyricLine[]>([]);
  const [importText, setImportText] = useState("");
  const [playgroundText, setPlaygroundText] = useState("");
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setDraftLines(lyrics?.lines ? lyrics.lines.map((l) => ({ ...l })) : []);
    setPlaygroundText(
      lyrics?.lines?.map((l) => l.text).join("\n") ||
        SIGNATURE_DEMO_LYRICS.lines.map((l) => l.text).join("\n"),
    );
    setTab(isPlaygroundMode ? "playground" : "lines");
    setValidationErrors([]);
  }, [open, lyrics, isPlaygroundMode]);

  if (!open) return null;

  const updateLine = (idx: number, patch: Partial<LyricLine>) => {
    setDraftLines((prev) =>
      prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)),
    );
  };

  const addLine = () => {
    const last = draftLines[draftLines.length - 1];
    const start = last ? Number((last.end + 0.5).toFixed(2)) : 0.5;
    const end = Number((start + 3.5).toFixed(2));
    setDraftLines((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}-${prev.length}`,
        start,
        end,
        text: "New lyric line",
        words: [],
      },
    ]);
  };

  const removeLine = (idx: number) => {
    setDraftLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveTimeline = () => {
    const sorted = [...draftLines].sort((a, b) => a.start - b.start);
    const nextDoc: LyricsDocument = {
      id: lyrics?.id || `lyrics-${Date.now()}`,
      language: lyrics?.language ?? "en",
      source: lyrics?.source === "generated" ? "generated" : "manual",
      version: (lyrics?.version ?? 0) + 1,
      duration: trackDuration || lyrics?.duration || undefined,
      lines: sorted,
    };
    const errors = validateLyricsDocumentClient(nextDoc);
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }
    setValidationErrors([]);
    onSaveLyrics(nextDoc);
    onClose();
  };

  const handleApplyImport = (mode: "lrc" | "plain") => {
    const doc =
      mode === "lrc"
        ? parseLrcLyrics(importText, trackDuration)
        : importPlainLyrics(importText, trackDuration);
    if (doc.lines.length === 0) {
      setValidationErrors([
        mode === "lrc"
          ? "No valid [mm:ss.xx] LRC lines found."
          : "Enter at least one non-empty line.",
      ]);
      return;
    }
    setValidationErrors([]);
    onSaveLyrics(doc);
    setDraftLines(doc.lines);
    setTab("lines");
  };

  const handleApplyPlaygroundText = () => {
    const doc = buildPlaygroundLyricsFromText(playgroundText);
    onSaveLyrics(doc);
  };

  return (
    <aside
      aria-label="Lyrics editor and synchronization"
      className="fixed top-0 right-0 bottom-0 z-50 flex w-full max-w-xl flex-col border-l border-[rgba(244,239,230,0.16)] bg-[#090a0d]/97 text-[#f4efe6] backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[rgba(244,239,230,0.12)] px-6 py-5">
        <div>
          <span className="text-[10px] uppercase tracking-[0.24em] text-[#dc1e35]">
            Synchronized Poetry
          </span>
          <h2 className="font-editorial mt-1 text-2xl font-light">
            {isPlaygroundMode ? "Playground Lyrics" : "Lyrics & Timing Editor"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close lyrics editor"
          className="p-2 text-[#9e988f] transition-colors hover:text-[#f4efe6]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-[rgba(244,239,230,0.1)] px-6">
        {isPlaygroundMode && (
          <button
            type="button"
            onClick={() => setTab("playground")}
            className={`border-b-2 px-4 py-3 text-[11px] uppercase tracking-[0.18em] transition-colors ${
              tab === "playground"
                ? "border-[#dc1e35] text-[#f4efe6]"
                : "border-transparent text-[#8b857c] hover:text-[#f4efe6]"
            }`}
          >
            Arbitrary Text
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab("lines")}
          className={`border-b-2 px-4 py-3 text-[11px] uppercase tracking-[0.18em] transition-colors ${
            tab === "lines"
              ? "border-[#dc1e35] text-[#f4efe6]"
              : "border-transparent text-[#8b857c] hover:text-[#f4efe6]"
          }`}
        >
          Timeline ({draftLines.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("import")}
          className={`border-b-2 px-4 py-3 text-[11px] uppercase tracking-[0.18em] transition-colors ${
            tab === "import"
              ? "border-[#dc1e35] text-[#f4efe6]"
              : "border-transparent text-[#8b857c] hover:text-[#f4efe6]"
          }`}
        >
          Import LRC / Text
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {validationErrors.length > 0 && (
          <div className="mb-4 border border-[#dc1e35]/50 bg-[#1a090d] p-3 text-xs text-[#ffb4be]">
            {validationErrors.map((err, i) => (
              <div key={i}>{err}</div>
            ))}
          </div>
        )}

        {tab === "playground" && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[#9e988f]">
              Type or paste any lines below to test progressive typography,
              automatic wrapping, botanical composition, and deterministic
              timeline scrubbing without uploading an audio file.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const txt = SIGNATURE_DEMO_LYRICS.lines
                    .map((l) => l.text)
                    .join("\n");
                  setPlaygroundText(txt);
                  onSaveLyrics(SIGNATURE_DEMO_LYRICS);
                }}
                className="border border-[rgba(244,239,230,0.18)] px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] text-[#f4efe6] hover:border-[#dc1e35]"
              >
                Sample: Botanical Noir (EN)
              </button>
              <button
                type="button"
                onClick={() => {
                  const txt = BILINGUAL_DEMO_LYRICS.lines
                    .map((l) => l.text)
                    .join("\n");
                  setPlaygroundText(txt);
                  onSaveLyrics(BILINGUAL_DEMO_LYRICS);
                }}
                className="border border-[rgba(244,239,230,0.18)] px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] text-[#f4efe6] hover:border-[#1d63ff]"
              >
                Sample: Hinglish Nocturne
              </button>
            </div>
            <textarea
              value={playgroundText}
              onChange={(e) => setPlaygroundText(e.target.value)}
              rows={9}
              className="w-full border border-[rgba(244,239,230,0.16)] bg-[#050506] p-4 font-editorial text-lg leading-relaxed text-[#f4efe6] focus:border-[#dc1e35] focus:outline-none"
              placeholder="Enter one lyric line per row..."
            />
            <button
              type="button"
              onClick={handleApplyPlaygroundText}
              className="w-full bg-[#dc1e35] py-3 text-xs uppercase tracking-[0.22em] text-[#f4efe6] hover:bg-[#ff2e47]"
            >
              Render on Stage
            </button>
          </div>
        )}

        {tab === "lines" && (
          <div className="space-y-3">
            {!isPlaygroundMode && onRequestBackendTranscribe && (
              <div className="flex items-center justify-between border border-[rgba(29,99,255,0.3)] bg-[#090f1d] px-4 py-3">
                <span className="text-xs text-[#b4ceff]">
                  Generate word timestamps via FastAPI backend
                </span>
                <button
                  type="button"
                  onClick={onRequestBackendTranscribe}
                  className="inline-flex items-center gap-1.5 bg-[#1d63ff] px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] text-white hover:bg-[#3b82ff]"
                >
                  <Sparkles className="h-3 w-3" />
                  Transcribe
                </button>
              </div>
            )}

            {draftLines.length === 0 ? (
              <div className="border border-dashed border-[rgba(244,239,230,0.14)] p-8 text-center text-xs text-[#8b857c]">
                No lyric lines yet. Add lines below, paste an LRC file, or run
                backend transcription.
              </div>
            ) : (
              draftLines.map((line, idx) => (
                <div
                  key={line.id}
                  className="space-y-2 border border-[rgba(244,239,230,0.12)] bg-[#050506] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSeekAndPlay(line.start)}
                        aria-label={`Replay line ${idx + 1}`}
                        className="flex h-6 w-6 items-center justify-center border border-[rgba(244,239,230,0.18)] text-[#f4efe6] hover:border-[#dc1e35] hover:text-[#ff475d]"
                      >
                        <Play className="h-3 w-3 fill-current" />
                      </button>
                      <span className="font-mono text-[10px] text-[#66615a]">
                        #{idx + 1}
                      </span>
                      {line.uncertain && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-amber-400">
                          <AlertTriangle className="h-3 w-3" />
                          Review
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 text-[10px] text-[#8b857c]">
                        In
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={line.start}
                          onChange={(e) =>
                            updateLine(idx, { start: Number(e.target.value) })
                          }
                          className="w-16 border border-[rgba(244,239,230,0.14)] bg-[#0c0d10] px-1.5 py-0.5 font-mono text-[11px] text-[#f4efe6]"
                        />
                      </label>
                      <label className="flex items-center gap-1 text-[10px] text-[#8b857c]">
                        Out
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={line.end}
                          onChange={(e) =>
                            updateLine(idx, { end: Number(e.target.value) })
                          }
                          className="w-16 border border-[rgba(244,239,230,0.14)] bg-[#0c0d10] px-1.5 py-0.5 font-mono text-[11px] text-[#f4efe6]"
                        />
                      </label>
                      {backendSongId && onRealignLine && (
                        <button
                          type="button"
                          onClick={() => {
                            const sorted = [...draftLines].sort(
                              (a, b) => a.start - b.start,
                            );
                            onRealignLine(line.id, {
                              id: lyrics?.id || `lyrics-${Date.now()}`,
                              language: lyrics?.language ?? "en",
                              source: "edited",
                              version: (lyrics?.version ?? 0) + 1,
                              duration: trackDuration || lyrics?.duration || undefined,
                              lines: sorted,
                            });
                          }}
                          title="Re-align this line against stored vocals"
                          className="inline-flex items-center gap-1 border border-[rgba(29,99,255,0.4)] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[#8ab4ff] hover:border-[#3b82ff] hover:text-white"
                        >
                          <RefreshCw className="h-2.5 w-2.5" />
                          Re-align
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeLine(idx)}
                        aria-label={`Remove line ${idx + 1}`}
                        className="p-1 text-[#66615a] hover:text-[#ff475d]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={line.text}
                    onChange={(e) =>
                      updateLine(idx, {
                        text: e.target.value,
                        words: [], // Editing line invalidates old word-level spans cleanly
                        uncertain: false,
                      })
                    }
                    className="w-full border border-[rgba(244,239,230,0.1)] bg-[#0b0c0f] px-3 py-2 text-sm text-[#f4efe6] focus:border-[#f4efe6] focus:outline-none"
                  />
                </div>
              ))
            )}

            <button
              type="button"
              onClick={addLine}
              className="flex w-full items-center justify-center gap-2 border border-dashed border-[rgba(244,239,230,0.2)] py-2.5 text-[11px] uppercase tracking-[0.2em] text-[#9e988f] hover:border-[#f4efe6] hover:text-[#f4efe6]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Lyric Line
            </button>
          </div>
        )}

        {tab === "import" && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[#9e988f]">
              Paste timestamped <code className="text-[#f4efe6]">.lrc</code>{" "}
              lyrics (e.g.{" "}
              <code className="text-[#f4efe6]">[00:12.40] Roses bloom...</code>)
              or plain unsynchronized text. Word-level timing is never
              fabricated when only line-level or plain text is provided.
            </p>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              rows={10}
              className="w-full border border-[rgba(244,239,230,0.16)] bg-[#050506] p-4 font-mono text-xs leading-relaxed text-[#f4efe6] focus:border-[#1d63ff] focus:outline-none"
              placeholder="[00:04.20] Where crimson roses wake in obsidian light&#10;[00:09.10] Cobalt vines trace every quiet breath"
            />
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleApplyImport("lrc")}
                className="inline-flex items-center justify-center gap-2 bg-[#1d63ff] py-2.5 text-[11px] uppercase tracking-[0.18em] text-white hover:bg-[#3b82ff]"
              >
                <FileText className="h-3.5 w-3.5" />
                Parse LRC Timestamps
              </button>
              <button
                type="button"
                onClick={() => handleApplyImport("plain")}
                className="border border-[rgba(244,239,230,0.2)] py-2.5 text-[11px] uppercase tracking-[0.18em] text-[#f4efe6] hover:border-[#f4efe6]"
              >
                Import Plain Lines
              </button>
            </div>
            {backendSongId && onAlignOfficialLyrics && (
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={() => onAlignOfficialLyrics(importText)}
                className="flex w-full items-center justify-center gap-2 bg-[#dc1e35] py-2.5 text-[11px] uppercase tracking-[0.18em] text-[#f4efe6] hover:bg-[#ff2e47] disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Force-Align Official Lyrics to Audio
              </button>
            )}
            {backendSongId && (
              <div className="border-t border-[rgba(244,239,230,0.1)] pt-4">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-[#9e988f]">
                  <Download className="h-3 w-3" />
                  Export Aligned Timeline
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(["lrc", "elrc", "ass", "srt", "vtt", "json"] as const).map(
                    (fmt) => (
                      <a
                        key={fmt}
                        href={getSongExportUrl(backendSongId, fmt)}
                        target="_blank"
                        rel="noreferrer"
                        className="border border-[rgba(244,239,230,0.16)] px-3 py-1 font-mono text-[10px] uppercase text-[#b9b2a8] hover:border-[#f4efe6] hover:text-white"
                      >
                        .{fmt}
                      </a>
                    ),
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Save */}
      {tab === "lines" && (
        <div className="border-t border-[rgba(244,239,230,0.12)] px-6 py-4">
          <button
            type="button"
            onClick={handleSaveTimeline}
            className="flex w-full items-center justify-center gap-2 bg-[#dc1e35] py-3 text-xs uppercase tracking-[0.22em] text-[#f4efe6] hover:bg-[#ff2e47]"
          >
            <Save className="h-3.5 w-3.5" />
            Save &amp; Sync Lyrics
          </button>
        </div>
      )}
    </aside>
  );
}
