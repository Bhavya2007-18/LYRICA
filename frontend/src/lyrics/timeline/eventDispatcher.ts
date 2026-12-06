import type { CursorSnapshot } from "./timelineCursor";

export type LyricEventKind =
  | "seek"
  | "line:enter"
  | "line:exit"
  | "word:enter"
  | "syllable:enter";

export interface LyricSyncEvent {
  kind: LyricEventKind;
  time: number;
  lineIndex: number;
  wordIndex: number;
  syllableIndex: number;
  duration: number;
}

/**
 * Diffs frame-to-frame CursorSnapshots to emit clean lifecycle events.
 * On seeks (time jump > 0.25s or seeking flag), emits a single `seek` rebuild
 * event rather than replaying skipped lyric triggers.
 */
export class LyricEventDispatcher {
  private prevTime: number | null = null;
  private prevLineIdx = -1;
  private prevWordIdx = -1;
  private prevSylIdx = -1;
  private listeners = new Set<(event: LyricSyncEvent) => void>();

  subscribe(fn: (event: LyricSyncEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  reset(): void {
    this.prevTime = null;
    this.prevLineIdx = -1;
    this.prevWordIdx = -1;
    this.prevSylIdx = -1;
  }

  update(snapshot: CursorSnapshot, isSeeking = false): LyricSyncEvent[] {
    const events: LyricSyncEvent[] = [];
    const jumped =
      isSeeking ||
      this.prevTime === null ||
      Math.abs(snapshot.time - this.prevTime) > 0.28 ||
      snapshot.time < this.prevTime - 0.05;

    if (jumped) {
      events.push({
        kind: "seek",
        time: snapshot.time,
        lineIndex: snapshot.activeLineIndex,
        wordIndex: snapshot.activeWordIndex,
        syllableIndex: snapshot.activeSyllableIndex,
        duration: 0,
      });
    } else {
      if (snapshot.activeLineIndex !== this.prevLineIdx) {
        if (this.prevLineIdx >= 0) {
          events.push({
            kind: "line:exit",
            time: snapshot.time,
            lineIndex: this.prevLineIdx,
            wordIndex: -1,
            syllableIndex: -1,
            duration: 0,
          });
        }
        if (snapshot.activeLineIndex >= 0 && snapshot.activeLine) {
          events.push({
            kind: "line:enter",
            time: snapshot.time,
            lineIndex: snapshot.activeLineIndex,
            wordIndex: snapshot.activeWordIndex,
            syllableIndex: snapshot.activeSyllableIndex,
            duration: Math.max(
              0.1,
              snapshot.activeLine.end - snapshot.activeLine.start,
            ),
          });
        }
      }

      if (
        snapshot.activeWordIndex >= 0 &&
        snapshot.activeWordIndex !== this.prevWordIdx &&
        snapshot.activeWord
      ) {
        events.push({
          kind: "word:enter",
          time: snapshot.time,
          lineIndex: snapshot.activeLineIndex,
          wordIndex: snapshot.activeWordIndex,
          syllableIndex: snapshot.activeSyllableIndex,
          duration: Math.max(
            0.08,
            snapshot.activeWord.word.end - snapshot.activeWord.word.start,
          ),
        });
      }

      if (
        snapshot.activeSyllableIndex >= 0 &&
        snapshot.activeSyllableIndex !== this.prevSylIdx &&
        snapshot.activeSyllable
      ) {
        events.push({
          kind: "syllable:enter",
          time: snapshot.time,
          lineIndex: snapshot.activeLineIndex,
          wordIndex: snapshot.activeWordIndex,
          syllableIndex: snapshot.activeSyllableIndex,
          duration: Math.max(
            0.05,
            snapshot.activeSyllable.syllable.end -
              snapshot.activeSyllable.syllable.start,
          ),
        });
      }
    }

    this.prevTime = snapshot.time;
    this.prevLineIdx = snapshot.activeLineIndex;
    this.prevWordIdx = snapshot.activeWordIndex;
    this.prevSylIdx = snapshot.activeSyllableIndex;

    if (events.length > 0 && this.listeners.size > 0) {
      for (const ev of events) {
        for (const fn of this.listeners) fn(ev);
      }
    }
    return events;
  }
}
