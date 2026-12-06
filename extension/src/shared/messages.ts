export interface YtmTrackMetadata {
  trackKey: string; // stable identity key for detecting song changes
  videoId: string | null;
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  artworkUrl: string | null;
}

export interface PlaybackSyncAnchor {
  connected: boolean;
  track: YtmTrackMetadata | null;
  mediaTime: number; // seconds at anchor capture
  duration: number;
  isPlaying: boolean;
  playbackRate: number;
  isSeeking: boolean;
  sentAtEpochMs: number;
}

export type ControlAction =
  | { action: "play_pause" }
  | { action: "next" }
  | { action: "prev" }
  | { action: "seek"; seconds: number };

export type ExtensionMessage =
  | { type: "YTM_SYNC_ANCHOR"; payload: PlaybackSyncAnchor }
  | { type: "PANEL_REQUEST_STATE" }
  | { type: "PANEL_CONTROL"; payload: ControlAction };
