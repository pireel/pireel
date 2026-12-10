
import { type GlMixer, createGlMixer, glDirection } from '@pireel/studio-engine/transition-gl';
import { pictureDraw, transitionHandleTime, type CutTransitionEffect, type PictureRect, type ShotFilter, type TransitionDirection } from '@pireel/studio-engine/composition';
import { colorForRange } from '@pireel/studio-engine/color-luts';
import { loadLutsFor } from './color-lut-store';
import { releaseTreatStages, treatedDrawable, treatStages, type TreatStages } from './picture-effects-frame';
import { disposeSourceRig, type SourceRig, openSource, sampleAt } from './export-video-source';

export interface BakeSpec {
  cut: number;
  pre: number;
  post: number;
  effect: CutTransitionEffect;
  dir: TransitionDirection;
  fileA: File;
  aEnd: number;
  rateA?: number;
  fileB: File;
  bStart: number;
  rateB?: number;
  crop?: PictureRect;
  colorA?: ShotFilter;
  colorB?: ShotFilter;
  startA?: number;
  startB?: number;
  split?: boolean;
  compW: number;
  compH: number;
}

export interface BakedWindow {
  cut: number;
  start: number;
  fps: number;
  w: number;
  h: number;
  frames: Blob[];
}

const FRAME_BUDGET = 96;

export async function bakeTransitionWindow(spec: BakeSpec, cancelled?: () => boolean): Promise<BakedWindow | null> {
  const W = Math.max(2, Math.round(spec.compW / 2));
  const H = Math.max(2, Math.round(spec.compH / 2));
  const mixer: GlMixer | null = createGlMixer(W, H);
  if (!mixer) return null;
  const span = Math.max(1e-3, spec.pre + spec.post);
  const fps = Math.max(24, Math.min(60, FRAME_BUDGET / span));
  const n = Math.max(2, Math.round(span * fps));
  const rigs: SourceRig[] = [];
  const open = async (f: File, from: number, to: number) => {
    const r = await openSource(f, Math.max(0, from), Math.max(0, to));
    rigs.push(r);
    return r;
  };
  const stageF = new OffscreenCanvas(W, H);
  const stageT = new OffscreenCanvas(W, H);
  const out = new OffscreenCanvas(W, H);
  const octx = out.getContext('2d')!;
  const rateA = spec.rateA ?? 1;
  const rateB = spec.rateB ?? 1;
  let treatStage: TreatStages | null = null;
  try {
    const liveA = await open(spec.fileA, spec.aEnd - spec.pre * rateA, spec.aEnd);
    const ghostB = await open(spec.fileB, spec.bStart - spec.pre * rateB, spec.bStart + 0.1 * rateB);
    const ghostA = await open(spec.fileA, spec.aEnd - 0.1 * rateA, spec.aEnd + spec.post * rateA);
    const segA = { srcStart: spec.aEnd - spec.pre * rateA, srcEnd: spec.aEnd };
    const segB = { srcStart: spec.bStart, srcEnd: spec.bStart + spec.post * rateB };
    const liveB = await open(spec.fileB, spec.bStart, spec.bStart + spec.post * rateB);
    const [dx, dy] = glDirection(spec.dir);
    const frames: Blob[] = [];
    let haveF = false;
    let haveT = false;
    await loadLutsFor([spec.colorA, spec.colorB], null);
    treatStage = treatStages();
    const activeStage = treatStage;
    const drawSide = async (rig: SourceRig, srcT: number, stage: OffscreenCanvas, color?: ShotFilter, at = 0): Promise<boolean> => {
      const smp = await sampleAt(rig, srcT);
      if (!smp) return false;
      const g = stage.getContext('2d')!;
      g.clearRect(0, 0, W, H);
      const { region } = pictureDraw({ width: rig.sw, height: rig.sh }, { width: W, height: H }, spec.crop ? { crop: spec.crop } : {});
      const kx = W / region.w;
      const ky = H / region.h;
      treatedDrawable(smp, rig.sw, rig.sh, colorForRange(color, !!rig.fullRange), at, activeStage).draw(g, -region.x * kx, -region.y * ky, rig.sw * kx, rig.sh * ky);
      return true;
    };
    for (let i = 0; i < n; i++) {
      if (cancelled?.()) return null;
      const t = spec.cut - spec.pre + (i / (n - 1)) * span;
      const p = i / (n - 1);
      const pre = t < spec.cut;
      const atA = t - (spec.startA ?? 0);
      const atB = t - (spec.startB ?? spec.cut);
      haveF =
        (pre
          ? await drawSide(liveA, spec.aEnd - (spec.cut - t) * rateA, stageF, spec.colorA, atA)
          : await drawSide(ghostA, transitionHandleTime('post', segA, t - spec.cut, rateA, !!spec.split), stageF, spec.colorA, atA)) || haveF;
      haveT =
        (pre
          ? await drawSide(ghostB, transitionHandleTime('pre', segB, spec.cut - t, rateB, !!spec.split), stageT, spec.colorB, atB)
          : await drawSide(liveB, spec.bStart + (t - spec.cut) * rateB, stageT, spec.colorB, atB)) || haveT;
      if (!haveF || !haveT) return null;
      if (!mixer.render(stageF, stageT, spec.effect, p, dx, dy, `f${i}`, `t${i}`)) return null;
      octx.clearRect(0, 0, W, H);
      octx.drawImage(mixer.canvas, 0, 0);
      frames.push(await out.convertToBlob({ type: 'image/webp', quality: 0.82 }));
    }
    return { cut: spec.cut, start: spec.cut - spec.pre, fps: (n - 1) / span, w: W, h: H, frames };
  } catch {
    return null;
  } finally {
    for (const r of rigs) disposeSourceRig(r);
    mixer.dispose();
    if (treatStage) releaseTreatStages(treatStage);
    stageF.width = 0; stageF.height = 0;
    stageT.width = 0; stageT.height = 0;
    out.width = 0; out.height = 0;
  }
}

export async function decodeBake(b: BakedWindow): Promise<ImageBitmap[]> {
  return Promise.all(b.frames.map((blob) => createImageBitmap(blob)));
}
