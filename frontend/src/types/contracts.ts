/**
 * Canonical frontend/backend data contracts.
 * Mirrors backend/app/schemas/{lyrics,jobs,scenes}.py and 02_SYSTEM_ARCHITECTURE.md §6.
 */

export interface TimedWord {
  id: string;
  text: string;
  start: number; // seconds from media start
  end: number;
  confidence?: number | null;
  uncertain?: boolean;
  original_text?: string | null;
}

export interface LyricLine {
  id: string;
  start: number;
  end: number;
  text: string;
  words: TimedWord[];
  uncertain?: boolean;
  original_text?: string | null;
}

export interface LyricsDocument {
  id: string;
  language?: string | null;
  source: "generated" | "manual" | "imported";
  lines: LyricLine[];
  version: number;
  duration?: number | null;
  metadata?: Record<string, string | number | boolean>;
}

export type TypographyFontFamily =
  | "serif-display"
  | "serif-editorial"
  | "serif-italic";

export type TypographyReveal =
  | "character-by-character"
  | "word-by-word"
  | "line-fade"
  | "line-slide";

export type TypographyAlignment = "left" | "center" | "right";

export interface TypographyConfig {
  fontFamily: TypographyFontFamily;
  reveal: TypographyReveal;
  alignment: TypographyAlignment;
  letterSpacing?: number;
}

export type SceneElementRole = "illustration" | "particle" | "decoration";

export type BotanicalAssetId =
  | "flower.rose.red"
  | "flower.rose.crimson"
  | "flower.bud.red"
  | "leaf.botanical.bluegreen"
  | "leaf.botanical.emerald"
  | "vine.organic.left"
  | "vine.organic.right"
  | "particles.petals"
  | "particles.pollen"
  | "particles.embers"
  | "decoration.frame.minimal";

export type SceneAnimationId =
  | "fade-scale"
  | "bloom"
  | "vine-growth"
  | "leaf-unfold"
  | "petal-drift"
  | "slow-drift"
  | "gentle-float"
  | "rotation-parallax"
  | "dissolve-exit";

export type SceneAnchorId =
  | "left"
  | "right"
  | "left-of-text"
  | "right-of-text"
  | "above-text"
  | "below-text"
  | "around-text"
  | "background";

export type CompositionId =
  | "centered-editorial"
  | "split-botanical"
  | "asymmetric-left"
  | "asymmetric-right"
  | "minimal-dark";

export type TransitionId =
  | "crossfade"
  | "soft-dissolve"
  | "cinematic-dissolve"
  | "layered-fade";

export type MoodId =
  | "romantic"
  | "melancholic"
  | "serene"
  | "dramatic"
  | "hopeful"
  | "nocturnal"
  | "intimate";

export interface SceneElement {
  id: string;
  asset: string;
  role: SceneElementRole;
  animation: string;
  anchor: string;
  parameters?: Record<string, number | string | boolean>;
}

export interface ScenePlan {
  id: string;
  start: number;
  end: number;
  mood?: MoodId | string;
  composition: CompositionId | string;
  typography: Partial<TypographyConfig>;
  elements: SceneElement[];
  transition?: TransitionId | string;
}

export interface ScenePlanResponse {
  source: "deterministic" | "ai" | "ai-with-fallback";
  scenes: ScenePlan[];
  warnings: string[];
}

export interface PlaybackClockSnapshot {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackRate: number;
  isSeeking: boolean;
}

export interface PlaybackClock {
  getSnapshot(): PlaybackClockSnapshot;
}

export interface AudioFeatures {
  bass: number; // 0..1 smoothed low-frequency energy
  mid: number; // 0..1 smoothed vocal/mid energy
  treble: number; // 0..1 smoothed high-frequency shimmer
  amplitude: number; // 0..1 overall RMS level
  energy: number; // 0..1 composite musical intensity
  beatImpulse: number; // 0..1 decaying beat onset impulse
  dynamicDelta: number; // -1..1 change in energy
}

export type VisualizerPresetId =
  | "botanical-noir"
  | "ethereal-bloom"
  | "kinetic-type"
  | "organic-pulse"
  | "minimal-cinema";

export type PaletteId = "noir-crimson" | "cobalt-ink" | "ivory-rose" | "ember-dusk";

export interface VisualizerSettings {
  preset: VisualizerPresetId;
  palette: PaletteId;
  typographyStyle: TypographyFontFamily;
  revealMode: TypographyReveal;
  animationIntensity: number; // 0.2..1.8
  visualDensity: number; // 0.2..1.8
  floralScale: number; // 0.5..1.5
  atmosphere: number; // 0..1
  audioReactivity: number; // 0..1.5
  reducedMotion: boolean;
  showDiagnostics: boolean;
}

export type TrackProcessingStatus =
  | "local-only"
  | "queued"
  | "processing"
  | "completed"
  | "failed";

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  duration: number;
  sampleRate?: number;
  channels?: number;
  createdAt: string;
  seed: number;
  hasLocalAudio: boolean;
  processingStatus: TrackProcessingStatus;
  backendJobId?: string | null;
  processingStage?: string;
  processingProgress?: number;
  processingError?: string | null;
  lyrics: LyricsDocument | null;
  scenes: ScenePlan[] | null;
}

export interface BackendJobResponse {
  job_id: string;
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  stage: string;
  progress: number;
  created_at: string;
  updated_at: string;
  expires_at: string;
  result_url: string | null;
  error: { code: string; message: string } | null;
  warnings: string[];
}

export interface BackendHealthResponse {
  status: string;
  ffmpeg_available: boolean;
  ffprobe_available: boolean;
  ml_backends: Record<string, boolean>;
  limits: {
    max_upload_mb: number;
    max_duration_seconds: number;
    max_concurrent_jobs: number;
    job_timeout_seconds: number;
    retention_ttl_seconds: number;
  };
  active_jobs: number;
}
