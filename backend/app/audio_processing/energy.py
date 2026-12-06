"""Pure-stdlib 10ms RMS energy envelope, vocal-activity gating, and WAV window slicing.

Replaces speech-only Silero VAD for singing tracks and provides sustained-note
tail detection for syllable refinement (Stage A & Stage F).
"""

from __future__ import annotations

import math
import struct
import wave
from dataclasses import dataclass
from pathlib import Path

from app.schemas.lyrics import SongSection


@dataclass(frozen=True)
class EnergyEnvelope:
    hop_seconds: float
    duration_seconds: float
    rms_values: tuple[float, ...]  # normalized 0..1

    def energy_at(self, t: float) -> float:
        if not self.rms_values or t < 0.0:
            return 0.0
        idx = int(t / self.hop_seconds)
        if idx >= len(self.rms_values):
            return 0.0
        return self.rms_values[idx]

    def mean_energy(self, start: float, end: float) -> float:
        if not self.rms_values or end <= start:
            return 0.0
        i0 = max(0, int(start / self.hop_seconds))
        i1 = min(len(self.rms_values), max(i0 + 1, int(math.ceil(end / self.hop_seconds))))
        sl = self.rms_values[i0:i1]
        return sum(sl) / len(sl) if sl else 0.0


def compute_energy_envelope(
    wav_path: Path,
    *,
    hop_seconds: float = 0.01,
) -> EnergyEnvelope:
    """Compute a normalized 10ms-hop RMS energy envelope from a 16-bit PCM WAV file."""
    with wave.open(str(wav_path), "rb") as wf:
        sample_rate = wf.getframerate()
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        total_frames = wf.getnframes()

        if sampwidth != 2 or total_frames == 0 or sample_rate <= 0:
            return EnergyEnvelope(hop_seconds=hop_seconds, duration_seconds=0.0, rms_values=())

        hop_frames = max(1, int(sample_rate * hop_seconds))
        raw_rms: list[float] = []
        while True:
            frames = wf.readframes(hop_frames)
            if not frames:
                break
            sample_count = len(frames) // 2
            if sample_count == 0:
                break
            samples = struct.unpack(f"<{sample_count}h", frames)
            if channels > 1:
                # Average channels per frame
                sq = 0.0
                n = sample_count // channels
                for i in range(0, n * channels, channels):
                    mono = sum(samples[i : i + channels]) / (channels * 32768.0)
                    sq += mono * mono
                rms = math.sqrt(sq / max(1, n))
            else:
                sq = sum((s / 32768.0) ** 2 for s in samples)
                rms = math.sqrt(sq / sample_count)
            raw_rms.append(rms)

    peak = max(raw_rms) if raw_rms else 0.0
    norm = tuple(round(v / peak, 4) if peak > 1e-6 else 0.0 for v in raw_rms)
    duration = total_frames / sample_rate
    return EnergyEnvelope(
        hop_seconds=hop_seconds,
        duration_seconds=round(duration, 4),
        rms_values=norm,
    )


def detect_sections(
    envelope: EnergyEnvelope,
    lyric_spans: list[tuple[float, float]],
    *,
    silence_threshold: float = 0.06,
    min_section_seconds: float = 2.0,
) -> list[SongSection]:
    """Identify instrumental, silence, intro, and outro sections around lyric spans."""
    dur = envelope.duration_seconds
    if dur <= 0.0:
        return []

    sections: list[SongSection] = []
    ordered = sorted((max(0.0, s), min(dur, e)) for s, e in lyric_spans if e > s)

    if not ordered:
        mean_e = envelope.mean_energy(0.0, dur)
        kind = "silence" if mean_e < silence_threshold else "instrumental"
        return [SongSection(kind=kind, start=0.0, end=round(dur, 4))]

    # Intro gap
    if ordered[0][0] >= min_section_seconds:
        mean_e = envelope.mean_energy(0.0, ordered[0][0])
        kind = "silence" if mean_e < silence_threshold else "intro"
        sections.append(SongSection(kind=kind, start=0.0, end=round(ordered[0][0], 4)))

    # Mid-song gaps
    for (_, prev_end), (next_start, _) in zip(ordered, ordered[1:]):
        if next_start - prev_end >= min_section_seconds:
            mean_e = envelope.mean_energy(prev_end, next_start)
            kind = "silence" if mean_e < silence_threshold else "instrumental"
            sections.append(
                SongSection(
                    kind=kind,
                    start=round(prev_end, 4),
                    end=round(next_start, 4),
                )
            )

    # Outro gap
    if dur - ordered[-1][1] >= min_section_seconds:
        mean_e = envelope.mean_energy(ordered[-1][1], dur)
        kind = "silence" if mean_e < silence_threshold else "outro"
        sections.append(SongSection(kind=kind, start=round(ordered[-1][1], 4), end=round(dur, 4)))

    return sections


def extend_sustained_end(
    envelope: EnergyEnvelope | None,
    start: float,
    end: float,
    next_onset: float | None,
    *,
    min_gap_for_sustain: float = 0.25,
    max_extension_seconds: float = 2.5,
    sustain_ratio: float = 0.35,
) -> tuple[float, bool]:
    """Extend a syllable/word end when vocal energy remains sustained into a gap."""
    if envelope is None or not envelope.rms_values:
        return end, (end - start) >= 0.45

    ceiling = envelope.duration_seconds
    if next_onset is not None:
        ceiling = min(ceiling, max(end, next_onset - 0.04))

    if ceiling - end < min_gap_for_sustain:
        return end, (end - start) >= 0.45

    body_energy = envelope.mean_energy(start, max(start + 0.05, end))
    if body_energy < 0.08:
        return end, (end - start) >= 0.45

    floor_energy = body_energy * sustain_ratio
    max_t = min(ceiling, end + max_extension_seconds)
    cursor = end
    step = max(0.02, envelope.hop_seconds * 2)
    low_streak = 0

    while cursor + step <= max_t:
        e = envelope.mean_energy(cursor, cursor + step)
        if e >= floor_energy:
            cursor += step
            low_streak = 0
        else:
            low_streak += 1
            if low_streak >= 3:
                break
            cursor += step

    extended = round(max(end, cursor - low_streak * step), 4)
    is_sustained = (extended - start) >= 0.48 or (extended - end) >= 0.22
    return extended, is_sustained


def slice_wav_window(
    source_wav: Path,
    dest_wav: Path,
    start_seconds: float,
    end_seconds: float,
) -> tuple[Path, float]:
    """Extract a PCM WAV slice [start, end] cleanly; returns (dest_wav, actual_start)."""
    with wave.open(str(source_wav), "rb") as src:
        params = src.getparams()
        sr = params.framerate
        total = params.nframes
        start_frame = max(0, min(total, int(start_seconds * sr)))
        end_frame = max(start_frame, min(total, int(end_seconds * sr)))
        src.setpos(start_frame)
        data = src.readframes(end_frame - start_frame)

    dest_wav.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dest_wav), "wb") as dst:
        dst.setparams(params)
        dst.writeframes(data)

    return dest_wav, round(start_frame / max(1, sr), 4)
