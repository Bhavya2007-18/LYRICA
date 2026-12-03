export const SUPPORTED_EXTENSIONS = [".mp3", ".wav", ".flac", ".m4a"] as const;
export const SUPPORTED_MIME_PREFIXES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/flac",
  "audio/x-flac",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
];

export const MAX_LOCAL_FILE_BYTES = 100 * 1024 * 1024; // 100 MB local browser cap
export const MAX_DURATION_SECONDS = 1800; // 30 min

export interface ValidatedAudioFile {
  file: File;
  title: string;
  artist: string;
  duration: number;
  mimeType: string;
  fileSize: number;
}

export class LocalAudioValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "LocalAudioValidationError";
  }
}

export function parseTrackTitleAndArtist(fileName: string): {
  title: string;
  artist: string;
} {
  const withoutExt = fileName.replace(/\.[^.]+$/, "").trim();
  const cleaned = withoutExt.replace(/_/g, " ").replace(/\s+/g, " ");
  const dashSplit = cleaned.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2 && dashSplit[0].length > 0 && dashSplit[1].length > 0) {
    return {
      artist: dashSplit[0].trim(),
      title: dashSplit.slice(1).join(" - ").trim(),
    };
  }
  return {
    title: cleaned || "Untitled Track",
    artist: "Local Audio",
  };
}

/**
 * Validates file size, extension/MIME hints, and actual browser media decoding
 * by probing duration via HTMLAudioElement (never trusting extensions alone).
 */
export async function validateAndProbeAudioFile(
  file: File,
): Promise<ValidatedAudioFile> {
  if (!file || file.size === 0) {
    throw new LocalAudioValidationError(
      "EMPTY_FILE",
      "The selected audio file is empty.",
    );
  }
  if (file.size > MAX_LOCAL_FILE_BYTES) {
    throw new LocalAudioValidationError(
      "FILE_TOO_LARGE",
      `File exceeds the ${Math.round(MAX_LOCAL_FILE_BYTES / (1024 * 1024))} MB limit.`,
    );
  }

  const lower = file.name.toLowerCase();
  const hasSupportedExt = SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const hasSupportedMime =
    !file.type ||
    SUPPORTED_MIME_PREFIXES.some((m) => file.type.toLowerCase().includes(m));

  if (!hasSupportedExt && !hasSupportedMime) {
    throw new LocalAudioValidationError(
      "UNSUPPORTED_FORMAT",
      "Unsupported format. Please select an MP3, WAV, FLAC, or M4A audio file.",
    );
  }

  const duration = await probeDurationInBrowser(file);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new LocalAudioValidationError(
      "CORRUPT_AUDIO",
      "Browser could not decode valid audio duration from this file.",
    );
  }
  if (duration > MAX_DURATION_SECONDS) {
    throw new LocalAudioValidationError(
      "DURATION_EXCEEDED",
      `Track duration exceeds maximum supported limit (${MAX_DURATION_SECONDS / 60} minutes).`,
    );
  }

  const { title, artist } = parseTrackTitleAndArtist(file.name);
  return {
    file,
    title,
    artist,
    duration: Number(duration.toFixed(3)),
    mimeType: file.type || "audio/mpeg",
    fileSize: file.size,
  };
}

function probeDurationInBrowser(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = "metadata";

    const cleanup = () => {
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("error", onError);
      audio.src = "";
      URL.revokeObjectURL(url);
    };

    const timer = window.setTimeout(() => {
      cleanup();
      reject(
        new LocalAudioValidationError(
          "DECODE_TIMEOUT",
          "Timed out reading audio metadata from the file.",
        ),
      );
    }, 10000);

    const onLoaded = () => {
      window.clearTimeout(timer);
      const dur = audio.duration;
      cleanup();
      resolve(dur);
    };

    const onError = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(
        new LocalAudioValidationError(
          "CORRUPT_AUDIO",
          "Could not decode audio file. It may be corrupted or use an unsupported codec.",
        ),
      );
    };

    audio.addEventListener("loadedmetadata", onLoaded);
    audio.addEventListener("error", onError);
    audio.src = url;
  });
}
