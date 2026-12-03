"use client";

import { ShieldCheck, X } from "lucide-react";

interface ConsentModalProps {
  open: boolean;
  trackTitle: string;
  retentionSeconds: number;
  backendReachable: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConsentModal({
  open,
  trackTitle,
  retentionSeconds,
  backendReachable,
  onConfirm,
  onCancel,
}: ConsentModalProps) {
  if (!open) return null;

  const retentionMinutes = Math.max(1, Math.round(retentionSeconds / 60));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050506]/85 p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
    >
      <div className="w-full max-w-lg border border-[rgba(244,239,230,0.18)] bg-[#0c0d10] p-8 text-[#f4efe6]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-[#1d63ff]" />
            <span className="text-[11px] uppercase tracking-[0.22em] text-[#9e988f]">
              Audio Processing Disclosure
            </span>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-[#9e988f] transition-colors hover:text-[#f4efe6]"
            aria-label="Close disclosure"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2
          id="consent-title"
          className="font-editorial mt-5 text-3xl font-light tracking-wide text-[#f4efe6]"
        >
          Send &ldquo;{trackTitle}&rdquo; for lyric transcription?
        </h2>

        <div className="mt-5 space-y-3 text-sm leading-relaxed text-[#9e988f]">
          <p>
            Audio playback stays local in your browser. To generate word-level
            timestamps automatically, this file is uploaded to the LYRICA
            transcription backend.
          </p>
          <ul className="space-y-2 border-l border-[rgba(244,239,230,0.14)] pl-4 text-xs">
            <li>
              <strong className="text-[#f4efe6]">Processing:</strong> FFmpeg
              normalization, speech/singing transcription, and word alignment.
            </li>
            <li>
              <strong className="text-[#f4efe6]">Retention:</strong> Uploaded
              audio is deleted automatically right after processing finishes
              (job data expires within {retentionMinutes} minutes).
            </li>
            <li>
              <strong className="text-[#f4efe6]">Control:</strong> You can
              delete any job immediately or enter/import lyrics manually without
              uploading audio.
            </li>
          </ul>
          {!backendReachable && (
            <p className="border border-[#dc1e35]/40 bg-[#dc1e35]/10 px-3 py-2 text-xs text-[#ffb4be]">
              Backend service is currently unreachable at the configured API
              URL. Start the FastAPI server or use manual/LRC lyrics entry.
            </p>
          )}
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="border border-[rgba(244,239,230,0.18)] px-5 py-2.5 text-xs uppercase tracking-[0.18em] text-[#9e988f] transition-colors hover:border-[#f4efe6] hover:text-[#f4efe6]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="bg-[#dc1e35] px-6 py-2.5 text-xs uppercase tracking-[0.18em] text-[#f4efe6] transition-colors hover:bg-[#ff2e47]"
          >
            Upload &amp; Transcribe
          </button>
        </div>
      </div>
    </div>
  );
}
