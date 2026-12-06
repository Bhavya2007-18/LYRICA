"""Language-aware syllabifiers (English, Hindi Devanagari, Romanized Hindi).

Used by Stage F to split words into phonetic/akshara syllables before mapping
onto aligned character boundaries (never blindly dividing duration equally).
"""

from __future__ import annotations

import re
from typing import Protocol


class Syllabifier(Protocol):
    def syllabify(self, word: str, language: str | None = None) -> list[str]: ...


_DEVA_RE = re.compile(r"[\u0900-\u097F]")
_LATN_RE = re.compile(r"[A-Za-z]")
_PUNCT_STRIP_RE = re.compile(r"^[^\w\u0900-\u097F]+|[^\w\u0900-\u097F]+$")

# Curated common English lyric words with irregular syllable splits
_EN_OVERRIDES: dict[str, list[str]] = {
    "fire": ["fi", "re"],
    "flower": ["flow", "er"],
    "forever": ["for", "ev", "er"],
    "every": ["ev", "ery"],
    "beautiful": ["beau", "ti", "ful"],
    "silence": ["si", "lence"],
    "midnight": ["mid", "night"],
    "tonight": ["to", "night"],
    "without": ["with", "out"],
    "shadow": ["sha", "dow"],
    "shadows": ["sha", "dows"],
    "heaven": ["hea", "ven"],
    "whisper": ["whis", "per"],
    "someone": ["some", "one"],
    "nothing": ["noth", "ing"],
    "morning": ["morn", "ing"],
    "falling": ["fall", "ing"],
    "crimson": ["crim", "son"],
    "obsidian": ["ob", "sid", "i", "an"],
    "memories": ["mem", "o", "ries"],
    "melody": ["mel", "o", "dy"],
    "rhythm": ["rhy", "thm"],
    "broken": ["bro", "ken"],
    "goodbye": ["good", "bye"],
    "paradise": ["par", "a", "dise"],
    "breathe": ["breathe"],
    "through": ["through"],
    "roses": ["ro", "ses"],
    "petals": ["pet", "als"],
    "syllable": ["syl", "la", "ble"],
    "syllables": ["syl", "la", "bles"],
}

_EN_VOWELS = set("aeiouy")
_ONSET_CLUSTERS = frozenset(
    {
        "bl", "br", "ch", "cl", "cr", "dr", "fl", "fr", "gh", "gl", "gr",
        "ph", "pl", "pr", "sc", "sh", "sk", "sl", "sm", "sn", "sp", "st",
        "sw", "th", "tr", "tw", "wh", "wr", "str", "spl", "spr", "thr", "shr",
    }
)

# Devanagari Unicode ranges
_DEVA_VIRAMA = "\u094d"
_DEVA_NUKTA = "\u093c"
_DEVA_MODIFIERS = set("\u0901\u0902\u0903\u093a\u093b\u093e\u093f\u0940\u0941\u0942\u0943\u0944\u0945\u0946\u0947\u0948\u0949\u094a\u094b\u094c\u094e\u094f\u0951\u0952")
_DEVA_INDEP_VOWELS = set(chr(c) for c in range(0x0904, 0x0915))
_DEVA_CONSONANTS = set(chr(c) for c in range(0x0915, 0x093A)) | set(chr(c) for c in range(0x0958, 0x0960))


def detect_script(text: str) -> str:
    has_deva = bool(_DEVA_RE.search(text))
    has_latn = bool(_LATN_RE.search(text))
    if has_deva and has_latn:
        return "Deva+Latn"
    if has_deva:
        return "Deva"
    return "Latn"


def syllabify_english(word: str) -> list[str]:
    """Phonetic onset-nucleus-coda syllabifier for English words."""
    raw = word.strip()
    if not raw:
        return []

    core = _PUNCT_STRIP_RE.sub("", raw)
    if not core:
        return [raw]

    lead_len = raw.find(core)
    lead = raw[:lead_len]
    trail = raw[lead_len + len(core) :]
    low = core.lower()

    if low in _EN_OVERRIDES:
        parts = _preserve_case(core, _EN_OVERRIDES[low])
        parts[0] = lead + parts[0]
        parts[-1] = parts[-1] + trail
        return parts

    if len(core) <= 3 or not any(ch in _EN_VOWELS for ch in low):
        return [raw]

    # Locate contiguous vowel nuclei (treating trailing silent 'e' carefully)
    nuclei: list[tuple[int, int]] = []
    i = 0
    n = len(low)
    while i < n:
        if low[i] in _EN_VOWELS:
            j = i + 1
            # Keep diphthong/digraph pairs together; split clear hiatus (e.g. 'ia', 'eo', 'io')
            while j < n and low[j] in _EN_VOWELS:
                pair = low[j - 1 : j + 1]
                if pair in ("ia", "io", "eo", "ua", "uo", "iu"):
                    break
                j += 1
            nuclei.append((i, j))
            i = j
        else:
            i += 1

    # Drop trailing silent 'e' if there is an earlier vowel (unless '-le' after consonant)
    if len(nuclei) > 1:
        last_s, last_e = nuclei[-1]
        if last_e == n and low[last_s:last_e] == "e":
            is_consonant_le = last_s >= 2 and low[last_s - 1] == "l" and low[last_s - 2] not in _EN_VOWELS
            if not is_consonant_le:
                nuclei.pop()

    if len(nuclei) <= 1:
        return [raw]

    # Split consonant spans between consecutive vowel nuclei using maximal onset principle
    splits: list[int] = [0]
    for (s1, e1), (s2, e2) in zip(nuclei, nuclei[1:]):
        gap = low[e1:s2]
        if len(gap) == 0:
            splits.append(s2)
        elif len(gap) == 1:
            splits.append(e1)
        else:
            # Find longest valid English onset at end of consonant cluster
            cut = s2 - 1
            for onset_len in (3, 2):
                if len(gap) >= onset_len and gap[-onset_len:] in _ONSET_CLUSTERS:
                    cut = s2 - onset_len
                    break
            splits.append(max(e1, cut))
    splits.append(n)

    parts = [core[a:b] for a, b in zip(splits, splits[1:]) if b > a]
    if not parts:
        return [raw]
    parts[0] = lead + parts[0]
    parts[-1] = parts[-1] + trail
    return parts


def syllabify_hindi_devanagari(word: str) -> list[str]:
    """Akshara syllabifier for Devanagari Hindi respecting virama, matras, and nukta."""
    raw = word.strip()
    if not raw:
        return []

    units: list[str] = []
    i = 0
    n = len(raw)
    while i < n:
        ch = raw[i]
        buf = ch
        i += 1
        # Attach nukta + conjuncts via virama + trailing vowel matras/modifiers
        while i < n:
            nxt = raw[i]
            if nxt == _DEVA_NUKTA or nxt in _DEVA_MODIFIERS:
                buf += nxt
                i += 1
            elif nxt == _DEVA_VIRAMA:
                buf += nxt
                i += 1
                if i < n and raw[i] in _DEVA_CONSONANTS:
                    buf += raw[i]
                    i += 1
            else:
                break
        units.append(buf)

    # Merge final bare consonant (inherent schwa deletion in Hindi) onto preceding syllable
    if len(units) >= 2:
        last = units[-1]
        has_explicit_vowel = any(c in _DEVA_MODIFIERS or c in _DEVA_INDEP_VOWELS for c in last)
        if not has_explicit_vowel and any(c in _DEVA_CONSONANTS for c in last):
            units[-2] = units[-2] + units[-1]
            units.pop()

    return [u for u in units if u]


def syllabify_romanized_hindi(word: str) -> list[str]:
    """Vowel-nucleus syllabifier tuned for Hinglish / Romanized Hindi lyrics."""
    raw = word.strip()
    if not raw or len(raw) <= 3:
        return [raw] if raw else []

    core = _PUNCT_STRIP_RE.sub("", raw)
    if not core:
        return [raw]

    lead_len = raw.find(core)
    lead = raw[:lead_len]
    trail = raw[lead_len + len(core) :]
    low = core.lower()

    # Digraph vowels common in Romanized Hindi (aa, ee, oo, ai, au, ei)
    nuclei: list[tuple[int, int]] = []
    i = 0
    n = len(low)
    while i < n:
        if low[i] in "aeiou":
            j = i + 1
            if j < n and low[i : i + 2] in ("aa", "ee", "oo", "ai", "au", "ei", "ou"):
                j += 1
            nuclei.append((i, j))
            i = j
        else:
            i += 1

    if len(nuclei) <= 1:
        return [raw]

    aspirated = frozenset({"kh", "gh", "ch", "jh", "th", "dh", "ph", "bh", "sh"})
    splits = [0]
    for (_, e1), (s2, _) in zip(nuclei, nuclei[1:]):
        gap = low[e1:s2]
        if len(gap) <= 1:
            splits.append(e1)
        elif len(gap) == 2 and gap in aspirated:
            splits.append(e1)
        elif len(gap) >= 2 and gap[-2:] in aspirated:
            splits.append(s2 - 2)
        else:
            splits.append(s2 - 1)
    splits.append(n)

    parts = [core[a:b] for a, b in zip(splits, splits[1:]) if b > a]
    if not parts:
        return [raw]
    parts[0] = lead + parts[0]
    parts[-1] = parts[-1] + trail
    return parts


def _preserve_case(original: str, lower_parts: list[str]) -> list[str]:
    res: list[str] = []
    cursor = 0
    for part in lower_parts:
        length = len(part)
        res.append(original[cursor : cursor + length] or part)
        cursor += length
    return res


class DefaultSyllabifier:
    def syllabify(self, word: str, language: str | None = None) -> list[str]:
        if not word.strip():
            return []
        script = detect_script(word)
        if "Deva" in script:
            return syllabify_hindi_devanagari(word)
        if language and language.lower().startswith(("hi", "ur")):
            return syllabify_romanized_hindi(word)
        return syllabify_english(word)
