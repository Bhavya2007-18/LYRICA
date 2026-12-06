import type {
  LyricsDocument,
  ProcessingJobApiResponse,
  ReadinessApiResponse,
  SongApiResponse,
} from "@/types/contracts";
import { BackendApiError } from "./api";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let code = "API_ERROR";
    let msg = res.statusText || "Request failed";
    try {
      const body = await res.json();
      const d = body?.detail || body?.error;
      if (d && typeof d === "object") {
        code = String(d.code || code);
        msg = String(d.message || msg);
      } else if (typeof d === "string") {
        msg = d;
      }
    } catch {
      // ignore parse error
    }
    throw new BackendApiError(res.status, code, msg);
  }
  return (await res.json()) as T;
}

export async function checkReadiness(
  baseUrl = API_BASE,
): Promise<ReadinessApiResponse | null> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/ready`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return (await res.json()) as ReadinessApiResponse;
  } catch {
    return null;
  }
}

export function uploadSong(
  file: Blob,
  fileName: string,
  options?: {
    language?: string;
    vocalIsolation?: "auto" | "always" | "never";
    enableAlignment?: boolean;
    onUploadProgress?: (fraction: number) => void;
    baseUrl?: string;
  },
): Promise<{ song: SongApiResponse; job: ProcessingJobApiResponse }> {
  const baseUrl = options?.baseUrl ?? API_BASE;
  const form = new FormData();
  form.append("file", file, fileName);
  if (options?.language) form.append("language", options.language);
  form.append("vocal_isolation", options?.vocalIsolation ?? "auto");
  form.append("enable_alignment", String(options?.enableAlignment ?? true));
  form.append("auto_process", "true");

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${baseUrl}/api/v1/songs`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && options?.onUploadProgress) {
        options.onUploadProgress(ev.loaded / Math.max(1, ev.total));
      }
    };
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          const detail = parsed?.detail || parsed?.error;
          reject(
            new BackendApiError(
              xhr.status,
              detail?.code || "UPLOAD_FAILED",
              detail?.message || "Song upload failed.",
            ),
          );
        }
      } catch {
        reject(
          new BackendApiError(
            xhr.status,
            "INVALID_RESPONSE",
            "Server returned an unreadable response.",
          ),
        );
      }
    };
    xhr.onerror = () =>
      reject(
        new BackendApiError(
          0,
          "BACKEND_UNREACHABLE",
          "Backend server is unreachable. Start FastAPI on port 8000 or add lyrics manually.",
        ),
      );
    xhr.send(form);
  });
}

export async function getSongProgress(
  songId: string,
  baseUrl = API_BASE,
): Promise<ProcessingJobApiResponse> {
  const res = await fetch(`${baseUrl}/api/v1/songs/${songId}/progress`, {
    cache: "no-store",
  });
  return handleJson<ProcessingJobApiResponse>(res);
}

export async function getSongTimeline(
  songId: string,
  version?: number,
  baseUrl = API_BASE,
): Promise<LyricsDocument> {
  const q = version ? `?version=${version}` : "";
  const res = await fetch(`${baseUrl}/api/v1/songs/${songId}/timeline${q}`, {
    cache: "no-store",
  });
  return handleJson<LyricsDocument>(res);
}

export async function saveSongLyrics(
  songId: string,
  timeline: LyricsDocument,
  note?: string,
  baseUrl = API_BASE,
): Promise<LyricsDocument> {
  const res = await fetch(`${baseUrl}/api/v1/songs/${songId}/lyrics`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ timeline, note: note ?? null }),
  });
  return handleJson<LyricsDocument>(res);
}

export async function realignSongLines(
  songId: string,
  lineIds: string[],
  scope: "lines" | "all" = "lines",
  baseUrl = API_BASE,
): Promise<ProcessingJobApiResponse> {
  const res = await fetch(`${baseUrl}/api/v1/songs/${songId}/realign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope, line_ids: lineIds }),
  });
  return handleJson<ProcessingJobApiResponse>(res);
}

export async function alignUserLyrics(
  songId: string,
  text: string,
  language?: string,
  baseUrl = API_BASE,
): Promise<ProcessingJobApiResponse> {
  const res = await fetch(`${baseUrl}/api/v1/songs/${songId}/align-lyrics`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language: language ?? null }),
  });
  return handleJson<ProcessingJobApiResponse>(res);
}

export async function retrySongJob(
  songId: string,
  baseUrl = API_BASE,
): Promise<ProcessingJobApiResponse> {
  const res = await fetch(`${baseUrl}/api/v1/songs/${songId}/retry`, {
    method: "POST",
  });
  return handleJson<ProcessingJobApiResponse>(res);
}

export async function cancelSongJob(
  jobId: string,
  baseUrl = API_BASE,
): Promise<ProcessingJobApiResponse> {
  const res = await fetch(`${baseUrl}/api/v1/jobs/${jobId}/cancel`, {
    method: "POST",
  });
  return handleJson<ProcessingJobApiResponse>(res);
}

export async function deleteRemoteSong(
  songId: string,
  baseUrl = API_BASE,
): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/songs/${songId}`, {
      method: "DELETE",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function getSongAudioUrl(songId: string, baseUrl = API_BASE): string {
  return `${baseUrl}/api/v1/songs/${songId}/audio`;
}

export function getSongExportUrl(
  songId: string,
  format: "json" | "lrc" | "elrc" | "srt" | "vtt" | "ass",
  baseUrl = API_BASE,
): string {
  return `${baseUrl}/api/v1/songs/${songId}/export?format=${format}`;
}

/**
 * Subscribe to live backend SSE progress events with automatic polling fallback.
 */
export function subscribeSongEvents(
  songId: string,
  handlers: {
    onProgress: (job: ProcessingJobApiResponse) => void;
    onReady: (job: ProcessingJobApiResponse) => void;
    onError: (message: string, job?: ProcessingJobApiResponse) => void;
  },
  baseUrl = API_BASE,
): () => void {
  let closed = false;
  let pollTimer: number | null = null;
  let es: EventSource | null = null;

  const stop = () => {
    closed = true;
    if (es) {
      es.close();
      es = null;
    }
    if (pollTimer !== null) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const startPollingFallback = () => {
    const poll = async () => {
      if (closed) return;
      try {
        const job = await getSongProgress(songId, baseUrl);
        if (closed) return;
        if (job.status === "ready") {
          stop();
          handlers.onReady(job);
          return;
        }
        if (job.status === "failed" || job.status === "cancelled") {
          stop();
          handlers.onError(
            job.error?.message || `Processing ${job.status}.`,
            job,
          );
          return;
        }
        handlers.onProgress(job);
        pollTimer = window.setTimeout(() => void poll(), 1200);
      } catch (err) {
        if (!closed) {
          stop();
          handlers.onError(
            err instanceof Error ? err.message : "Lost connection to backend.",
          );
        }
      }
    };
    void poll();
  };

  if (typeof EventSource === "undefined") {
    startPollingFallback();
    return stop;
  }

  try {
    es = new EventSource(`${baseUrl}/api/v1/songs/${songId}/events`);
    const parse = (ev: MessageEvent) =>
      JSON.parse(ev.data) as ProcessingJobApiResponse;

    es.addEventListener("progress", (ev) => {
      if (closed) return;
      try {
        handlers.onProgress(parse(ev as MessageEvent));
      } catch {
        // ignore malformed frame
      }
    });
    es.addEventListener("ready", (ev) => {
      if (closed) return;
      try {
        const job = parse(ev as MessageEvent);
        stop();
        handlers.onReady(job);
      } catch {
        stop();
        void getSongProgress(songId, baseUrl).then(handlers.onReady);
      }
    });
    es.addEventListener("failed", (ev) => {
      if (closed) return;
      try {
        const job = parse(ev as MessageEvent);
        stop();
        handlers.onError(job.error?.message || "Processing failed.", job);
      } catch {
        stop();
        handlers.onError("Processing failed.");
      }
    });
    es.addEventListener("cancelled", () => {
      if (closed) return;
      stop();
      handlers.onError("Processing was cancelled.");
    });
    es.onerror = () => {
      if (closed) return;
      if (es) {
        es.close();
        es = null;
      }
      startPollingFallback();
    };
  } catch {
    startPollingFallback();
  }

  return stop;
}
