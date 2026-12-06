"""Lyric timeline exporters: JSON, LRC, Enhanced LRC (word), SRT, VTT, and ASS (\\k syllable karaoke)."""

from __future__ import annotations

from app.schemas.lyrics import LyricsDocument


def _lrc_ts(seconds: float) -> str:
    mins = int(seconds // 60)
    secs = seconds % 60
    return f"{mins:02d}:{secs:05.2f}"


def _srt_ts(seconds: float) -> str:
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    ms = int(round((seconds - int(seconds)) * 1000))
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def _vtt_ts(seconds: float) -> str:
    return _srt_ts(seconds).replace(",", ".")


def _ass_ts(seconds: float) -> str:
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    cs = int(round((seconds - int(seconds)) * 100)) % 100
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def export_timeline(doc: LyricsDocument, fmt: str) -> tuple[str, str, str]:
    """Return (content, media_type, file_extension)."""
    f = fmt.lower().strip()
    if f == "json":
        return doc.model_dump_json(indent=2), "application/json", "json"

    if f == "lrc":
        rows = [f"[{_lrc_ts(line.start)}]{line.text}" for line in doc.lines]
        return "\n".join(rows) + "\n", "text/plain; charset=utf-8", "lrc"

    if f == "elrc":
        rows: list[str] = []
        for line in doc.lines:
            if line.words:
                joined = " ".join(f"<{_lrc_ts(w.start)}>{w.text}" for w in line.words)
                rows.append(f"[{_lrc_ts(line.start)}]{joined}")
            else:
                rows.append(f"[{_lrc_ts(line.start)}]{line.text}")
        return "\n".join(rows) + "\n", "text/plain; charset=utf-8", "lrc"

    if f == "srt":
        blocks = [
            f"{idx}\n{_srt_ts(line.start)} --> {_srt_ts(line.end)}\n{line.text}\n"
            for idx, line in enumerate(doc.lines, start=1)
        ]
        return "\n".join(blocks), "application/x-subrip; charset=utf-8", "srt"

    if f == "vtt":
        blocks = ["WEBVTT\n"]
        for line in doc.lines:
            blocks.append(f"{_vtt_ts(line.start)} --> {_vtt_ts(line.end)}\n{line.text}\n")
        return "\n".join(blocks), "text/vtt; charset=utf-8", "vtt"

    if f == "ass":
        header = (
            "[Script Info]\n"
            "ScriptType: v4.00+\n"
            "PlayResX: 1920\n"
            "PlayResY: 1080\n\n"
            "[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
            "Style: Default,Cormorant Garamond,72,&H00E6EFF4,&H00351EDC,&H00060505,&H64000000,0,0,0,0,100,100,0,0,1,2,0,2,40,40,60,1\n\n"
            "[Events]\n"
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
        )
        events: list[str] = []
        for line in doc.lines:
            if line.words:
                parts: list[str] = []
                for w_i, w in enumerate(line.words):
                    if w.syllables:
                        for s_i, s in enumerate(w.syllables):
                            cs = max(1, int(round((s.end - s.start) * 100)))
                            suffix = " " if (s_i == len(w.syllables) - 1 and w_i < len(line.words) - 1) else ""
                            parts.append(f"{{\\k{cs}}}{s.text}{suffix}")
                    else:
                        cs = max(1, int(round((w.end - w.start) * 100)))
                        suffix = " " if w_i < len(line.words) - 1 else ""
                        parts.append(f"{{\\k{cs}}}{w.text}{suffix}")
                text_field = "".join(parts)
            else:
                text_field = line.text
            events.append(
                f"Dialogue: 0,{_ass_ts(line.start)},{_ass_ts(line.end)},Default,,0,0,0,,{text_field}"
            )
        return header + "\n".join(events) + "\n", "text/plain; charset=utf-8", "ass"

    raise ValueError(f"Unsupported export format '{fmt}'. Choose json, lrc, elrc, srt, vtt, or ass.")
