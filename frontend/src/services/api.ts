import type {
  BackendHealthResponse,
  BackendJobResponse,
  LyricsDocument,
  ScenePlanResponse,
} from "@/types/contracts";

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export class BackendApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "BackendApiError";
  }
}

async function parseErrorResponse(res: Response): Promise<BackendApiError> {
  try {
    const body = await res.json();
    const detail = body?.detail;
    if (detail && typeof detail === "object") {
      return new BackendApiError(
        res.status,
        String(detail.code || "API_ERROR"),
        String(detail.message || res.statusText),
      );
    }
    return new BackendApiError(
      res.status,
      "API_ERROR",
      typeof detail === "string" ? detail : res.statusText,
    );
  } catch {
    return new BackendApiError(
      res.status,
      "API_ERROR",
      res.statusText || "Request failed",
    );
  }
}

export async function checkBackendHealth(
  baseUrl = DEFAULT_API_BASE,
): Promise<BackendHealthResponse | null> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    return (await res.json()) as BackendHealthResponse;
  } catch {
    return null;
  }
}

export function submitTranscriptionJob(
  file: Blob,
  fileName: string,
  options?: {
    language?: string;
    vocalIsolation?: "auto" | "always" | "never";
    onUploadProgress?: (fraction: number) => void;
    baseUrl?: string;
  },
): Promise<BackendJobResponse> {
  const baseUrl = options?.baseUrl ?? DEFAULT_API_BASE;
  const form = new FormData();
  form.append("file", file, fileName);
  if (options?.language) form.append("language", options.language);
  form.append("vocal_isolation", options?.vocalIsolation ?? "auto");

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${baseUrl}/api/v1/transcription-jobs`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && options?.onUploadProgress) {
        options.onUploadProgress(ev.loaded / Math.max(1, ev.total));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as BackendJobResponse);
        } else {
          const detail = parsed?.detail;
          reject(
            new BackendApiError(
              xhr.status,
              detail?.code || "UPLOAD_FAILED",
              detail?.message || "Transcription upload failed.",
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

    xhr.onerror = () => {
      reject(
        new BackendApiError(
          0,
          "BACKEND_UNREACHABLE",
          "Transcription backend is unreachable. Audio still plays locally, and you can enter or import lyrics manually.",
        ),
      );
    };

    xhr.send(form);
  });
}

export async function getTranscriptionJob(
  jobId: string,
  baseUrl = DEFAULT_API_BASE,
): Promise<BackendJobResponse> {
  const res = await fetch(`${baseUrl}/api/v1/transcription-jobs/${jobId}`, {
    cache: "no-store",
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as BackendJobResponse;
}

export async function getTranscriptionResult(
  jobId: string,
  baseUrl = DEFAULT_API_BASE,
): Promise<LyricsDocument> {
  const res = await fetch(
    `${baseUrl}/api/v1/transcription-jobs/${jobId}/result`,
    { cache: "no-store" },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as LyricsDocument;
}

export async function deleteTranscriptionJob(
  jobId: string,
  baseUrl = DEFAULT_API_BASE,
): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/transcription-jobs/${jobId}`, {
      method: "DELETE",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function requestScenePlans(
  lyrics: LyricsDocument,
  options?: { useAi?: boolean; preferredMood?: string; baseUrl?: string },
): Promise<ScenePlanResponse> {
  const baseUrl = options?.baseUrl ?? DEFAULT_API_BASE;
  const res = await fetch(`${baseUrl}/api/v1/scene-plans`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      lyrics,
      use_ai: options?.useAi ?? false,
      preferred_mood: options?.preferredMood ?? null,
    }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as ScenePlanResponse;
}
