import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  ExternalLink,
  FileText,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type {
  LyricsDocument,
  PaletteId,
  PlaybackClock,
  VisualizerPresetId,
  VisualizerSettings,
} from "@/types/contracts";
import { VirtualClock } from "@/engine/core/clock";
import { VisualizerRuntime } from "@/engine/rendering/stageRenderer";
import {
  applyPresetDefaults,
  DEFAULT_VISUALIZER_SETTINGS,
  PALETTES,
  PRESET_LIST,
} from "@/engine/scenes/presets";
import { SIGNATURE_DEMO_LYRICS } from "@/lyrics/models/sampleLyrics";
import { formatTime } from "@/lyrics/synchronization/lyricUtils";
import type {
  ControlAction,
  ExtensionMessage,
  PlaybackSyncAnchor,
  YtmTrackMetadata,
} from "../shared/messages";
import { lookupSyncedLyrics, normalizeUserLrc } from "./extensionApi";
import { YouTubeMusicClock } from "./ytmClock";

const DEFAULT_BACKEND_URL = "http://127.0.0.1:8000";

export function SidePanelApp() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<VisualizerRuntime | null>(null);
  const sliderRef = useRef<HTMLInputElement | null>(null);
  const timeRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);

  const ytmClock = useMemo(() => new YouTubeMusicClock(), []);
  const demoClock = useMemo(
    () =>
      new VirtualClock(SIGNATURE_DEMO_LYRICS.duration ?? 28, {
        loop: true,
        autoPlay: true,
      }),
    [],
  );

  const [connected, setConnected] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [track, setTrack] = useState<YtmTrackMetadata | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);

  const [lyrics, setLyrics] = useState<LyricsDocument | null>(null);
  const [lookupState, setLookupState] = useState<
    "idle" | "loading" | "ready" | "not-found" | "error"
  >("idle");
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);
  const [providerLabel, setProviderLabel] = useState<string | null>(null);

  const [backendUrl, setBackendUrl] = useState(DEFAULT_BACKEND_URL);
  const [syncOffsetMs, setSyncOffsetMs] = useState(0);
  const [settings, setSettings] = useState<VisualizerSettings>(() => ({
    ...DEFAULT_VISUALIZER_SETTINGS,
    preset: "type-garden",
  }));

  const [drawer, setDrawer] = useState<"none" | "settings" | "lrc">("none");
  const [lrcInput, setLrcInput] = useState("");
  const lastTrackKeyRef = useRef<string>("");

  // Load saved extension preferences from chrome.storage.local
  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.storage?.local) return;
    chrome.storage.local.get(
      ["lyricaBackendUrl", "lyricaSyncOffsetMs", "lyricaPreset", "lyricaPalette"],
      (data) => {
        if (typeof data.lyricaBackendUrl === "string" && data.lyricaBackendUrl) {
          setBackendUrl(data.lyricaBackendUrl);
        }
        if (typeof data.lyricaSyncOffsetMs === "number") {
          setSyncOffsetMs(data.lyricaSyncOffsetMs);
          ytmClock.setSyncOffsetMs(data.lyricaSyncOffsetMs);
        }
        if (typeof data.lyricaPreset === "string") {
          setSettings((prev) =>
            applyPresetDefaults(prev, data.lyricaPreset as VisualizerPresetId),
          );
        }
        if (typeof data.lyricaPalette === "string") {
          setSettings((prev) => ({
            ...prev,
            palette: data.lyricaPalette as PaletteId,
          }));
        }
      },
    );
  }, [ytmClock]);

  const fetchLyricsForTrack = useCallback(
    async (t: YtmTrackMetadata, url: string) => {
      setLookupState("loading");
      setLookupMessage(null);
      setProviderLabel(null);
      try {
        const res = await lookupSyncedLyrics({
          backendUrl: url,
          title: t.title,
          artist: t.artist,
          album: t.album,
          duration: t.duration,
        });
        if (res.matched && res.timeline && res.timeline.lines.length > 0) {
          setLyrics(res.timeline);
          setProviderLabel(
            `${res.provider || "provider"} · ${res.granularity || "line"}`,
          );
          setLookupState("ready");
        } else {
          setLyrics(null);
          setLookupState("not-found");
          setLookupMessage(
            res.plain_lyrics
              ? "Only unsynchronized lyrics were found. Paste timestamped .lrc lyrics below to animate in sync."
              : "No synchronized lyrics found for this song. Paste .lrc lyrics below.",
          );
        }
      } catch {
        setLyrics(null);
        setLookupState("error");
        setLookupMessage(
          `Cannot reach LYRICA backend at ${url}. Start FastAPI on port 8000 or paste .lrc lyrics manually.`,
        );
      }
    },
    [],
  );

  const applySyncAnchor = useCallback(
    (anchor: PlaybackSyncAnchor) => {
      setConnected(Boolean(anchor.connected));
      ytmClock.applyAnchor(anchor);
      setIsPlaying(Boolean(anchor.isPlaying));
      if (anchor.duration > 0) setDuration(anchor.duration);

      if (anchor.track) {
        setDemoMode(false);
        setTrack(anchor.track);
        if (anchor.track.trackKey !== lastTrackKeyRef.current) {
          lastTrackKeyRef.current = anchor.track.trackKey;
          void fetchLyricsForTrack(anchor.track, backendUrl);
        }
      }
    },
    [ytmClock, fetchLyricsForTrack, backendUrl],
  );

  // Request initial state & subscribe to live content-script sync anchors
  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;

    const requestState = () => {
      chrome.runtime.sendMessage(
        { type: "PANEL_REQUEST_STATE" } as ExtensionMessage,
        (resp: PlaybackSyncAnchor | undefined) => {
          if (chrome.runtime.lastError || !resp) return;
          applySyncAnchor(resp);
        },
      );
    };

    const onMessage = (message: ExtensionMessage) => {
      if (message?.type === "YTM_SYNC_ANCHOR") {
        applySyncAnchor(message.payload);
      }
    };

    chrome.runtime.onMessage.addListener(onMessage);
    requestState();
    const timer = window.setInterval(() => {
      if (!connected) requestState();
    }, 2500);

    return () => {
      chrome.runtime.onMessage.removeListener(onMessage);
      window.clearInterval(timer);
    };
  }, [applySyncAnchor, connected]);

  // Mount pure TypeScript VisualizerRuntime once (zero per-frame React renders)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const rt = new VisualizerRuntime(el);
    runtimeRef.current = rt;
    rt.setClock(demoMode ? demoClock : ytmClock);
    rt.setSettings(settings);
    rt.setLyrics(demoMode ? SIGNATURE_DEMO_LYRICS : lyrics);
    rt.start();

    let lastHud = 0;
    const unsub = rt.subscribeFrame((time) => {
      const now = performance.now();
      if (now - lastHud < 120) return;
      lastHud = now;
      if (sliderRef.current && !isScrubbingRef.current) {
        sliderRef.current.value = String(time);
      }
      if (timeRef.current) {
        timeRef.current.textContent = formatTime(time);
      }
    });

    return () => {
      unsub();
      rt.destroy();
      runtimeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeClock: PlaybackClock = demoMode ? demoClock : ytmClock;
  useEffect(() => {
    runtimeRef.current?.setClock(activeClock);
  }, [activeClock]);

  useEffect(() => {
    runtimeRef.current?.setSettings(settings);
  }, [settings]);

  useEffect(() => {
    runtimeRef.current?.setLyrics(demoMode ? SIGNATURE_DEMO_LYRICS : lyrics);
  }, [demoMode, lyrics]);

  const sendControl = (payload: ControlAction) => {
    if (demoMode) {
      if (payload.action === "play_pause") {
        if (demoClock.isPlaying) {
          demoClock.pause();
          setIsPlaying(false);
        } else {
          demoClock.play();
          setIsPlaying(true);
        }
      } else if (payload.action === "seek") {
        demoClock.seek(payload.seconds);
        runtimeRef.current?.renderOnce();
      }
      return;
    }
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      void chrome.runtime.sendMessage({
        type: "PANEL_CONTROL",
        payload,
      } as ExtensionMessage);
    }
  };

  const persistSetting = (key: string, value: unknown) => {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      void chrome.storage.local.set({ [key]: value });
    }
  };

  const handleApplyLrc = async () => {
    if (!lrcInput.trim()) return;
    const doc = await normalizeUserLrc(backendUrl, lrcInput, duration);
    if (doc.lines.length > 0) {
      setLyrics(doc);
      setProviderLabel(`manual · ${doc.granularity || "line"}`);
      setLookupState("ready");
      setLookupMessage(null);
      setDrawer("none");
    }
  };

  const handleExport = (fmt: "png" | "svg") => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const slug = (track?.title || "lyrica-garden")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const a = document.createElement("a");
    if (fmt === "png") {
      a.href = rt.exportGardenPng();
      a.download = `${slug}.png`;
      a.click();
    } else {
      const blob = new Blob([rt.exportGardenSvg()], {
        type: "image/svg+xml;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = `${slug}.svg`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const effectiveDuration = demoMode
    ? (SIGNATURE_DEMO_LYRICS.duration ?? 28)
    : duration;

  return (
    <div className="sp-root">
      {/* Header */}
      <header className="sp-header">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="sp-track-title" title={track?.title || "LYRICA"}>
            {demoMode
              ? "Type Garden Preview"
              : track?.title || "LYRICA Companion"}
          </div>
          <div className="sp-track-artist">
            {demoMode
              ? "Standalone Demo · Botanical Typography"
              : track?.artist || "Open music.youtube.com & play a song"}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {providerLabel && !demoMode && (
            <span className="sp-badge sp-badge--ok">{providerLabel}</span>
          )}
          <button
            type="button"
            className="sp-btn"
            onClick={() => setDrawer(drawer === "lrc" ? "none" : "lrc")}
            title="Paste or edit LRC lyrics"
            aria-label="Lyrics input"
          >
            <FileText size={13} />
          </button>
          <button
            type="button"
            className="sp-btn"
            onClick={() => setDrawer(drawer === "settings" ? "none" : "settings")}
            title="Presets & sync settings"
            aria-label="Settings"
          >
            <SlidersHorizontal size={13} />
          </button>
        </div>
      </header>

      {/* Main Type Garden Stage */}
      <main className="sp-stage-wrap">
        <div ref={stageRef} style={{ width: "100%", height: "100%" }} />

        {/* Waiting for YouTube Music */}
        {!connected && !demoMode && (
          <div className="sp-overlay-card">
            <span className="sp-badge sp-badge--crimson">YouTube Music</span>
            <h2
              style={{
                fontFamily: "var(--font-serif-display)",
                fontSize: 28,
                fontWeight: 300,
                margin: "12px 0 8px",
              }}
            >
              Play any song to grow the garden
            </h2>
            <p
              style={{
                fontSize: 12,
                color: "var(--ink-muted)",
                maxWidth: 280,
                lineHeight: 1.5,
                margin: "0 0 18px",
              }}
            >
              Open YouTube Music in Chrome and start playback. LYRICA syncs
              directly to the player timeline.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              <button
                type="button"
                className="sp-btn sp-btn--primary"
                onClick={() => {
                  if (typeof chrome !== "undefined" && chrome.tabs?.create) {
                    void chrome.tabs.create({ url: "https://music.youtube.com" });
                  }
                }}
              >
                <ExternalLink size={12} />
                Open YouTube Music
              </button>
              <button
                type="button"
                className="sp-btn"
                onClick={() => {
                  setDemoMode(true);
                  demoClock.restart();
                  demoClock.play();
                  setIsPlaying(true);
                }}
              >
                <Sparkles size={12} />
                Preview Demo
              </button>
            </div>
          </div>
        )}

        {/* Loading or Not-Found overlay for an active YouTube Music track */}
        {connected && !demoMode && track && lookupState !== "ready" && (
          <div className="sp-overlay-card">
            {lookupState === "loading" ? (
              <p style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                Matching synchronized lyrics for &ldquo;{track.title}&rdquo;...
              </p>
            ) : (
              <>
                <p
                  style={{
                    fontSize: 12,
                    color: "var(--ink-muted)",
                    maxWidth: 300,
                    lineHeight: 1.5,
                    marginBottom: 14,
                  }}
                >
                  {lookupMessage || "Play a song to load synchronized lyrics."}
                </p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="sp-btn sp-btn--primary"
                    onClick={() => setDrawer("lrc")}
                  >
                    <FileText size={12} />
                    Paste LRC
                  </button>
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() => void fetchLyricsForTrack(track, backendUrl)}
                  >
                    <RefreshCw size={12} />
                    Retry
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Settings Drawer */}
        {drawer === "settings" && (
          <div className="sp-drawer">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: "var(--font-serif-display)", fontSize: 20 }}>
                Art Direction &amp; Sync
              </span>
              <button type="button" className="sp-btn" onClick={() => setDrawer("none")}>
                <X size={13} />
              </button>
            </div>

            <div>
              <div style={{ fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: "var(--ink-muted)", marginBottom: 6 }}>
                Preset
              </div>
              <select
                className="sp-select"
                value={settings.preset}
                onChange={(e) => {
                  const id = e.target.value as VisualizerPresetId;
                  setSettings((prev) => applyPresetDefaults(prev, id));
                  persistSetting("lyricaPreset", id);
                }}
              >
                {PRESET_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div style={{ fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: "var(--ink-muted)", marginBottom: 6 }}>
                Palette
              </div>
              <select
                className="sp-select"
                value={settings.palette}
                onChange={(e) => {
                  const pal = e.target.value as PaletteId;
                  setSettings((prev) => ({ ...prev, palette: pal }));
                  persistSetting("lyricaPalette", pal);
                }}
              >
                {Object.values(PALETTES).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--ink-muted)", marginBottom: 4 }}>
                <span>Sync Calibration Offset</span>
                <span style={{ fontFamily: "monospace", color: "var(--ink-ivory)" }}>
                  {syncOffsetMs >= 0 ? "+" : ""}
                  {syncOffsetMs} ms
                </span>
              </div>
              <input
                type="range"
                min={-500}
                max={500}
                step={25}
                value={syncOffsetMs}
                className="sp-slider"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSyncOffsetMs(v);
                  ytmClock.setSyncOffsetMs(v);
                  persistSetting("lyricaSyncOffsetMs", v);
                }}
              />
            </div>

            <div>
              <div style={{ fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: "var(--ink-muted)", marginBottom: 6 }}>
                LYRICA Backend URL
              </div>
              <input
                type="url"
                className="sp-input"
                value={backendUrl}
                onChange={(e) => {
                  setBackendUrl(e.target.value);
                  persistSetting("lyricaBackendUrl", e.target.value);
                }}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button type="button" className="sp-btn" onClick={() => handleExport("png")}>
                <Download size={12} />
                Export PNG
              </button>
              <button type="button" className="sp-btn" onClick={() => handleExport("svg")}>
                <Download size={12} />
                Export SVG
              </button>
            </div>
          </div>
        )}

        {/* Manual LRC / Enhanced LRC Drawer */}
        {drawer === "lrc" && (
          <div className="sp-drawer">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: "var(--font-serif-display)", fontSize: 20 }}>
                Paste Synced LRC / ELRC
              </span>
              <button type="button" className="sp-btn" onClick={() => setDrawer("none")}>
                <X size={13} />
              </button>
            </div>
            <p style={{ fontSize: 11, color: "var(--ink-muted)", margin: 0, lineHeight: 1.5 }}>
              Supports line timestamps <code>[00:12.40]</code> and word-level
              Enhanced LRC <code>&lt;00:12.40&gt;word</code>.
            </p>
            <textarea
              className="sp-textarea"
              rows={10}
              value={lrcInput}
              onChange={(e) => setLrcInput(e.target.value)}
              placeholder="[00:10.00]<00:10.00>Crimson <00:10.80>roses <00:11.60>bloom"
            />
            <button
              type="button"
              className="sp-btn sp-btn--primary"
              onClick={() => void handleApplyLrc()}
            >
              Sync to Stage
            </button>
          </div>
        )}
      </main>

      {/* Minimal Playback Controls Footer */}
      <footer className="sp-footer">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <span
            ref={timeRef}
            style={{ width: 34, fontFamily: "monospace", fontSize: 10, color: "var(--ink-muted)" }}
          >
            0:00
          </span>
          <input
            ref={sliderRef}
            type="range"
            min={0}
            max={Math.max(1, effectiveDuration)}
            step={0.1}
            defaultValue={0}
            aria-label="Seek timeline"
            className="sp-slider"
            onMouseDown={() => {
              isScrubbingRef.current = true;
            }}
            onMouseUp={() => {
              isScrubbingRef.current = false;
            }}
            onChange={(e) =>
              sendControl({ action: "seek", seconds: Number(e.target.value) })
            }
          />
          <span
            style={{ width: 34, textAlign: "right", fontFamily: "monospace", fontSize: 10, color: "var(--ink-muted)" }}
          >
            {formatTime(effectiveDuration)}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14 }}>
          <button
            type="button"
            className="sp-btn"
            style={{ border: "none", padding: 6 }}
            onClick={() => sendControl({ action: "prev" })}
            aria-label="Previous track"
          >
            <SkipBack size={15} />
          </button>
          <button
            type="button"
            onClick={() => sendControl({ action: "play_pause" })}
            aria-label={isPlaying ? "Pause" : "Play"}
            style={{
              width: 34,
              height: 34,
              borderRadius: "9999px",
              border: "none",
              background: "var(--ink-ivory)",
              color: "#050506",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            {isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
          </button>
          <button
            type="button"
            className="sp-btn"
            style={{ border: "none", padding: 6 }}
            onClick={() => sendControl({ action: "next" })}
            aria-label="Next track"
          >
            <SkipForward size={15} />
          </button>
        </div>
      </footer>
    </div>
  );
}
