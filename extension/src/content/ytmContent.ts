import type {
  ControlAction,
  ExtensionMessage,
  PlaybackSyncAnchor,
  YtmTrackMetadata,
} from "../shared/messages";

/**
 * YouTube Music Content Script (https://music.youtube.com/*).
 * Observes the active <video> element and MediaSession/player-bar metadata,
 * sending lightweight sync anchors (never 60 FPS IPC spam) to the Side Panel.
 */

let boundVideo: HTMLVideoElement | null = null;
let lastTrackKey = "";

function getActiveVideo(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>("video.video-stream, video");
}

function extractVideoId(): string | null {
  try {
    const url = new URL(window.location.href);
    const v = url.searchParams.get("v");
    if (v) return v;
  } catch {
    // ignore
  }
  const link = document.querySelector<HTMLAnchorElement>(
    "ytmusic-player-bar a.ytp-title-link, ytmusic-player-bar .title a",
  );
  if (link?.href) {
    try {
      return new URL(link.href).searchParams.get("v");
    } catch {
      return null;
    }
  }
  return null;
}

function readTrackMetadata(video: HTMLVideoElement | null): YtmTrackMetadata | null {
  const ms = navigator.mediaSession?.metadata;
  let title = ms?.title?.trim() || "";
  let artist = ms?.artist?.trim() || "";
  const album = ms?.album?.trim() || null;
  const artworkUrl =
    ms?.artwork && ms.artwork.length > 0
      ? ms.artwork[ms.artwork.length - 1].src
      : null;

  // Fallback to YouTube Music player bar DOM when MediaSession hasn't updated yet
  if (!title) {
    title =
      document
        .querySelector<HTMLElement>(
          "ytmusic-player-bar .title.ytmusic-player-bar, ytmusic-player-bar yt-formatted-string.title",
        )
        ?.textContent?.trim() || "";
  }
  if (!artist) {
    const byline =
      document
        .querySelector<HTMLElement>(
          "ytmusic-player-bar .byline.ytmusic-player-bar, ytmusic-player-bar .subtitle",
        )
        ?.textContent?.trim() || "";
    artist = byline.split("•")[0]?.trim() || "";
  }

  if (!title) return null;

  const duration =
    video && Number.isFinite(video.duration) && video.duration > 0
      ? Number(video.duration.toFixed(3))
      : 0;
  const videoId = extractVideoId();
  const trackKey = `${videoId || ""}|${title.toLowerCase()}|${artist.toLowerCase()}`;

  return {
    trackKey,
    videoId,
    title,
    artist,
    album,
    duration,
    artworkUrl,
  };
}

function buildAnchor(isSeeking = false): PlaybackSyncAnchor {
  const video = getActiveVideo();
  const track = readTrackMetadata(video);
  const duration =
    video && Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : track?.duration ?? 0;
  const mediaTime =
    video && Number.isFinite(video.currentTime) ? video.currentTime : 0;

  return {
    connected: true,
    track,
    mediaTime,
    duration,
    isPlaying: Boolean(video && !video.paused && !video.ended),
    playbackRate: video?.playbackRate || 1,
    isSeeking: isSeeking || Boolean(video?.seeking),
    sentAtEpochMs: Date.now(),
  };
}

function broadcastAnchor(isSeeking = false): void {
  const anchor = buildAnchor(isSeeking);
  if (anchor.track) {
    lastTrackKey = anchor.track.trackKey;
  }
  const msg: ExtensionMessage = { type: "YTM_SYNC_ANCHOR", payload: anchor };
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {
      // Side panel closed; ignore cleanly
    });
  } catch {
    // Extension context invalidated during reload
  }
}

function bindVideoListeners(): void {
  const video = getActiveVideo();
  if (!video || video === boundVideo) return;

  if (boundVideo) {
    boundVideo.removeEventListener("play", onMediaEvent);
    boundVideo.removeEventListener("pause", onMediaEvent);
    boundVideo.removeEventListener("seeked", onSeeked);
    boundVideo.removeEventListener("seeking", onSeeking);
    boundVideo.removeEventListener("ratechange", onMediaEvent);
    boundVideo.removeEventListener("loadedmetadata", onMediaEvent);
    boundVideo.removeEventListener("durationchange", onMediaEvent);
  }

  boundVideo = video;
  video.addEventListener("play", onMediaEvent);
  video.addEventListener("pause", onMediaEvent);
  video.addEventListener("seeked", onSeeked);
  video.addEventListener("seeking", onSeeking);
  video.addEventListener("ratechange", onMediaEvent);
  video.addEventListener("loadedmetadata", onMediaEvent);
  video.addEventListener("durationchange", onMediaEvent);
  broadcastAnchor(false);
}

const onMediaEvent = () => broadcastAnchor(false);
const onSeeking = () => broadcastAnchor(true);
const onSeeked = () => broadcastAnchor(true);

function executeControl(cmd: ControlAction): void {
  const video = getActiveVideo();
  switch (cmd.action) {
    case "play_pause": {
      const btn = document.querySelector<HTMLButtonElement>(
        "ytmusic-player-bar #play-pause-button",
      );
      if (btn) {
        btn.click();
      } else if (video) {
        if (video.paused) void video.play();
        else video.pause();
      }
      break;
    }
    case "next": {
      document
        .querySelector<HTMLButtonElement>("ytmusic-player-bar .next-button")
        ?.click();
      break;
    }
    case "prev": {
      document
        .querySelector<HTMLButtonElement>("ytmusic-player-bar .previous-button")
        ?.click();
      break;
    }
    case "seek": {
      if (video && Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = Math.max(0, Math.min(video.duration, cmd.seconds));
        broadcastAnchor(true);
      }
      break;
    }
  }
}

// Listen for requests/commands from the Side Panel (relayed via background SW)
chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message?.type === "PANEL_REQUEST_STATE") {
    bindVideoListeners();
    sendResponse(buildAnchor(false));
    return true;
  }
  if (message?.type === "PANEL_CONTROL") {
    executeControl(message.payload);
    window.setTimeout(() => broadcastAnchor(false), 120);
    sendResponse({ ok: true });
    return true;
  }
  return false;
});

// Observe YouTube Music SPA changes & player-bar metadata updates
const observer = new MutationObserver(() => {
  bindVideoListeners();
  const track = readTrackMetadata(getActiveVideo());
  if (track && track.trackKey !== lastTrackKey) {
    broadcastAnchor(true);
  }
});

observer.observe(document.documentElement, {
  childList: true,
  subtree: true,
});

// Low-frequency heartbeat (1.5s) to keep Side Panel drift-free
window.setInterval(() => {
  bindVideoListeners();
  const video = getActiveVideo();
  if (video && (!video.paused || readTrackMetadata(video)?.trackKey !== lastTrackKey)) {
    broadcastAnchor(false);
  }
}, 1500);

bindVideoListeners();
