"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Radio, Sparkles } from "lucide-react";
import type { BackendHealthResponse, TrackItem } from "@/types/contracts";
import { ConsentModal } from "@/components/ConsentModal";
import { TopNav } from "@/components/TopNav";
import { MusicLibrary } from "@/features/library/MusicLibrary";
import { UploadStudio } from "@/features/uploader/UploadStudio";
import {
  deleteTrackAudioBlob,
  loadLibraryTracks,
  loadTrackAudioBlob,
  saveLibraryTracks,
  saveTrackAudioBlob,
} from "@/lyrics/storage/libraryStore";
import {
  BackendApiError,
  checkBackendHealth,
  deleteTranscriptionJob,
  requestScenePlans,
} from "@/services/api";
import {
  deleteRemoteSong,
  getSongTimeline,
  subscribeSongEvents,
  uploadSong,
} from "@/services/songsApi";

export function StudioWorkspace() {
  const router = useRouter();
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [health, setHealth] = useState<BackendHealthResponse | null>(null);
  const [consentTrack, setConsentTrack] = useState<TrackItem | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const sseUnsubs = useRef<Map<string, () => void>>(new Map());

  useEffect(() => {
    const stored = loadLibraryTracks();
    setTracks(stored);
    if (stored.length > 0) setSelectedId(stored[0].id);

    void checkBackendHealth().then(setHealth);

    const subs = sseUnsubs.current;
    return () => {
      for (const unsub of subs.values()) {
        unsub();
      }
      subs.clear();
    };
  }, []);

  useEffect(() => {
    if (!consentTrack) return;
    void checkBackendHealth().then(setHealth);
  }, [consentTrack]);

  const persistTracks = useCallback(
    (updater: (prev: TrackItem[]) => TrackItem[]) => {
      setTracks((prev) => {
        const next = updater(prev);
        saveLibraryTracks(next);
        return next;
      });
    },
    [],
  );

  const activeTrack =
    tracks.find((t) => t.id === selectedId) ?? tracks[0] ?? null;

  const handleImportAudio = async (
    file: File,
    meta: {
      title: string;
      artist: string;
      duration: number;
      mimeType: string;
      fileSize: number;
      seed: number;
    },
  ) => {
    const id = `trk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    await saveTrackAudioBlob(id, file);

    const newTrack: TrackItem = {
      id,
      title: meta.title,
      artist: meta.artist,
      fileName: file.name,
      mimeType: meta.mimeType,
      fileSize: meta.fileSize,
      duration: meta.duration,
      createdAt: new Date().toISOString(),
      seed: meta.seed,
      hasLocalAudio: true,
      processingStatus: "local-only",
      backendJobId: null,
      lyrics: null,
      scenes: null,
    };

    persistTracks((prev) => [newTrack, ...prev]);
    setSelectedId(id);
  };

  const watchSongJob = useCallback(
    (trackId: string, songId: string) => {
      sseUnsubs.current.get(trackId)?.();
      const unsub = subscribeSongEvents(songId, {
        onProgress: (job) => {
          persistTracks((prev) =>
            prev.map((t) =>
              t.id === trackId
                ? {
                    ...t,
                    processingStatus:
                      job.status === "processing" ? "processing" : "queued",
                    processingStage: job.stage,
                    processingProgress: job.overall_progress,
                    processingStages: job.stages,
                    processingWarnings: job.warnings,
                  }
                : t,
            ),
          );
        },
        onReady: async (job) => {
          sseUnsubs.current.delete(trackId);
          try {
            const lyrics = await getSongTimeline(songId);
            let scenes = null;
            try {
              const sceneRes = await requestScenePlans(lyrics, { useAi: false });
              scenes = sceneRes.scenes;
            } catch {
              // Deterministic client fallback
            }
            persistTracks((prev) =>
              prev.map((t) =>
                t.id === trackId
                  ? {
                      ...t,
                      processingStatus: "completed",
                      processingStage: "ready",
                      processingProgress: 1,
                      processingStages: job.stages,
                      processingWarnings: job.warnings,
                      processingError: null,
                      lyrics,
                      scenes,
                    }
                  : t,
              ),
            );
          } catch (err) {
            persistTracks((prev) =>
              prev.map((t) =>
                t.id === trackId
                  ? {
                      ...t,
                      processingStatus: "failed",
                      processingError:
                        err instanceof Error
                          ? err.message
                          : "Could not load aligned timeline.",
                    }
                  : t,
              ),
            );
          }
        },
        onError: (msg, job) => {
          sseUnsubs.current.delete(trackId);
          persistTracks((prev) =>
            prev.map((t) =>
              t.id === trackId
                ? {
                    ...t,
                    processingStatus: "failed",
                    processingStage: job?.stage ?? "failed",
                    processingStages: job?.stages ?? t.processingStages,
                    processingError: msg,
                  }
                : t,
            ),
          );
        },
      });
      sseUnsubs.current.set(trackId, unsub);
    },
    [persistTracks],
  );

  const handleConfirmTranscribe = async () => {
    const track = consentTrack;
    if (!track) return;
    setConsentTrack(null);

    const blob = await loadTrackAudioBlob(track.id);
    if (!blob) {
      persistTracks((prev) =>
        prev.map((t) =>
          t.id === track.id
            ? {
                ...t,
                processingStatus: "failed",
                processingError:
                  "Local audio file was not found in browser storage. Please re-import the file.",
              }
            : t,
        ),
      );
      return;
    }

    setUploadProgress(0.02);
    persistTracks((prev) =>
      prev.map((t) =>
        t.id === track.id
          ? {
              ...t,
              processingStatus: "queued",
              processingStage: "uploading",
              processingProgress: 0.05,
              processingError: null,
            }
          : t,
      ),
    );

    try {
      const { song, job } = await uploadSong(blob, track.fileName, {
        vocalIsolation: "auto",
        enableAlignment: true,
        onUploadProgress: (frac) => setUploadProgress(frac),
      });
      setUploadProgress(null);

      persistTracks((prev) =>
        prev.map((t) =>
          t.id === track.id
            ? {
                ...t,
                backendSongId: song.id,
                backendJobId: job.job_id,
                processingStatus: job.status === "failed" ? "failed" : "queued",
                processingStage: job.stage,
                processingProgress: job.overall_progress,
                processingStages: job.stages,
              }
            : t,
        ),
      );

      watchSongJob(track.id, song.id);
    } catch (err) {
      setUploadProgress(null);
      const message =
        err instanceof BackendApiError
          ? err.message
          : "Could not upload audio to transcription backend.";
      persistTracks((prev) =>
        prev.map((t) =>
          t.id === track.id
            ? {
                ...t,
                processingStatus: "failed",
                processingError: message,
              }
            : t,
        ),
      );
    }
  };

  const handleRemoveTrack = async (track: TrackItem) => {
    sseUnsubs.current.get(track.id)?.();
    sseUnsubs.current.delete(track.id);
    if (track.backendSongId) {
      void deleteRemoteSong(track.backendSongId);
    } else if (track.backendJobId) {
      void deleteTranscriptionJob(track.backendJobId);
    }
    await deleteTrackAudioBlob(track.id);
    persistTracks((prev) => prev.filter((t) => t.id !== track.id));
    if (selectedId === track.id) {
      setSelectedId(null);
    }
  };

  const handlePlayTrack = (track: TrackItem) => {
    router.push(`/visualizer?track=${encodeURIComponent(track.id)}`);
  };

  const mlInstalled =
    health &&
    (health.ml_backends.faster_whisper || health.ml_backends.whisper);

  return (
    <div className="min-h-screen bg-[#050506] text-[#f4efe6]">
      <TopNav
        rightSlot={
          <span
            title={
              health
                ? mlInstalled
                  ? "Backend online with transcription engine ready"
                  : "Backend online (ML extras not installed — manual/LRC lyrics ready)"
                : "Offline local-only mode (playback & manual lyrics ready)"
            }
            className="hidden items-center gap-2 border border-[rgba(244,239,230,0.12)] px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-[#9e988f] md:inline-flex"
          >
            <Radio
              className={`h-3 w-3 ${
                health ? "text-emerald-400" : "text-[#66615a]"
              }`}
            />
            {health ? (mlInstalled ? "API Ready" : "API Online") : "Local Mode"}
          </span>
        }
      />

      <main className="mx-auto max-w-6xl space-y-12 px-6 pb-24 pt-28 sm:px-10">
        {/* Subtle backend capability notice */}
        {health && !mlInstalled && (
          <div className="flex items-center justify-between gap-4 border border-[rgba(29,99,255,0.28)] bg-[#080d18] px-5 py-3 text-xs text-[#b4ceff]">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#3b82ff]" />
              <span>
                FastAPI backend is online, but optional ML transcription weights
                (<code className="text-white">faster-whisper</code>) are not
                installed yet. Local playback, Web Audio reactivity, LRC import,
                and manual lyrics editing are fully ready.
              </span>
            </div>
          </div>
        )}

        <UploadStudio
          activeTrack={activeTrack}
          uploadProgress={uploadProgress}
          onImportAudio={handleImportAudio}
          onRequestTranscribe={(t) => setConsentTrack(t)}
          onPlayTrack={handlePlayTrack}
          onRemoveTrack={(t) => void handleRemoveTrack(t)}
        />

        <MusicLibrary
          tracks={tracks}
          onPlayTrack={handlePlayTrack}
          onSelectTrack={(t) => setSelectedId(t.id)}
          onRequestTranscribe={(t) => setConsentTrack(t)}
          onRemoveTrack={(t) => void handleRemoveTrack(t)}
        />
      </main>

      <ConsentModal
        open={consentTrack !== null}
        trackTitle={consentTrack?.title || ""}
        retentionSeconds={health?.limits.retention_ttl_seconds ?? 3600}
        backendReachable={health !== null}
        onConfirm={() => void handleConfirmTranscribe()}
        onCancel={() => setConsentTrack(null)}
      />
    </div>
  );
}
