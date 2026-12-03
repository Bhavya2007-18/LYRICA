import type { TrackItem, VisualizerSettings } from "@/types/contracts";
import { DEFAULT_VISUALIZER_SETTINGS } from "@/engine/scenes/presets";

const TRACKS_KEY = "lyrica.library.tracks.v1";
const SETTINGS_KEY = "lyrica.visualizer.settings.v1";
const DB_NAME = "lyrica_audio_blobs_v1";
const STORE_NAME = "audio_files";

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

export async function saveTrackAudioBlob(trackId: string, blob: Blob): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(blob, trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful fallback if private browsing blocks IndexedDB
  }
}

export async function loadTrackAudioBlob(trackId: string): Promise<Blob | null> {
  try {
    const db = await openAudioDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function deleteTrackAudioBlob(trackId: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

export function loadLibraryTracks(): TrackItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TRACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrackItem[]) : [];
  } catch {
    return [];
  }
}

export function saveLibraryTracks(tracks: TrackItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TRACKS_KEY, JSON.stringify(tracks));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadVisualizerSettings(): VisualizerSettings {
  if (typeof window === "undefined") return { ...DEFAULT_VISUALIZER_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!raw) {
      return {
        ...DEFAULT_VISUALIZER_SETTINGS,
        reducedMotion: prefersReduced,
      };
    }
    return {
      ...DEFAULT_VISUALIZER_SETTINGS,
      ...JSON.parse(raw),
    };
  } catch {
    return { ...DEFAULT_VISUALIZER_SETTINGS };
  }
}

export function saveVisualizerSettings(settings: VisualizerSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
