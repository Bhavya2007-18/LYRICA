import type { LyricsDocument } from "@/types/contracts";
import { parseLrcLyrics } from "@/lyrics/synchronization/lyricUtils";

export interface LookupLyricsResponse {
  matched: boolean;
  cached: boolean;
  provider: string | null;
  licensed_for_commercial: boolean;
  granularity: string | null;
  timeline: LyricsDocument | null;
  plain_lyrics: string | null;
  warnings: string[];
}

export async function lookupSyncedLyrics(params: {
  backendUrl: string;
  title: string;
  artist: string;
  album?: string | null;
  duration?: number;
}): Promise<LookupLyricsResponse> {
  const base = params.backendUrl.replace(/\/$/, "");
  const qs = new URLSearchParams({
    title: params.title,
    artist: params.artist,
  });
  if (params.album) qs.set("album", params.album);
  if (params.duration && params.duration > 0) {
    qs.set("duration", String(Math.round(params.duration)));
  }

  const res = await fetch(`${base}/api/v1/lyrics/lookup?${qs.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Lyrics lookup failed (${res.status})`);
  }
  return (await res.json()) as LookupLyricsResponse;
}

export async function normalizeUserLrc(
  backendUrl: string,
  rawLrc: string,
  duration: number,
): Promise<LyricsDocument> {
  const base = backendUrl.replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/api/v1/lyrics/normalize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        raw_lrc: rawLrc,
        duration_s: duration > 0 ? duration : null,
      }),
    });
    if (res.ok) {
      return (await res.json()) as LyricsDocument;
    }
  } catch {
    // Offline fallback: parse locally without fabricating word timestamps
  }
  return parseLrcLyrics(rawLrc, duration || 180, "ext-user-lrc");
}
