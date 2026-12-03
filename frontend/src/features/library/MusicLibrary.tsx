"use client";

import { useMemo, useState } from "react";
import {
  LayoutGrid,
  List,
  Play,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { TrackItem } from "@/types/contracts";
import { BotanicalSleeve } from "@/components/BotanicalSleeve";
import { formatTime } from "@/lyrics/synchronization/lyricUtils";

interface MusicLibraryProps {
  tracks: TrackItem[];
  onPlayTrack: (track: TrackItem) => void;
  onSelectTrack: (track: TrackItem) => void;
  onRequestTranscribe: (track: TrackItem) => void;
  onRemoveTrack: (track: TrackItem) => void;
}

type FilterMode = "all" | "with-lyrics" | "no-lyrics";

export function MusicLibrary({
  tracks,
  onPlayTrack,
  onSelectTrack,
  onRequestTranscribe,
  onRemoveTrack,
}: MusicLibraryProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [view, setView] = useState<"grid" | "list">("grid");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((t) => {
      const hasLyrics = Boolean(t.lyrics && t.lyrics.lines.length > 0);
      if (filter === "with-lyrics" && !hasLyrics) return false;
      if (filter === "no-lyrics" && hasLyrics) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.fileName.toLowerCase().includes(q)
      );
    });
  }, [tracks, query, filter]);

  const statusBadge = (track: TrackItem) => {
    if (track.processingStatus === "processing" || track.processingStatus === "queued") {
      return (
        <span className="border border-[#1d63ff]/45 bg-[#1d63ff]/12 px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-[#8ab4ff]">
          {track.processingStage || track.processingStatus}
        </span>
      );
    }
    if (track.processingStatus === "failed") {
      return (
        <span className="border border-[#dc1e35]/45 bg-[#dc1e35]/12 px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-[#ff8b99]">
          Transcription Failed
        </span>
      );
    }
    if (track.lyrics && track.lyrics.lines.length > 0) {
      return (
        <span className="border border-[rgba(244,239,230,0.2)] px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-[#f4efe6]">
          {track.lyrics.lines.length} Lines &middot; {track.lyrics.source}
        </span>
      );
    }
    return (
      <span className="border border-[rgba(244,239,230,0.1)] px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-[#8b857c]">
        Instrumental / No Lyrics
      </span>
    );
  };

  return (
    <section aria-labelledby="library-heading" className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-t border-[rgba(244,239,230,0.1)] pt-12 sm:flex-row sm:items-end">
        <div>
          <span className="text-[11px] uppercase tracking-[0.26em] text-[#1d63ff]">
            Personal Archive
          </span>
          <h2
            id="library-heading"
            className="font-editorial mt-2 text-3xl font-light text-[#f4efe6] sm:text-4xl"
          >
            Your Music Library{" "}
            <span className="text-xl text-[#66615a]">({tracks.length})</span>
          </h2>
        </div>

        {/* Search, Filter, Grid/List Controls */}
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#66615a]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter tracks..."
              aria-label="Search music library"
              className="w-48 border border-[rgba(244,239,230,0.14)] bg-[#090a0d] py-2 pl-9 pr-3 text-xs text-[#f4efe6] placeholder:text-[#66615a] focus:border-[#f4efe6] focus:outline-none sm:w-56"
            />
          </label>

          <div className="flex border border-[rgba(244,239,230,0.14)] bg-[#090a0d]">
            {(
              [
                ["all", "All"],
                ["with-lyrics", "Synced"],
                ["no-lyrics", "No Lyrics"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`px-3 py-2 text-[10px] uppercase tracking-[0.18em] transition-colors ${
                  filter === id
                    ? "bg-[#f4efe6] text-[#050506]"
                    : "text-[#9e988f] hover:text-[#f4efe6]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex border border-[rgba(244,239,230,0.14)] bg-[#090a0d]">
            <button
              type="button"
              onClick={() => setView("grid")}
              aria-label="Grid view"
              className={`p-2 transition-colors ${
                view === "grid"
                  ? "bg-[rgba(244,239,230,0.14)] text-[#f4efe6]"
                  : "text-[#66615a] hover:text-[#f4efe6]"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              aria-label="List view"
              className={`p-2 transition-colors ${
                view === "list"
                  ? "bg-[rgba(244,239,230,0.14)] text-[#f4efe6]"
                  : "text-[#66615a] hover:text-[#f4efe6]"
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {tracks.length === 0 ? (
        <div className="border border-dashed border-[rgba(244,239,230,0.14)] bg-[#08090c] px-8 py-16 text-center">
          <p className="font-editorial text-2xl font-light text-[#f4efe6]">
            Your private archive is empty.
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#8b857c]">
            Drop any MP3, WAV, FLAC, or M4A file above to begin. Tracks are
            stored locally in your browser&apos;s IndexedDB for instant replay.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-[rgba(244,239,230,0.1)] px-8 py-12 text-center text-xs text-[#9e988f]">
          No tracks match &ldquo;{query}&rdquo;.
        </div>
      ) : view === "grid" ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((track) => (
            <article
              key={track.id}
              onClick={() => onSelectTrack(track)}
              className="group flex cursor-pointer flex-col border border-[rgba(244,239,230,0.12)] bg-[#090a0d] transition-colors hover:border-[rgba(244,239,230,0.3)]"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden">
                <BotanicalSleeve
                  seed={track.seed}
                  title={track.title}
                  className="h-full w-full border-0"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayTrack(track);
                  }}
                  aria-label={`Play ${track.title} in visualizer`}
                  className="absolute right-4 bottom-4 flex h-11 w-11 items-center justify-center bg-[#dc1e35] text-[#f4efe6] opacity-95 transition-transform hover:scale-105 hover:bg-[#ff2e47]"
                >
                  <Play className="h-4 w-4 fill-current" />
                </button>
              </div>

              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    {statusBadge(track)}
                    <span className="font-mono text-[11px] text-[#8b857c]">
                      {formatTime(track.duration)}
                    </span>
                  </div>
                  <h3 className="font-editorial mt-3 truncate text-2xl font-light text-[#f4efe6]">
                    {track.title}
                  </h3>
                  <p className="truncate text-xs text-[#9e988f]">
                    {track.artist}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[rgba(244,239,230,0.08)] pt-4">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestTranscribe(track);
                    }}
                    className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-[#8ab4ff] transition-colors hover:text-white"
                  >
                    <Sparkles className="h-3 w-3" />
                    Transcribe
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveTrack(track);
                    }}
                    aria-label={`Delete ${track.title}`}
                    className="text-[#66615a] transition-colors hover:text-[#ff475d]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="divide-y divide-[rgba(244,239,230,0.1)] border border-[rgba(244,239,230,0.12)] bg-[#090a0d]">
          {filtered.map((track) => (
            <div
              key={track.id}
              onClick={() => onSelectTrack(track)}
              className="flex cursor-pointer flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-[#101218]"
            >
              <div className="flex min-w-0 items-center gap-4">
                <BotanicalSleeve
                  seed={track.seed}
                  title={track.title}
                  className="h-12 w-12 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-editorial truncate text-xl text-[#f4efe6]">
                    {track.title}
                  </div>
                  <div className="truncate text-xs text-[#9e988f]">
                    {track.artist}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4">
                {statusBadge(track)}
                <span className="font-mono text-xs text-[#8b857c]">
                  {formatTime(track.duration)}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayTrack(track);
                  }}
                  className="inline-flex items-center gap-1.5 bg-[#dc1e35] px-3.5 py-2 text-[10px] uppercase tracking-[0.18em] text-[#f4efe6] hover:bg-[#ff2e47]"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Play
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveTrack(track);
                  }}
                  aria-label={`Remove ${track.title}`}
                  className="text-[#66615a] hover:text-[#ff475d]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
