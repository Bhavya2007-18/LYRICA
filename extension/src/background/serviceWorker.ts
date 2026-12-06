import type { ExtensionMessage } from "../shared/messages";

/**
 * Manifest V3 Service Worker — lightweight tab & message coordinator ONLY.
 * Never holds the high-frequency playback clock (MV3 workers suspend when idle).
 */

chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  }
});

async function findActiveYtmTab(): Promise<chrome.tabs.Tab | null> {
  const activeInCurrent = await chrome.tabs.query({
    active: true,
    currentWindow: true,
    url: ["https://music.youtube.com/*"],
  });
  if (activeInCurrent.length > 0) return activeInCurrent[0];

  const anyYtm = await chrome.tabs.query({
    url: ["https://music.youtube.com/*"],
  });
  if (anyYtm.length === 0) return null;
  // Prefer an audible YouTube Music tab if multiple exist
  return anyYtm.find((t) => t.audible) ?? anyYtm[0];
}

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    if (message?.type === "PANEL_REQUEST_STATE" || message?.type === "PANEL_CONTROL") {
      void (async () => {
        const tab = await findActiveYtmTab();
        if (!tab?.id) {
          sendResponse({
            connected: false,
            track: null,
            mediaTime: 0,
            duration: 0,
            isPlaying: false,
            playbackRate: 1,
            isSeeking: false,
            sentAtEpochMs: Date.now(),
          });
          return;
        }
        try {
          const resp = await chrome.tabs.sendMessage(tab.id, message);
          sendResponse(resp);
        } catch {
          sendResponse({
            connected: false,
            track: null,
            mediaTime: 0,
            duration: 0,
            isPlaying: false,
            playbackRate: 1,
            isSeeking: false,
            sentAtEpochMs: Date.now(),
          });
        }
      })();
      return true; // keep async response channel open
    }
    return false;
  },
);
