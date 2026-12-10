
export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

const stampMs = (ms: number): string => {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

export function toSrt(cues: readonly SubtitleCue[]): string {
  return cues
    .flatMap((cue) => {
      if (!Number.isFinite(cue.startSec) || !Number.isFinite(cue.endSec)) return [];
      const text = cue.text.trim().replace(/\r\n?/g, '\n').replace(/\n{2,}/g, '\n');
      if (!text) return [];
      const startMs = Math.max(0, Math.round(cue.startSec * 1000));
      const endMs = Math.max(0, Math.round(cue.endSec * 1000));
      if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs) return [];
      return [{ startSec: cue.startSec, startMs, endMs, text }];
    })
    .sort((left, right) => left.startSec - right.startSec || left.startMs - right.startMs)
    .map((cue, index) => `${index + 1}\n${stampMs(cue.startMs)} --> ${stampMs(cue.endMs)}\n${cue.text}\n`)
    .join('\n');
}
