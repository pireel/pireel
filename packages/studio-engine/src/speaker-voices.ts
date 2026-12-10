import type { AsrSegment } from '@pireel/studio-engine/build-blocks';

export const VOICE_SAMPLE_MIN_SEC = 10;
export const VOICE_SAMPLE_MAX_SEC = 300;
const VOICE_GAP_SEC = 1.5;
const round = (value: number) => Math.round(value * 100) / 100;

type SpokenRow = Pick<AsrSegment, 'start' | 'end' | 'text' | 'speaker'>;

export const speakerOf = (segment: Pick<AsrSegment, 'speaker'>): string | null =>
  segment.speaker != null && String(segment.speaker).trim() ? String(segment.speaker).trim() : null;

export function speakerVoiceRange(transcript: readonly SpokenRow[], speaker: string | null): [number, number] | undefined {
  let best: [number, number] | undefined;
  let run: [number, number] | undefined;
  for (const segment of [...transcript].filter((row) => row.text?.trim()).sort((a, b) => a.start - b.start)) {
    if (speakerOf(segment) !== speaker) {
      run = undefined;
      continue;
    }
    if (run && segment.start - run[1] <= VOICE_GAP_SEC && segment.end - run[0] <= VOICE_SAMPLE_MAX_SEC) run[1] = Math.max(run[1], segment.end);
    else run = [segment.start, Math.min(segment.end, segment.start + VOICE_SAMPLE_MAX_SEC)];
    if (!best || run[1] - run[0] > best[1] - best[0]) best = [run[0], run[1]];
  }
  return best && best[1] - best[0] >= VOICE_SAMPLE_MIN_SEC ? [round(best[0]), round(best[1])] : undefined;
}

export function transcriptSpeakers(transcript: readonly SpokenRow[]): { speaker: string | null; voiceRange?: [number, number] }[] {
  const seen: (string | null)[] = [];
  for (const segment of transcript) if (segment.text?.trim() && !seen.includes(speakerOf(segment))) seen.push(speakerOf(segment));
  return seen.map((speaker) => {
    const voiceRange = speakerVoiceRange(transcript, speaker);
    return { speaker, ...(voiceRange ? { voiceRange } : {}) };
  });
}
