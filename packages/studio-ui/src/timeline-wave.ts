
import { fadeShape } from '@pireel/studio-engine/composition';

export const WAVE_FLOOR_DB = -50;
const WAVE_BAR_PX = 1;
const WAVE_MAX_BARS = 2400;

export function waveBars(
  peaks: Float32Array,
  from: number,
  to: number,
  widthPx: number,
  heightPx: number,
  shiftDb: number,
  envelopeAt?: (frac: number) => number,
  maxBars = WAVE_MAX_BARS,
): string {
  const a = Math.max(0, Math.min(peaks.length - 1, from));
  const b = Math.max(a + 1, Math.min(peaks.length, to));
  const cols = Math.max(1, Math.min(maxBars, Math.round(widthPx / WAVE_BAR_PX)));
  const barW = widthPx / cols;
  const step = (b - a) / cols;
  const parts: string[] = [];
  for (let i = 0; i < cols; i++) {
    const s0 = a + Math.floor(i * step);
    const s1 = Math.max(s0 + 1, a + Math.floor((i + 1) * step));
    let peak = 0;
    for (let j = s0; j < s1 && j < peaks.length; j++) if (peaks[j]! > peak) peak = peaks[j]!;
    const db = peak > 0 ? 20 * Math.log10(peak) + shiftDb : WAVE_FLOOR_DB;
    const frac = Math.max(0, Math.min(1, (db - WAVE_FLOOR_DB) / -WAVE_FLOOR_DB));
    const h = Math.max(0.7, frac * (heightPx - 1)) * (envelopeAt ? envelopeAt((i + 0.5) / cols) : 1);
    if (h <= 0.05) continue;
    const x = i * barW;
    parts.push(`M${x.toFixed(2)},${heightPx}h${barW.toFixed(2)}v${-h.toFixed(1)}h${(-barW).toFixed(2)}Z`);
  }
  return parts.join('');
}

export function fadeBodyPath(widthPx: number, H: number, fadeInSec: number, fadeOutSec: number, spanSec: number): string {
  const STEPS = 12;
  const pts: string[] = [`0,${H}`];
  const ramp = (fromX: number, toX: number, rising: boolean) => {
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS;
      const px = fromX + (toX - fromX) * t;
      const f = rising ? fadeShape(t) : fadeShape(1 - t);
      pts.push(`${px.toFixed(2)},${(H - f * H).toFixed(2)}`);
    }
  };
  const fi = fadeInSec > 0 ? (fadeInSec / Math.max(0.05, spanSec)) * widthPx : 0;
  const fo = fadeOutSec > 0 ? (fadeOutSec / Math.max(0.05, spanSec)) * widthPx : 0;
  if (fi > 0) ramp(0, Math.min(widthPx, fi), true);
  else pts.push(`0,0`);
  pts.push(`${Math.max(0, widthPx - fo).toFixed(2)},0`);
  if (fo > 0) ramp(Math.max(0, widthPx - fo), widthPx, false);
  else pts.push(`${widthPx.toFixed(2)},0`);
  pts.push(`${widthPx.toFixed(2)},${H}`);
  return `M${pts.join('L')}Z`;
}

