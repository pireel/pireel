export interface SpokenLineAsset {
  id: string;
  kind: 'audio';
  key?: string;
  url: string;
  mime?: string;
  label?: string | null;
  transcriptText?: string;
  durationSec: number;
  transcript?: { start: number; end: number; text: string }[];
}

export type SpokenLine =
  | { n: number; status: 'done'; asset: SpokenLineAsset; reused?: boolean }
  | { n: number; status: 'failed'; error: string; detail?: string }
  | { n: number; status: 'pending' };

const round = (value: number) => Math.round(value * 100) / 100;

export function speechLinesReceipt(lines: readonly SpokenLine[], credits: number, registered: boolean) {
  const done = lines.filter((line): line is Extract<SpokenLine, { status: 'done' }> => line.status === 'done');
  const failed = lines.filter((line): line is Extract<SpokenLine, { status: 'failed' }> => line.status === 'failed');
  const pending = lines.filter((line) => line.status === 'pending').map((line) => line.n);
  const next = [
    pending.length ? `Lines ${pending.join(', ')} are not spoken yet: call again with the same lines; spoken lines are reused and not charged again.` : '',
    failed.length ? 'Failed lines were not charged; fix what their error names before trying them again.' : '',
    registered
      ? 'Every spoken line is already in this project\'s media as its own audio asset with its words\' timing: place them in one add_clips call (role narration, startFrame where each line belongs); durationSec is measured.'
      : 'Each url is the spoken line as an MP3; durationSec is measured.',
  ].filter(Boolean).join(' ');
  return {
    ok: true as const,
    summary: `Spoke ${done.length} of ${lines.length} lines${failed.length ? `, ${failed.length} failed` : ''}${pending.length ? `, ${pending.length} still to speak` : ''}`,
    data: {
      lines: lines.map((line) => line.status === 'done'
        ? { n: line.n, assetId: line.asset.id, durationSec: round(line.asset.durationSec), ...(registered ? {} : { url: line.asset.url }), ...(line.reused ? { reused: true } : {}) }
        : line.status === 'failed' ? { n: line.n, error: line.error, ...(line.detail ? { detail: line.detail } : {}) } : { n: line.n, status: 'pending' }),
      credits,
      next,
    },
  };
}
