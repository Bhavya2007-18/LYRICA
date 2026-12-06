import type {
  PaletteId,
  TypographyFontFamily,
  TypographyReveal,
  VisualizerPresetId,
  VisualizerSettings,
} from "@/types/contracts";

export interface PaletteTokens {
  id: PaletteId;
  name: string;
  background: string;
  atmosphereGlow: string;
  ivory: string;
  mutedText: string;
  flowerPrimary: string;
  flowerDeep: string;
  flowerHighlight: string;
  stemPrimary: string;
  stemAccent: string;
  particleColors: [string, string, string];
}

export const PALETTES: Record<PaletteId, PaletteTokens> = {
  "noir-crimson": {
    id: "noir-crimson",
    name: "Noir Crimson",
    background: "#050506",
    atmosphereGlow: "rgba(220, 30, 53, 0.14)",
    ivory: "#f4efe6",
    mutedText: "rgba(244, 239, 230, 0.42)",
    flowerPrimary: "#dc1e35",
    flowerDeep: "#7a0c1b",
    flowerHighlight: "#ff475d",
    stemPrimary: "#1d63ff",
    stemAccent: "#5691ff",
    particleColors: ["#dc1e35", "#ff3b54", "#1d63ff"],
  },
  "cobalt-ink": {
    id: "cobalt-ink",
    name: "Cobalt Ink",
    background: "#04060c",
    atmosphereGlow: "rgba(29, 99, 255, 0.16)",
    ivory: "#f2f5fc",
    mutedText: "rgba(242, 245, 252, 0.42)",
    flowerPrimary: "#e6243f",
    flowerDeep: "#6c0b1d",
    flowerHighlight: "#ff5c72",
    stemPrimary: "#2b73ff",
    stemAccent: "#7eb0ff",
    particleColors: ["#2b73ff", "#e6243f", "#8cb8ff"],
  },
  "ivory-rose": {
    id: "ivory-rose",
    name: "Ivory Rose",
    background: "#090708",
    atmosphereGlow: "rgba(244, 200, 185, 0.10)",
    ivory: "#faf4ea",
    mutedText: "rgba(250, 244, 234, 0.44)",
    flowerPrimary: "#e3344b",
    flowerDeep: "#7d1424",
    flowerHighlight: "#ff8c9b",
    stemPrimary: "#2c6b74",
    stemAccent: "#63aab0",
    particleColors: ["#f7c6cd", "#e3344b", "#faf4ea"],
  },
  "ember-dusk": {
    id: "ember-dusk",
    name: "Ember Dusk",
    background: "#070506",
    atmosphereGlow: "rgba(232, 74, 39, 0.14)",
    ivory: "#f6ede4",
    mutedText: "rgba(246, 237, 228, 0.42)",
    flowerPrimary: "#e83427",
    flowerDeep: "#7d1510",
    flowerHighlight: "#ff7252",
    stemPrimary: "#1d56d8",
    stemAccent: "#4d82f5",
    particleColors: ["#ff5d3d", "#e83427", "#f6ede4"],
  },
};

export interface PresetDefinition {
  id: VisualizerPresetId;
  name: string;
  subtitle: string;
  defaultPalette: PaletteId;
  defaultTypography: TypographyFontFamily;
  defaultReveal: TypographyReveal;
  botanicalOpacity: number;
  vineComplexity: number; // 0..1.5
  particleStyle: "petals" | "pollen" | "embers" | "minimal";
  particleMultiplier: number;
  kineticFragmentation: boolean;
  audioMotionMultiplier: number;
  showEditorialFrame: boolean;
  typographyScale: number;
  atmosphereIntensity: number;
}

export const PRESETS: Record<VisualizerPresetId, PresetDefinition> = {
  "type-garden": {
    id: "type-garden",
    name: "Type Garden",
    subtitle: "Syllable-driven botanical stems, leaves & roses sprouting directly from letterforms",
    defaultPalette: "noir-crimson",
    defaultTypography: "serif-display",
    defaultReveal: "word-by-word",
    botanicalOpacity: 0.22,
    vineComplexity: 0.4,
    particleStyle: "petals",
    particleMultiplier: 0.7,
    kineticFragmentation: false,
    audioMotionMultiplier: 1.0,
    showEditorialFrame: true,
    typographyScale: 1.0,
    atmosphereIntensity: 0.65,
  },
  "botanical-noir": {
    id: "botanical-noir",
    name: "Botanical Noir",
    subtitle: "Crimson roses, electric cobalt vines, dramatic serif lyrics",
    defaultPalette: "noir-crimson",
    defaultTypography: "serif-display",
    defaultReveal: "word-by-word",
    botanicalOpacity: 1,
    vineComplexity: 1.15,
    particleStyle: "petals",
    particleMultiplier: 1.0,
    kineticFragmentation: false,
    audioMotionMultiplier: 1.0,
    showEditorialFrame: true,
    typographyScale: 1.0,
    atmosphereIntensity: 0.72,
  },
  "ethereal-bloom": {
    id: "ethereal-bloom",
    name: "Ethereal Bloom",
    subtitle: "Delicate drifting petals, soft luminance, floating poetry",
    defaultPalette: "ivory-rose",
    defaultTypography: "serif-italic",
    defaultReveal: "character-by-character",
    botanicalOpacity: 0.88,
    vineComplexity: 0.85,
    particleStyle: "pollen",
    particleMultiplier: 1.45,
    kineticFragmentation: false,
    audioMotionMultiplier: 0.85,
    showEditorialFrame: false,
    typographyScale: 0.96,
    atmosphereIntensity: 1.0,
  },
  "kinetic-type": {
    id: "kinetic-type",
    name: "Kinetic Type",
    subtitle: "Oversized expressive typography, rhythmic fragmentation & motion",
    defaultPalette: "cobalt-ink",
    defaultTypography: "serif-display",
    defaultReveal: "word-by-word",
    botanicalOpacity: 0.52,
    vineComplexity: 0.65,
    particleStyle: "embers",
    particleMultiplier: 0.75,
    kineticFragmentation: true,
    audioMotionMultiplier: 1.2,
    showEditorialFrame: true,
    typographyScale: 1.22,
    atmosphereIntensity: 0.55,
  },
  "organic-pulse": {
    id: "organic-pulse",
    name: "Organic Pulse",
    subtitle: "Audio-driven generative flora, surging vines & reactive bursts",
    defaultPalette: "ember-dusk",
    defaultTypography: "serif-editorial",
    defaultReveal: "word-by-word",
    botanicalOpacity: 1.08,
    vineComplexity: 1.4,
    particleStyle: "petals",
    particleMultiplier: 1.6,
    kineticFragmentation: false,
    audioMotionMultiplier: 1.55,
    showEditorialFrame: false,
    typographyScale: 1.0,
    atmosphereIntensity: 0.9,
  },
  "minimal-cinema": {
    id: "minimal-cinema",
    name: "Minimal Cinema",
    subtitle: "Negative space, gallery framing, restrained typographic cadence",
    defaultPalette: "noir-crimson",
    defaultTypography: "serif-editorial",
    defaultReveal: "line-fade",
    botanicalOpacity: 0.28,
    vineComplexity: 0.35,
    particleStyle: "minimal",
    particleMultiplier: 0.25,
    kineticFragmentation: false,
    audioMotionMultiplier: 0.45,
    showEditorialFrame: true,
    typographyScale: 0.92,
    atmosphereIntensity: 0.3,
  },
};

export const PRESET_LIST: PresetDefinition[] = Object.values(PRESETS);

export const DEFAULT_VISUALIZER_SETTINGS: VisualizerSettings = {
  preset: "type-garden",
  palette: "noir-crimson",
  typographyStyle: "serif-display",
  revealMode: "word-by-word",
  animationIntensity: 1.0,
  visualDensity: 1.0,
  floralScale: 1.0,
  atmosphere: 0.72,
  audioReactivity: 1.0,
  audioLatencyOffsetMs: 0,
  reducedMotion: false,
  showDiagnostics: false,
};

export function applyPresetDefaults(
  current: VisualizerSettings,
  presetId: VisualizerPresetId,
): VisualizerSettings {
  const preset = PRESETS[presetId];
  return {
    ...current,
    preset: presetId,
    palette: preset.defaultPalette,
    typographyStyle: preset.defaultTypography,
    revealMode: preset.defaultReveal,
    atmosphere: preset.atmosphereIntensity,
  };
}
