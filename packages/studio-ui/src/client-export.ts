
import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  CanvasSource,
  Input,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  WebMOutputFormat,
} from 'mediabunny';
import {
  type AudioClip,
  type Composition,
  type CompositionVisualLayer,
  type PictureDrawResult,
  type PictureRect,
  type PictureSize,
  type ShotFilter,
  type SupplementalVisualMediaClip,
  type TransitionDirection,
  type VideoShotTimelinePlacement,
  assembleHtml,
  audioClipDefaults,
  audioClipWindow,
  transitionWindows,
  transitionHandleTime,
  isSourceSplit,
  displayTextLocalFontFamily,
  localImageLocator,
  localImageLocatorSigs,
  parseLocalImageLocator,
  shotGain,
  shotsContiguous,
  pictureDraw,
  totalDuration,
  validateComposition,
  videoTrackShots,
  videoShotTimelineSpans,
} from '@pireel/studio-engine/composition';
import { lookFontIds } from '@pireel/studio-engine/look';
import { captionTemplateFontIds } from '@pireel/studio-engine/caption-template';
import { BACKDROP_DIM, backdropBlurPx, backdropSampleSize } from '@pireel/studio-engine/source-framing';
import { decodeAudioFile } from './audio-decode';
import { LoudnessMeter, loudnessGainDb } from '@pireel/studio-engine/loudness-lufs';
import {
  buildScopedEnvelope,
  sampleScopedEnvelope,
  type MixTone,
  mixAudioTrack,
} from './export-audio-mix';
import { envelopeAt, mixSegsOf, type ExportMixPlan, type PlanClip, type PlanSeg, type SegEnvelope } from './audio-mix-plan';
import { type MaskedAudioRange } from '@pireel/studio-engine/word-masks';
import {
  activeVisualMedia,
  prepareVisualPersonMattes,
  prepareVisualPortraits,
  gradeVisualVideos,
  disposeVisualImageBitmaps,
  clipToWindow,
  drawSupplementalVisualMedia,
  regionPlacement,
  loadExportVideoFile,
  loadVisualImageBitmaps,
  releaseExportVisualScratch,
  type SampledVisualVideo,
} from './export-visual-media';
import { disposeSourceRig, openSource, sampleAt, type SourceRig } from './export-video-source';
import { exportAudioPacketLimit, exportVideoPacketLimit, openExportFileSink, type ExportFileSink } from './export-file-sink';
import { nativeSoundWriter } from './export-native';
import type { NativeExportDone, NativeExportFormat, NativeExportJob, ProresProfile } from '@pireel/studio-engine/providers';
import { createGlMixer, glDirection } from '@pireel/studio-engine/transition-gl';
import { injectPreviewRuntime } from './sample-composition';
import { materializeRemoteMedia } from './remote-media';
import { buildInlineFonts, documentGeneratesText, fontRequestsIn, fontRulesFor, fontWarmups, type InlineFontRule } from './export-fonts';
import { userFontIdOf, webFontIdOf } from '@pireel/studio-engine/font-library';
import { googleFontRowOf } from '@pireel/studio-engine/google-fonts';
import { componentPropsFontIds } from '@pireel/studio-engine/component-props';
import { t } from './i18n';
import {
  browserOverlayElements,
  browserVisualLayerPlan,
  eachVisualLayer,
  overlayRootOpenTag,
  serializeVisibleOverlayElements,
} from './browser-visual-layer-plan';
import { fingerprintReviewPixels, type ReviewFrameFingerprint } from './review-similarity';
import { segmentSourceRate, segmentSourceTimeAt } from './video-segment-time';
import { loadLocalVideo } from './local-media';
import { loadLutsFor, releaseColorNode, type Drawable } from './color-lut-store';
import { releasePictureEffectNode, releaseTreatStages, treatedDrawable, treatStages, type TreatStages } from './picture-effects-frame';
import { portraitDrawable, portraitKey, releasePortraitNode } from './portrait-frame';
import { colorIsNeutral } from '@pireel/studio-engine/color-grade';
import { colorForRange } from '@pireel/studio-engine/color-luts';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';

export interface ExportRenderOpts {
  res: number;
  fps: number;
  format: 'mp4' | 'mov' | 'webm' | NativeExportFormat;
  cover?: boolean;
  prores?: ProresProfile;
  bitrateMbps?: number;
}

export const SOUND_ONLY_FORMATS: ReadonlySet<ExportRenderOpts['format']> = new Set(['wav', 'm4a', 'mp3']);

export const EXPORT_COVER_SEC = 0.1;

function paintCover(ctx: CanvasRenderingContext2D, cover: ImageBitmap, width: number, height: number): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  const scale = Math.min(width / cover.width, height / cover.height);
  const w = cover.width * scale;
  const h = cover.height * scale;
  ctx.drawImage(cover, (width - w) / 2, (height - h) / 2, w, h);
  ctx.restore();
}
export const DEFAULT_RENDER_OPTS: ExportRenderOpts = { res: 1080, fps: 30, format: 'mp4' };

const RUN_MAX_GAP_SEC = 20;
const RUN_OVERLAP_SEC = 1e-3;

export function exportReaderRuns(clips: readonly { id: string; src: string; srcStart: number; srcEnd: number }[]): Map<string, string> {
  const open = new Map<string, { key: string; srcEnd: number }>();
  const runOf = new Map<string, string>();
  for (const clip of clips) {
    const run = open.get(clip.src);
    const joins = !!run && clip.srcStart >= run.srcEnd - RUN_OVERLAP_SEC && clip.srcStart - run.srcEnd <= RUN_MAX_GAP_SEC;
    const key = joins ? run!.key : `clip_${clip.id}`;
    open.set(clip.src, { key, srcEnd: joins ? Math.max(run!.srcEnd, clip.srcEnd) : clip.srcEnd });
    runOf.set(`clip_${clip.id}`, key);
  }
  return runOf;
}

function assertExportableComposition(comp: Composition): void {
  const issues = validateComposition(comp);
  if (issues.length) throw new Error(`Invalid composition: ${issues.slice(0, 3).map((issue) => `${issue.path} ${issue.message}`).join('; ')}`);
}

function compositionFontIds(comp: Composition): unknown[] {
  return [
    ...comp.blocks.map((block) => block.slots.fontFamily),
    ...comp.blocks.flatMap((block) => componentPropsFontIds(block)),
    comp.captionStyle?.font,
    comp.captionStyle?.sub?.font,
    ...lookFontIds(comp.look),
    ...captionTemplateFontIds(comp.captionStyle?.template),
  ];
}

function compositionLocalFontFamilies(comp: Composition): string[] {
  return [...new Set(compositionFontIds(comp)
    .map((value) => displayTextLocalFontFamily(value))
    .filter((family): family is string => family !== null))];
}

function compositionWebFontIds(comp: Composition): string[] {
  return [...new Set(compositionFontIds(comp)
    .filter((value): value is string => typeof value === 'string' && (webFontIdOf(value) !== null || googleFontRowOf(value) !== null || userFontIdOf(value) !== null)))];
}


interface ExpSeg {
  srcStart: number;
  srcEnd: number;
  key: string;
  timelineStart: number;
  timelineEnd: number;
  color?: ShotFilter;
  gain?: number;
  fadeAt?: (tLocal: number) => number;
  envelope?: SegEnvelope;
}

export { maskedSegmentEnvelope } from './audio-mix-plan';

export function scaleAudioSample(sample: AudioSample, gainAt: (offsetSec: number) => number): AudioSample {
  const data = new Float32Array(sample.numberOfFrames * sample.numberOfChannels);
  sample.copyTo(data, { planeIndex: 0, format: 'f32' });
  const ch = sample.numberOfChannels;
  for (let f = 0; f < sample.numberOfFrames; f++) {
    const g = gainAt(f / sample.sampleRate);
    for (let c = 0; c < ch; c++) data[f * ch + c]! *= g;
  }
  return new AudioSample({
    data,
    format: 'f32',
    numberOfChannels: sample.numberOfChannels,
    sampleRate: sample.sampleRate,
    timestamp: sample.timestamp,
  });
}


interface HfWin extends Window {
  __hfPreview?: { seekTimelines(t: number): void };
  __hfExportStatic?: boolean;
}

interface Overlay {
  iframe: HTMLIFrameElement;
  win: HfWin;
  doc: Document;
  root: HTMLElement;
  headCss: string;
  dispose(): void;
}

function createOverlay(html: string, w: number, h: number, css?: string): Promise<Overlay> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = `position:absolute;left:${-(w + 1000)}px;top:0;width:${w}px;height:${h}px;border:0;`;
    iframe.srcdoc = html;
    iframe.addEventListener('load', () => {
      void (async () => {
        try {
          const win = iframe.contentWindow as HfWin;
          const doc = iframe.contentDocument!;
          const hide = doc.createElement('style');
          hide.textContent = `#vidEl, #vidBlur, .hf-native-visual { opacity: 0 !important; }${css ? `\n${css}` : ''}`;
          doc.head.appendChild(hide);
          await doc.fonts.ready;
          const root = doc.getElementById('root');
          if (!root || !win.__hfPreview) throw new Error(t('common.overlayDocumentMissingRoot'));
          const headCss = [...doc.head.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
          win.__hfExportStatic = true;
          resolve({ iframe, win, doc, root, headCss, dispose: () => iframe.remove() });
        } catch (e) {
          iframe.remove();
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      })();
    });
    document.body.appendChild(iframe);
  });
}

function applyPrimaryOverlayVisibility(overlay: Overlay, hidden: boolean | undefined): void {
  if (!hidden) return;
  for (const id of ['vidEl', 'vidBlur']) {
    const element = overlay.doc.getElementById(id);
    if (element) element.style.visibility = 'hidden';
  }
}

function blobDataUri(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

async function inlineImages(root: HTMLElement): Promise<void> {
  for (const sig of localImageLocatorSigs(root.innerHTML)) {
    const file = await loadLocalVideo(sig);
    if (!file) throw new Error(`Local image is unavailable on this device: ${sig}`);
    const marker = localImageLocator(sig);
    const dataUri = await blobDataUri(file);
    for (const img of root.querySelectorAll('img[src]')) {
      if (img.getAttribute('src') === marker) img.setAttribute('src', dataUri);
    }
    for (const element of root.querySelectorAll<HTMLElement>('[style]')) {
      const style = element.getAttribute('style') ?? '';
      if (style.includes(marker)) element.setAttribute('style', style.replaceAll(marker, dataUri));
    }
    for (const style of root.querySelectorAll('style')) {
      if (style.textContent?.includes(marker)) style.textContent = style.textContent.replaceAll(marker, dataUri);
    }
  }
  const imgs = [...root.querySelectorAll('img')];
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src') ?? '';
      if (!src || src.startsWith('data:')) return;
      if (parseLocalImageLocator(src)) throw new Error('Local image locator could not be resolved for export');
      try {
        const materialized = await materializeRemoteMedia(src, {
          name: 'component-image',
          type: 'image/png',
        });
        img.setAttribute('src', await blobDataUri(materialized.file));
      } catch (error) {
        throw new Error(
          `Required image could not be loaded for export: ${src}${error instanceof Error ? ` (${error.message})` : ''}`,
        );
      }
    }),
  );
}

function svgOpen(lw: number, lh: number, dw: number, dh: number, css: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dw}" height="${dh}" viewBox="0 0 ${lw} ${lh}">` +
    `<foreignObject width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${lw}px;height:${lh}px;position:relative;overflow:hidden;">` +
    `<style>${css}${STYLE_CLOSE}`
  );
}
const STYLE_CLOSE = `</style>`;
const SVG_CLOSE = `</div></foreignObject></svg>`;
const SVG_DATA_PREFIX = 'data:image/svg+xml;charset=utf-8,';
const WARM_FACE_SIDE = 64;

function shrinkCanvas(canvas: HTMLCanvasElement | OffscreenCanvas | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

async function rasterizeDataUriToCanvas(
  uri: string,
  target: HTMLCanvasElement | OffscreenCanvas,
  img: HTMLImageElement,
): Promise<void> {
  try {
    img.src = uri;
    await img.decode();
    const ctx = target.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(img, 0, 0, target.width, target.height);
    }
  } finally {
    img.removeAttribute('src');
  }
}

async function rasterizeWarmDataUri(uri: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = uri;
  await img.decode();
  return img;
}

function isRootBackgroundDefault(overlay: Overlay): boolean {
  const cs = overlay.win.getComputedStyle(overlay.root);
  if (cs.backgroundImage && cs.backgroundImage !== 'none') return false;
  if (cs.boxShadow && cs.boxShadow !== 'none') return false;
  if (cs.borderTopWidth !== '0px' || cs.borderRightWidth !== '0px' || cs.borderBottomWidth !== '0px' || cs.borderLeftWidth !== '0px') return false;
  for (const pseudo of ['::before', '::after'] as const) {
    const content = overlay.win.getComputedStyle(overlay.root, pseudo).content;
    if (content && content !== 'none' && content !== 'normal') return false;
  }
  const color = cs.backgroundColor.trim().toLowerCase();
  return colorAlpha(color) <= 0 || color === 'rgb(0, 0, 0)' || color === 'rgba(0, 0, 0, 1)';
}

interface OverlayPainter {
  paint(markup: string, elements: readonly Element[], target: HTMLCanvasElement | OffscreenCanvas, img: HTMLImageElement): Promise<void>;
  warm: HTMLImageElement[];
  dispose(): void;
}

async function overlayPainter(
  overlay: Overlay, comp: Composition, W: number, H: number, outW: number, outH: number,
  fonts: {
    exactSubset?: boolean;
    warmTogether?: boolean;
  } = {},
): Promise<OverlayPainter> {
  const text = overlay.root.textContent ?? '';
  const rules = await buildInlineFonts(text, undefined, compositionLocalFontFamilies(comp), compositionWebFontIds(comp), { exactSubset: fonts.exactSubset });
  const open = SVG_DATA_PREFIX + encodeURIComponent(svgOpen(W, H, outW, outH, '').slice(0, -STYLE_CLOSE.length));
  const warmOpen = SVG_DATA_PREFIX + encodeURIComponent(svgOpen(W, H, WARM_FACE_SIDE, WARM_FACE_SIDE, '').slice(0, -STYLE_CLOSE.length));
  const sheet = encodeURIComponent(`\n${overlay.headCss}\n#root{background:transparent !important;}${STYLE_CLOSE}`);
  const close = encodeURIComponent(SVG_CLOSE);
  const encoded = new Map<InlineFontRule, string>();
  const address = (head: string, picked: readonly InlineFontRule[], markup: string): string => {
    let fontCss = '';
    for (let index = 0; index < picked.length; index += 1) {
      const rule = picked[index]!;
      let piece = encoded.get(rule);
      if (piece === undefined) {
        piece = encodeURIComponent(rule.css);
        encoded.set(rule, piece);
      }
      fontCss += index > 0 ? `%0A${piece}` : piece;
    }
    return `${head}${fontCss}${sheet}${encodeURIComponent(markup)}${close}`;
  };

  const warm: HTMLImageElement[] = [];
  const warmFace = async (face: { rules: InlineFontRule[]; markup: string }) => {
    const uri = address(warmOpen, face.rules, face.markup);
    try {
      const first = await rasterizeWarmDataUri(uri);
      first.removeAttribute('src');
      await new Promise((resolve) => setTimeout(resolve, 120));
      warm.push(await rasterizeWarmDataUri(uri));
    } catch {
    }
  };
  const warmups = fontWarmups(rules, text);
  if (fonts.warmTogether !== false) await Promise.all(warmups.map(warmFace));
  else for (const face of warmups) await warmFace(face);

  const styleOf = (element: Element, pseudo?: string) => overlay.win.getComputedStyle(element, pseudo);
  let sheets = -1;
  let generated = false;
  return {
    warm,
    paint(markup, elements, target, img) {
      if (overlay.doc.styleSheets.length !== sheets) {
        sheets = overlay.doc.styleSheets.length;
        generated = documentGeneratesText(overlay.doc);
      }
      const picked = fontRulesFor(rules, fontRequestsIn(elements, styleOf, generated));
      return rasterizeDataUriToCanvas(address(open, picked, markup), target, img);
    },
    dispose() {
      for (const img of warm) img.removeAttribute('src');
      warm.length = 0;
      encoded.clear();
    },
  };
}

export const EMPTY_VIDEO_GROUND = '#000000';

function resetExportFrameGround(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = EMPTY_VIDEO_GROUND;
  ctx.fillRect(0, 0, width, height);
}

export function paintExportFrameBase(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  background: CanvasImageSource,
  blurred?: CanvasImageSource,
): void {
  resetExportFrameGround(ctx, width, height);
  ctx.drawImage(background, 0, 0);
  if (blurred) ctx.drawImage(blurred, 0, 0);
}

type BackdropSource = { draw(context: OffscreenCanvasRenderingContext2D, x: number, y: number, width: number, height: number): void };
const backdropSamples = new Map<string, OffscreenCanvas>();
function clearBackdropSamples(): void {
  for (const sample of backdropSamples.values()) shrinkCanvas(sample);
  backdropSamples.clear();
}
function paintBlurredBackdrop(
  g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: BackdropSource, sourceWidth: number, sourceHeight: number,
  box: { x: number; y: number; width: number; height: number }, scale: number,
): void {
  const size = backdropSampleSize(box.width, box.height);
  const key = `${size.width}x${size.height}`;
  let sample = backdropSamples.get(key);
  if (!sample) { sample = new OffscreenCanvas(size.width, size.height); backdropSamples.set(key, sample); }
  const s = sample.getContext('2d')!;
  const k = Math.max(size.width / Math.max(1, sourceWidth), size.height / Math.max(1, sourceHeight));
  s.clearRect(0, 0, size.width, size.height);
  source.draw(s, (size.width - sourceWidth * k) / 2, (size.height - sourceHeight * k) / 2, sourceWidth * k, sourceHeight * k);
  const blur = backdropBlurPx(box.width);
  g.save();
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.filter = `blur(${Math.round(blur * scale)}px)`;
  g.drawImage(sample, box.x - 2 * blur, box.y - 2 * blur, box.width + 4 * blur, box.height + 4 * blur);
  g.filter = 'none';
  g.fillStyle = `rgba(0,0,0,${BACKDROP_DIM})`;
  g.fillRect(box.x, box.y, box.width, box.height);
  g.restore();
}

export interface SpineFrameState {
  box?: PictureRect | null;
  crop?: PictureRect | null;
  radius?: number;
}

export function readSpineState(win: Window): SpineFrameState | undefined {
  const spine = (win as Window & { __hfSpine?: SpineFrameState }).__hfSpine;
  if (!spine) return undefined;
  return {
    ...spine,
    ...(spine.box ? { box: { ...spine.box } } : {}),
    ...(spine.crop ? { crop: { ...spine.crop } } : {}),
  };
}

export function spinePictureDraw(spine: SpineFrameState | undefined, source: PictureSize, canvas: PictureSize): PictureDrawResult {
  return pictureDraw(source, canvas, {
    ...(spine?.box ? { box: spine.box } : {}),
    ...(spine?.crop ? { crop: spine.crop } : {}),
    ...(spine?.radius ? { radius: spine.radius } : {}),
  });
}

function spineBlurred(comp: Composition): boolean {
  return comp.backdrop === 'blur';
}

export interface ClientExportOpts {
  comp: Composition;
  videoPlacements?: readonly VideoShotTimelinePlacement[];
  primaryVisualHidden?: boolean;
  primaryAudioMuted?: boolean;
  visualMediaClips?: readonly SupplementalVisualMediaClip[];
  timelineDurationSec?: number;
  videoFile: File | null;
  clipFiles: Map<string, File>;
  audio?: { clip: AudioClip; file: File }[] | null;
  denoise?: Map<string, File> | null;
  audioMasks?: Map<string, readonly MaskedAudioRange[]> | null;
  clipMasks?: Map<string, readonly MaskedAudioRange[]> | null;
  cover?: Blob | null;
  render?: ExportRenderOpts;
  saveTo?: FileSystemFileHandle | null;
  onProgress?: (done: number, total: number) => void;
  onStage?: (stage: ExportStage, fraction: number) => void;
  shouldCancel?: () => boolean;
  luts?: EditorDocumentV2['luts'];
  range?: ExportFrameRange;
}

export interface ExportFrameRange {
  startFrame: number;
  endFrame: number;
  includeAudio?: boolean;
}

export function sliceMixRange<
  TSeg extends { srcStart: number; srcEnd: number; timelineStart?: number; timelineEnd?: number; fadeAt?: (tLocal: number) => number },
  TTone extends { timelineStart: number; timelineEnd: number },
  TClip extends { clip: AudioClip },
>(
  segs: readonly TSeg[],
  tones: readonly TTone[],
  clips: readonly TClip[],
  startSec: number,
  endSec: number,
): { segs: TSeg[]; tones: TTone[]; clips: TClip[]; totalSec: number } {
  const totalSec = Math.max(0.001, endSec - startSec);
  const nextSegs: TSeg[] = [];
  let cursor = 0;
  for (const s of segs) {
    const segStart = s.timelineStart ?? cursor;
    const segEnd = s.timelineEnd ?? segStart + Math.max(0, s.srcEnd - s.srcStart);
    cursor = segEnd;
    const a = Math.max(startSec, segStart);
    const b = Math.min(endSec, segEnd);
    if (b <= a + 1e-6) continue;
    const origDur = Math.max(1e-6, segEnd - segStart);
    const rate = (s.srcEnd - s.srcStart) / origDur;
    const headTrim = a - segStart;
    const tailTrim = segEnd - b;
    const origFade = s.fadeAt;
    nextSegs.push({
      ...s,
      srcStart: s.srcStart + headTrim * rate,
      srcEnd: Math.max(s.srcStart + headTrim * rate, s.srcEnd - tailTrim * rate),
      timelineStart: a - startSec,
      timelineEnd: b - startSec,
      ...(origFade ? { fadeAt: (tLocal: number) => origFade(headTrim + tLocal) } : {}),
    });
  }
  const nextTones: TTone[] = [];
  for (const tone of tones) {
    const a = Math.max(startSec, tone.timelineStart);
    const b = Math.min(endSec, tone.timelineEnd);
    if (b <= a + 1e-6) continue;
    nextTones.push({ ...tone, timelineStart: a - startSec, timelineEnd: b - startSec });
  }
  const nextClips: TClip[] = [];
  for (const entry of clips) {
    const d = audioClipDefaults(entry.clip);
    const clipStart = d.startSec;
    const clipEnd = clipStart + Math.max(0, d.outSec - d.inSec) / d.speed;
    const a = Math.max(startSec, clipStart);
    const b = Math.min(endSec, clipEnd);
    if (b <= a + 1e-6) continue;
    const headTrim = a - clipStart;
    const tailTrim = clipEnd - b;
    nextClips.push({
      ...entry,
      clip: {
        ...entry.clip,
        startSec: a - startSec,
        inSec: d.inSec + headTrim * d.speed,
        outSec: Math.max(d.inSec + headTrim * d.speed, d.outSec - tailTrim * d.speed),
        ...(entry.clip.fadeInSec !== undefined ? { fadeInSec: Math.max(0, entry.clip.fadeInSec - headTrim) } : {}),
        ...(entry.clip.fadeOutSec !== undefined ? { fadeOutSec: Math.max(0, entry.clip.fadeOutSec - tailTrim) } : {}),
      },
    });
  }
  return { segs: nextSegs, tones: nextTones, clips: nextClips, totalSec };
}

export function exportFrameCount(durationSec: number, fps: number): number {
  return Math.max(1, Math.round(Math.max(0.5, durationSec) * fps));
}

export function exportFrameSpan(total: number, range?: ExportFrameRange): ExportFrameRange {
  if (!range) return { startFrame: 0, endFrame: total };
  const startFrame = Math.max(0, Math.min(total, Math.floor(range.startFrame)));
  return { startFrame, endFrame: Math.max(startFrame, Math.min(total, Math.floor(range.endFrame))) };
}

export function exportFrameSize(comp: Pick<Composition, 'width' | 'height'>, render: Pick<ExportRenderOpts, 'res' | 'fps'>): { width: number; height: number; fps: number } {
  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
  const k = Math.min(4, render.res / Math.min(comp.width, comp.height));
  return { width: even(comp.width * k), height: even(comp.height * k), fps: render.fps };
}

export async function exportRenderOpts(asked: ExportRenderOpts = DEFAULT_RENDER_OPTS): Promise<ExportRenderOpts> {
  const cap = await (await import('./current-user')).exportResolutionCap().catch(() => null);
  return cap && asked.res > cap ? { ...asked, res: cap } : asked;
}

export type ExportStage = 'preparing' | 'sound' | 'picture';

export class ExportCanceled extends Error {
  constructor() {
    super('export canceled');
  }
}

export interface CapturedCompositionFrame {
  dataUrl: string;
  width: number;
  height: number;
  localSimilarityFingerprint?: ReviewFrameFingerprint;
  pixels?: ImageData;
  outlined?: Record<string, number>;
}

const CAPTURE_BLOCK_MARGIN_SEC = 1;

export function compositionAtMoment(comp: Composition, atSec: number): Composition {
  return compositionAtMoments(comp, [atSec]);
}

export function compositionAtMoments(comp: Composition, atSecs: readonly number[]): Composition {
  const blocks = comp.blocks.filter((block) => atSecs.some((atSec) => atSec >= block.startSec - CAPTURE_BLOCK_MARGIN_SEC && atSec < block.startSec + block.durationSec + CAPTURE_BLOCK_MARGIN_SEC));
  return blocks.length === comp.blocks.length ? comp : { ...comp, blocks };
}

export function compositionInRange(comp: Composition, startSec: number, endSec: number): Composition {
  const blocks = comp.blocks.filter(
    (block) => block.startSec <= endSec + CAPTURE_BLOCK_MARGIN_SEC && block.startSec + block.durationSec >= startSec - CAPTURE_BLOCK_MARGIN_SEC,
  );
  return blocks.length === comp.blocks.length ? comp : { ...comp, blocks };
}

export async function captureCompositionFrame(opts: {
  comp: Composition;
  videoPlacements?: readonly VideoShotTimelinePlacement[];
  primaryVisualHidden?: boolean;
  visualMediaClips?: readonly SupplementalVisualMediaClip[];
  timelineDurationSec?: number;
  videoFile: File | null;
  clipFiles: Map<string, File>;
  atSec: number;
  maxDim?: number;
  burnLabel?: string;
  localSimilarityFingerprint?: boolean;
  luts?: EditorDocumentV2['luts'];
  pixels?: boolean;
  outline?: readonly string[];
  css?: string;
}): Promise<CapturedCompositionFrame> {
  const { comp } = opts;
  assertExportableComposition(comp);
  const W = comp.width;
  const H = comp.height;
  const k = Math.min(1, (opts.maxDim ?? 960) / Math.max(W, H));
  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
  const outW = even(W * k);
  const outH = even(H * k);
  const t = Math.max(0, Math.min(opts.timelineDurationSec ?? totalDuration(comp), opts.atSec));
  const shown = compositionAtMoment(comp, t);

  let rig: SourceRig | null = null;
  let srcT = 0;
  let sourceColor: ShotFilter | undefined;
  let sourceKey = 'main';
  let sourceStart = 0;
  const shots = videoTrackShots(comp);
  let file: File | null = null;
  for (const sp of videoShotTimelineSpans(shots, opts.videoPlacements)) {
    if (t >= sp.editedStart - 1e-6 && t < sp.editedEnd - 1e-6) {
      const s = sp.clip as (typeof shots)[number] & { src?: string };
      srcT = segmentSourceTimeAt(s, t, sp.editedStart, sp.editedEnd);
      file = s.src ? (opts.clipFiles.get(s.src) ?? null) : opts.videoFile;
      sourceColor = s.filter;
      sourceKey = s.src ?? 'main';
      sourceStart = sp.editedStart;
      break;
    }
  }
  if (file) {
    try {
      rig = await openSource(file, Math.max(0, srcT - 0.1), srcT);
    } catch {
      rig = null;
    }
  }
  const activeVisuals = activeVisualMedia(opts.visualMediaClips ?? [], t);
  await loadLutsFor([sourceColor, ...activeVisuals.map((visual) => visual.filter)], opts.luts ? { luts: opts.luts } : null);
  const visualRigs = new Map<string, { rig: SourceRig; srcT: number }>();
  const visualImages = await loadVisualImageBitmaps(activeVisuals);
  const visualFiles = new Map<string, Promise<File>>();
  for (const visual of activeVisuals) {
    if (visual.kind !== 'video') continue;
    try {
      let visualFile = visualFiles.get(visual.source);
      if (!visualFile) {
        visualFile = loadExportVideoFile(visual.source, opts.clipFiles);
        visualFiles.set(visual.source, visualFile);
      }
      const srcT = segmentSourceTimeAt(
        { srcStart: visual.sourceInSec, srcEnd: visual.sourceOutSec },
        t,
        visual.startSec,
        visual.endSec,
      );
      visualRigs.set(visual.clipId, {
        rig: await openSource(await visualFile, Math.max(visual.sourceInSec, srcT - 0.1), srcT),
        srcT,
      });
    } catch {
    }
  }

  const disposeCaptureSources = () => {
    if (rig) disposeSourceRig(rig);
    for (const layer of visualRigs.values()) disposeSourceRig(layer.rig);
    disposeVisualImageBitmaps(visualImages);
  };
  let overlay: Overlay;
  try {
    overlay = await createOverlay(injectPreviewRuntime(assembleHtml(shown, undefined, opts.videoPlacements, opts.visualMediaClips)), W, H, opts.css);
    applyPrimaryOverlayVisibility(overlay, opts.primaryVisualHidden);
  } catch (error) {
    disposeCaptureSources();
    throw error;
  }
  let painter: OverlayPainter | undefined;
  let bgCanvas: OffscreenCanvas | null = null;
  let layerCanvases: (OffscreenCanvas | null)[] = [];
  let canvas: HTMLCanvasElement | undefined;
  let spineCanvas: HTMLCanvasElement | undefined;
  try {
    await inlineImages(overlay.root);
    painter = await overlayPainter(overlay, shown, W, H, outW, outH, { exactSubset: false, warmTogether: true });
    overlay.win.__hfPreview!.seekTimelines(t);
    const spineState = readSpineState(overlay.win);
    if (!isRootBackgroundDefault(overlay)) {
      bgCanvas = new OffscreenCanvas(outW, outH);
      await rasterizeDataUriToCanvas(
        SVG_DATA_PREFIX + encodeURIComponent(svgOpen(W, H, outW, outH, overlay.headCss) + `<div xmlns="http://www.w3.org/1999/xhtml" id="root"></div>` + SVG_CLOSE),
        bgCanvas,
        new Image(),
      );
    }
    const visualLayers = browserVisualLayerPlan(shown, activeVisuals, opts.videoPlacements);
    const rootOpen = overlayRootOpenTag(overlay.root);
    layerCanvases = await Promise.all(visualLayers.flatMap<Promise<OffscreenCanvas | null>>((layer) => {
      if (layer.kind !== 'html') return [];
      const visible = browserOverlayElements(overlay.root, overlay.doc, layer.blocks);
      if (!visible.length) return [Promise.resolve(null)];
      const layerCanvas = new OffscreenCanvas(outW, outH);
      return [painter!.paint(
        serializeVisibleOverlayElements(rootOpen, overlay.doc, visible),
        visible,
        layerCanvas,
        new Image(),
      ).then(() => layerCanvas)];
    }));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    canvas = outCanvas;
    const ctx = outCanvas.getContext('2d')!;
    resetExportFrameGround(ctx, outW, outH);
    if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0);
    const spine = document.createElement('canvas');
    spine.width = outW;
    spine.height = outH;
    spineCanvas = spine;
    const sample = rig && !opts.primaryVisualHidden ? await sampleAt(rig, srcT) : null;
    const releasePortraits: Array<() => void> = [];
    if (sample && rig && !opts.primaryVisualHidden) {
      const Sx = outW / W;
      const Sy = outH / H;
      const sctx = spine.getContext('2d')!;
      sctx.setTransform(Sx, 0, 0, Sy, 0, 0);
      sctx.save();
      const portrayed = await portraitDrawable(sample, rig.sw, rig.sh, sourceColor, portraitKey(sourceKey, srcT));
      releasePortraits.push(portrayed.release);
      const shown = treatedDrawable(portrayed.drawable, rig.sw, rig.sh, colorForRange(sourceColor, !!rig.fullRange), t - sourceStart);
      if (spineBlurred(comp)) {
        ctx.setTransform(Sx, 0, 0, Sy, 0, 0);
        paintBlurredBackdrop(ctx, shown, rig.sw, rig.sh, { x: 0, y: 0, width: W, height: H }, Sx);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
      const draw = spinePictureDraw(spineState, { width: rig.sw, height: rig.sh }, { width: W, height: H });
      const rect = regionPlacement(draw, rig.sw, rig.sh);
      clipToWindow(sctx, draw);
      shown.draw(sctx, rect.x, rect.y, rect.w, rect.h);
      sctx.restore();
      sctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    const visualSamples = new Map<string, SampledVisualVideo>();
    for (const [clipId, video] of visualRigs) {
      const sample = await sampleAt(video.rig, video.srcT);
      if (sample) visualSamples.set(clipId, { sourceWidth: video.rig.sw, sourceHeight: video.rig.sh, sample, ...(video.rig.fullRange ? { fullRange: true } : {}) });
    }
    releasePortraits.push(await prepareVisualPortraits(activeVisuals, visualSamples, t));
    const releaseMattes = await prepareVisualPersonMattes(activeVisuals, visualSamples, t);
    gradeVisualVideos(activeVisuals, visualSamples, t, new Map());
    const outline = opts.outline?.length ? { ids: new Set(opts.outline), kept: new Map<string, number>() } : undefined;
    try {
      eachVisualLayer(visualLayers, {
        spine: () => ctx.drawImage(spine, 0, 0),
        media: (layer) => drawSupplementalVisualMedia({
          ctx,
          visuals: layer.visuals,
          timelineTime: t,
          imageBitmaps: visualImages,
          videoSamples: visualSamples,
          targetWidth: W,
          targetHeight: H,
          scaleX: outW / W,
          scaleY: outH / H,
          ...(outline ? { outline } : {}),
        }),
        html: (index) => {
          const layerCanvas = layerCanvases[index];
          if (layerCanvas) ctx.drawImage(layerCanvas, 0, 0);
        },
      });
    } finally { releaseMattes(); releasePortraits.forEach((done) => done()); }
    let localSimilarityFingerprint: ReviewFrameFingerprint | undefined;
    if (opts.localSimilarityFingerprint) {
      try {
        const pixels = ctx.getImageData(0, 0, outW, outH);
        localSimilarityFingerprint = fingerprintReviewPixels(pixels.data, outW, outH) ?? undefined;
      } catch {
      }
    }
    const pixels = opts.pixels ? ctx.getImageData(0, 0, outW, outH) : undefined;
    if (opts.burnLabel) {
      const fs = Math.max(14, Math.round(Math.max(outW, outH) * 0.028));
      const pad = Math.round(fs * 0.45);
      ctx.font = `600 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const bw = ctx.measureText(opts.burnLabel).width + pad * 2;
      const bh = fs + pad * 1.2;
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.beginPath();
      ctx.roundRect(pad, pad, bw, bh, Math.round(fs * 0.25));
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(opts.burnLabel, pad * 2, pad + bh / 2 + 0.5);
    }
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.8),
      width: outW,
      height: outH,
      ...(localSimilarityFingerprint ? { localSimilarityFingerprint } : {}),
      ...(pixels ? { pixels } : {}),
      ...(outline ? { outlined: Object.fromEntries(outline.kept) } : {}),
    };
  } finally {
    painter?.dispose();
    shrinkCanvas(bgCanvas);
    for (const layerCanvas of layerCanvases) shrinkCanvas(layerCanvas);
    shrinkCanvas(spineCanvas);
    shrinkCanvas(canvas);
    clearBackdropSamples();
    disposeCaptureSources();
    overlay.dispose();
  }
}

export interface MeasuredOverlayBlock {
  ink: { x: number; y: number; w: number; h: number } | null;
  paint: { x: number; y: number; w: number; h: number } | null;
  minFontPx: number | null;
  maxFontPx: number | null;
}

type MeasuredRect = NonNullable<MeasuredOverlayBlock['ink']>;

function colorAlpha(color: string): number {
  const value = color.trim();
  if (!value || value === 'transparent') return 0;
  const slash = /\/\s*([\d.]+%?)\s*\)$/.exec(value);
  if (slash) return slash[1]!.endsWith('%') ? parseFloat(slash[1]!) / 100 : parseFloat(slash[1]!);
  const rgba = /^rgba\(([^)]+)\)$/.exec(value);
  if (rgba) {
    const parts = rgba[1]!.split(/[\s,]+/).filter(Boolean);
    return parts.length >= 4 ? parseFloat(parts[3]!) : 1;
  }
  return 1;
}

function measureBlockElement(win: Window & typeof globalThis, root: HTMLElement, container: HTMLElement): MeasuredOverlayBlock {
  const origin = root.getBoundingClientRect();
  let ink: MeasuredRect | null = null;
  let paint: MeasuredRect | null = null;
  let minFontPx = Infinity;
  let maxFontPx = 0;
  const grow = (current: MeasuredRect | null, r: DOMRect): MeasuredRect => {
    const rect = { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
    if (!current) return rect;
    const x = Math.min(current.x, rect.x);
    const y = Math.min(current.y, rect.y);
    return { x, y, w: Math.max(current.x + current.w, rect.x + rect.w) - x, h: Math.max(current.y + current.h, rect.y + rect.h) - y };
  };
  const opacity = new Map<Element, number>();
  const opacityOf = (el: Element): number => {
    const known = opacity.get(el);
    if (known !== undefined) return known;
    const cs = win.getComputedStyle(el);
    const own = cs.visibility === 'hidden' || cs.display === 'none' ? 0 : parseFloat(cs.opacity || '1');
    const value = (Number.isFinite(own) ? own : 1) * (el === container || !el.parentElement ? 1 : opacityOf(el.parentElement));
    opacity.set(el, value);
    return value;
  };
  const elements = container.querySelectorAll('*');
  for (const el of elements) {
    if (el instanceof win.SVGElement && !(el instanceof win.SVGSVGElement)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5) continue;
    const alpha = opacityOf(el);
    if (alpha < 0.1) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === 'img' || tag === 'svg') { ink = grow(ink, r); paint = grow(paint, r); continue; }
    const cs = win.getComputedStyle(el);
    const fill = colorAlpha(cs.backgroundColor) * alpha;
    const border = ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0
      && colorAlpha(cs.getPropertyValue(`border-${side.toLowerCase()}-color`)) * alpha > 0.3);
    if (fill >= 0.35) ink = grow(ink, r);
    if (fill > 0.05 || border || (cs.backgroundImage && cs.backgroundImage !== 'none')) paint = grow(paint, r);
  }
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const range = container.ownerDocument.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue?.trim()) continue;
    const parent = node.parentElement;
    if (!parent || parent.tagName === 'STYLE' || parent.tagName === 'SCRIPT') continue;
    const alpha = opacityOf(parent);
    if (alpha < 0.1) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      paint = grow(paint, r);
      if (alpha >= 0.3) ink = grow(ink, r);
    }
    if (alpha < 0.3) continue;
    const size = parseFloat(win.getComputedStyle(parent).fontSize);
    const html = parent as HTMLElement;
    const shown = parent.getBoundingClientRect().height;
    const scale = typeof html.offsetHeight === 'number' && html.offsetHeight > 0 && shown > 0 ? shown / html.offsetHeight : 1;
    if (size > 0) { minFontPx = Math.min(minFontPx, size * scale); maxFontPx = Math.max(maxFontPx, size * scale); }
  }
  return { ink, paint, minFontPx: Number.isFinite(minFontPx) ? Math.round(minFontPx * 10) / 10 : null, maxFontPx: maxFontPx > 0 ? Math.round(maxFontPx * 10) / 10 : null };
}

export async function measureOverlayBlocks(opts: {
  comp: Composition;
  videoPlacements?: readonly VideoShotTimelinePlacement[];
  visualMediaClips?: readonly SupplementalVisualMediaClip[];
  probes: readonly { blockId: string; atSec: number }[];
}): Promise<Record<string, MeasuredOverlayBlock>> {
  const out: Record<string, MeasuredOverlayBlock> = {};
  if (!opts.probes.length) return out;
  assertExportableComposition(opts.comp);
  const shown = compositionAtMoments(opts.comp, opts.probes.map((probe) => probe.atSec));
  const overlay = await createOverlay(injectPreviewRuntime(assembleHtml(shown, undefined, opts.videoPlacements, opts.visualMediaClips)), opts.comp.width, opts.comp.height);
  try {
    for (const probe of opts.probes) {
      overlay.win.__hfPreview!.seekTimelines(probe.atSec);
      const container = overlay.doc.getElementById(probe.blockId);
      if (!container) continue;
      for (let pass = 0; pass < 4; pass += 1) {
        container.getBoundingClientRect();
        await overlay.doc.fonts.ready;
        container.getBoundingClientRect();
        if (overlay.doc.fonts.status === 'loaded') break;
      }
      out[probe.blockId] = measureBlockElement(overlay.win as unknown as Window & typeof globalThis, overlay.root, (container.querySelector('[data-hf-content]') as HTMLElement | null) ?? container);
    }
  } finally {
    overlay.dispose();
  }
  return out;
}

export function exportNeedsTimelineMix(input: { loudness: boolean; clips: boolean; visualVideos: number; tones: number; clipMaskBeep: boolean; unencodableSource: boolean; retimed: boolean }): boolean {
  return input.loudness || input.clips || input.visualVideos > 0 || input.tones > 0 || input.clipMaskBeep || input.unencodableSource || input.retimed;
}

interface LazyRigSpec {
  file: File;
  from: number;
  to: number;
  decodeHere: boolean;
  needAudio: boolean;
}

interface ExportSources {
  shots: ReturnType<typeof videoTrackShots>;
  durationSec: number;
  segs: ExpSeg[];
  tones: MixTone[];
  visualMediaClips: SupplementalVisualMediaClip[];
  visualVideos: SupplementalVisualMediaClip[];
  visualVideoKeys: Map<string, string>;
  rigs: Map<string, SourceRig>;
  lazyRigs: Map<string, LazyRigSpec>;
  files: Map<string, File>;
  dispose(): void;
}

export function exportSourceSpan(segment: { srcStart: number; srcEnd: number }, start: number, end: number, window?: { startSec: number; endSec: number }): [number, number] {
  if (!window) return [segment.srcStart, segment.srcEnd];
  return [segmentSourceTimeAt(segment, Math.max(start, window.startSec - 1), start, end), segmentSourceTimeAt(segment, Math.min(end, window.endSec + 1), start, end)];
}

async function openExportSources(
  opts: ClientExportOpts,
  window?: { startSec: number; endSec: number },
  options: { decodeHere?: boolean; needVideo?: boolean } = {},
): Promise<ExportSources> {
  const { comp, videoFile, clipFiles } = opts;
  const inWindow = (start: number, end: number) => !window || (end >= window.startSec - 1 && start <= window.endSec + 1);
  const sourceSpan = (segment: { srcStart: number; srcEnd: number }, start: number, end: number) => exportSourceSpan(segment, start, end, window);
  const shots = videoTrackShots(comp);
  const durationSec = Math.max(0.5, opts.timelineDurationSec ?? totalDuration(comp));

  const segs: ExpSeg[] = [];
  const tones: MixTone[] = [];
  const files = new Map<string, File>();
  if (videoFile) files.set('main', videoFile);
  const spans = videoShotTimelineSpans(shots, opts.videoPlacements);
  const runOf = exportReaderRuns(spans.flatMap(({ clip }) => {
    const s = clip as (typeof shots)[number] & { src?: string };
    return s.src ? [{ id: s.id, src: s.src, srcStart: s.srcStart, srcEnd: s.srcEnd }] : [];
  }));
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i]!.clip as (typeof shots)[number] & { src?: string; filter?: ShotFilter };
    const filter = s.filter && !colorIsNeutral(s.filter) ? { color: s.filter } : {};
    const g = opts.primaryAudioMuted ? 0 : shotGain(s);
    const gain = g === 1 ? {} : { gain: g };
    const prev = spans[i - 1]?.clip as typeof s | undefined;
    const next = spans[i + 1]?.clip as typeof s | undefined;
    const fadeSpec: SegEnvelope['fade'] = {
      ...(s.audioFadeInSec ? { audioFadeInSec: s.audioFadeInSec } : {}),
      ...(s.audioFadeOutSec ? { audioFadeOutSec: s.audioFadeOutSec } : {}),
      lenSec: Math.max(0.01, spans[i]!.editedEnd - spans[i]!.editedStart),
      headSpliced: !!prev && (!shotsContiguous(prev, s) || Math.abs(spans[i - 1]!.editedEnd - spans[i]!.editedStart) > 1e-3),
      tailSpliced: !!next && (!shotsContiguous(s, next) || Math.abs(spans[i]!.editedEnd - spans[i + 1]!.editedStart) > 1e-3),
    };
    const placement = { timelineStart: spans[i]!.editedStart, timelineEnd: spans[i]!.editedEnd };
    const key = !s.src ? 'main' : `clip_${s.id}`;
    const masks = opts.audioMasks?.get(key);
    const envelope: SegEnvelope = { fade: fadeSpec, ...(masks?.length ? { masks: { ranges: masks, srcStart: s.srcStart, srcEnd: s.srcEnd, timelineLen: placement.timelineEnd - placement.timelineStart } } : {}) };
    const masked = envelopeAt(envelope);
    const fade = masked ? { fadeAt: masked, envelope } : {};
    if (masks?.length) {
      for (const range of masks) {
        if (range.audio !== 'beep') continue;
        const a = Math.max(range.start, s.srcStart);
        const b = Math.min(range.end, s.srcEnd);
        if (b <= a) continue;
        const rate = (s.srcEnd - s.srcStart) / Math.max(1e-6, placement.timelineEnd - placement.timelineStart);
        tones.push({ timelineStart: placement.timelineStart + (a - s.srcStart) / rate, timelineEnd: placement.timelineStart + (b - s.srcStart) / rate });
      }
    }
    if (!s.src) {
      segs.push({ srcStart: s.srcStart, srcEnd: s.srcEnd, key, ...placement, ...filter, ...gain, ...fade });
      continue;
    }
    const runKey = runOf.get(key) ?? key;
    segs.push({ srcStart: s.srcStart, srcEnd: s.srcEnd, key: runKey, ...placement, ...filter, ...gain, ...fade });
    if (!files.has(runKey)) {
      files.set(runKey, await loadExportVideoFile(s.src, clipFiles));
    }
  }
  const visualMediaClips = [...(opts.visualMediaClips ?? [])];
  const visualVideos = visualMediaClips.filter((clip) => clip.kind === 'video');
  const visualVideoKeys = new Map<string, string>();
  const visualFiles = new Map<string, Promise<File>>();
  for (const visual of visualVideos) {
    const key = `visual_${visual.trackId}_${visual.clipId}`;
    visualVideoKeys.set(visual.clipId, key);
    let visualFile = visualFiles.get(visual.source);
    if (!visualFile) {
      visualFile = loadExportVideoFile(visual.source, clipFiles);
      visualFiles.set(visual.source, visualFile);
    }
    files.set(key, await visualFile);
  }

  const rigs = new Map<string, SourceRig>();
  const lazyRigs = new Map<string, LazyRigSpec>();
  const dnInputs: Input[] = [];
  const needAudio = !window;
  const needVideo = options.needVideo !== false;
  const decodeHere = options.decodeHere ?? true;
  try {
    for (const [key, file] of files) {
      const mine = segs.filter((s) => s.key === key && inWindow(s.timelineStart, s.timelineEnd));
      const visual = visualVideos.find((clip) => visualVideoKeys.get(clip.clipId) === key && inWindow(clip.startSec, clip.endSec));
      if (!mine.length && !visual) continue;
      if (visual) {
        if (!needVideo && visual.muted) continue;
        const [from, to] = sourceSpan({ srcStart: visual.sourceInSec, srcEnd: visual.sourceOutSec }, visual.startSec, visual.endSec);
        if (!needVideo) {
          rigs.set(key, await openSource(file, from, to, { needVideo: false, needAudio: true }));
          continue;
        }
        const defer = window ? visual.startSec > window.startSec + 1 : !!visual.muted;
        if (defer) {
          lazyRigs.set(key, { file, from, to, decodeHere, needAudio: false });
        } else {
          rigs.set(key, await openSource(file, from, to, { decodeHere, needAudio: needAudio && !visual.muted }));
        }
        continue;
      }
      const spans = mine.map((s) => sourceSpan(s, s.timelineStart, s.timelineEnd));
      const from = Math.min(...spans.map(([start]) => start));
      const to = Math.max(...spans.map(([, end]) => end));
      if (!needVideo) {
        rigs.set(key, await openSource(file, from, to, { needVideo: false, needAudio: true }));
        continue;
      }
      const firstStart = Math.min(...mine.map((s) => s.timelineStart));
      if (window && key !== 'main' && firstStart > window.startSec + 1) {
        lazyRigs.set(key, { file, from, to, decodeHere, needAudio: false });
      } else {
        rigs.set(key, await openSource(file, from, to, { decodeHere, needAudio }));
      }
    }

    if (opts.denoise && !window) {
      const swapped = new Set<string>();
      for (const [clipKey, f] of opts.denoise) {
        const key = runOf.get(clipKey) ?? clipKey;
        const rig = rigs.get(key);
        if (!rig || swapped.has(key)) continue;
        swapped.add(key);
        const input = new Input({ source: new BlobSource(f), formats: ALL_FORMATS });
        const at = await input.getPrimaryAudioTrack();
        if (at) {
          rig.audio = at;
          rig.hasSound = true;
          rig.denoised = f;
          dnInputs.push(input);
        } else void input.dispose();
      }
    }


  } catch (error) {
    for (const rig of rigs.values()) disposeSourceRig(rig);
    for (const input of dnInputs) void input.dispose();
    throw error;
  }
  return {
    shots, durationSec, segs, tones, visualMediaClips, visualVideos, visualVideoKeys, rigs, lazyRigs, files,
    dispose: () => {
      for (const rig of rigs.values()) disposeSourceRig(rig);
      rigs.clear();
      lazyRigs.clear();
      for (const input of dnInputs) void input.dispose();
      dnInputs.length = 0;
    },
  };
}

function exportMixLayout(opts: ClientExportOpts, sources: ExportSources): { segs: PlanSeg[]; tones: MixTone[] } {
  const { segs, visualVideoKeys, visualVideos } = sources;
  const tones = [...sources.tones];
  const visualSegs = visualVideos.filter((visual) => visual.kind === 'video').map((visual): PlanSeg => {
    const masks = opts.clipMasks?.get(visual.clipId);
    const timelineLen = Math.max(1e-9, visual.endSec - visual.startSec);
    const gain = visual.muted ? 0 : shotGain(visual);
    if (masks?.length && gain > 0) {
      const rate = (visual.sourceOutSec - visual.sourceInSec) / Math.max(1e-6, visual.endSec - visual.startSec);
      for (const range of masks) {
        if (range.audio !== 'beep') continue;
        const a = Math.max(range.start, visual.sourceInSec);
        const b = Math.min(range.end, visual.sourceOutSec);
        if (b <= a) continue;
        tones.push({ timelineStart: visual.startSec + (a - visual.sourceInSec) / rate, timelineEnd: visual.startSec + (b - visual.sourceInSec) / rate });
      }
    }
    const envelope: SegEnvelope = {
      fade: {
        ...(visual.audioFadeInSec ? { audioFadeInSec: visual.audioFadeInSec } : {}),
        ...(visual.audioFadeOutSec ? { audioFadeOutSec: visual.audioFadeOutSec } : {}),
        lenSec: timelineLen, headSpliced: false, tailSpliced: false,
      },
      ...(masks?.length && gain > 0 ? { masks: { ranges: masks, srcStart: visual.sourceInSec, srcEnd: visual.sourceOutSec, timelineLen: visual.endSec - visual.startSec } } : {}),
    };
    return {
      srcStart: visual.sourceInSec,
      srcEnd: visual.sourceOutSec,
      key: visualVideoKeys.get(visual.clipId)!,
      timelineStart: visual.startSec,
      timelineEnd: visual.endSec,
      gain,
      envelope,
    };
  });
  return {
    segs: [
      ...segs.map((s): PlanSeg => ({
        srcStart: s.srcStart,
        srcEnd: s.srcEnd,
        key: s.key,
        timelineStart: s.timelineStart,
        timelineEnd: s.timelineEnd,
        gain: s.gain ?? 1,
        ...(s.envelope ? { envelope: s.envelope } : {}),
      })),
      ...visualSegs,
    ],
    tones,
  };
}

async function mixExportAudio(
  opts: ClientExportOpts,
  sources: ExportSources,
  push: (sample: AudioSample) => Promise<void>,
  master?: { gainDb: number },
  audioRange?: { startSec: number; endSec: number },
): Promise<void> {
  const { rigs, durationSec } = sources;
  const audioTracks = new Map<string, NonNullable<SourceRig['audio']>>();
  for (const [key, r] of rigs) if (r.audio && !key.startsWith('g_')) audioTracks.set(key, r.audio);
  const layout = exportMixLayout(opts, sources);
  const segs = mixSegsOf(layout.segs);
  const tones = [...layout.tones];
  const clips: { clip: AudioClip; buffer: AudioBuffer; masks?: readonly MaskedAudioRange[] }[] = [];
  const clipInputs: Input[] = [];
  const trackByFile = new Map<File, { track: NonNullable<SourceRig['audio']>; duration: number } | null>();
  const decodedByFile = new Map<File, AudioBuffer>();
  try {
    let clipIndex = 0;
    for (const a of opts.audio ?? []) {
      const index = clipIndex++;
      if (a.clip.muted) continue;
      const masks = opts.clipMasks?.get(a.clip.id);
      let opened = trackByFile.get(a.file);
      if (opened === undefined) {
        const input = new Input({ source: new BlobSource(a.file), formats: ALL_FORMATS });
        const track = await input.getPrimaryAudioTrack().catch(() => null);
        if (track) {
          const duration = await track.computeDuration().catch(() => 0);
          clipInputs.push(input);
          opened = { track, duration: Number.isFinite(duration) && duration > 0 ? duration : 0 };
        } else {
          void input.dispose();
          opened = null;
        }
        trackByFile.set(a.file, opened);
      }
      if (!opened) {
        let buffer = decodedByFile.get(a.file);
        if (!buffer) {
          buffer = await decodeAudioFile(a.file);
          decodedByFile.set(a.file, buffer);
        }
        clips.push({ clip: a.clip, buffer, ...(masks?.length ? { masks } : {}) });
        continue;
      }
      const d = audioClipDefaults(a.clip);
      if (masks?.length) {
        for (const range of masks) {
          if (range.audio !== 'beep') continue;
          const start = Math.max(range.start, d.inSec);
          const end = Math.min(range.end, d.outSec);
          if (end <= start) continue;
          tones.push({
            timelineStart: d.startSec + (start - d.inSec) / d.speed,
            timelineEnd: d.startSec + (end - d.inSec) / d.speed,
          });
        }
      }
      const w = audioClipWindow(a.clip, durationSec);
      const tStart = d.startSec;
      let tEnd = Math.min(durationSec, w.end);
      if (tEnd <= tStart) continue;
      const srcStart = d.inSec;
      let srcEnd = Math.min(d.outSec, srcStart + (tEnd - tStart) * d.speed);
      if (opened.duration > 0) {
        srcEnd = Math.min(srcEnd, opened.duration);
        tEnd = tStart + (srcEnd - srcStart) / d.speed;
      }
      if (srcEnd <= srcStart || tEnd <= tStart) continue;
      const env = buildScopedEnvelope(a.clip, masks, durationSec);
      if (env.values.length < 2) continue;
      let clipKey = `__clip_${index}_${a.clip.id}`;
      while (audioTracks.has(clipKey)) clipKey = `${clipKey}_`;
      audioTracks.set(clipKey, opened.track);
      segs.push({
        key: clipKey,
        srcStart,
        srcEnd,
        timelineStart: tStart,
        timelineEnd: tEnd,
        gain: 1,
        fadeAt: (tLocal) => sampleScopedEnvelope(env, tStart + tLocal),
      });
    }
    const sliced = audioRange
      ? sliceMixRange(segs, tones, clips, audioRange.startSec, audioRange.endSec)
      : { segs, tones, clips, totalSec: durationSec };
    await mixAudioTrack({
      segs: sliced.segs,
      audioTracks,
      clips: sliced.clips,
      totalSec: sliced.totalSec,
      tones: sliced.tones,
      ...(master ? { master } : {}),
      push,
    });
  } finally {
    for (const input of clipInputs) void input.dispose();
  }
}

async function exportMixPlan(opts: ClientExportOpts, sources: ExportSources): Promise<ExportMixPlan | null> {
  const { durableFileSig } = await import('./media');
  const sigOf = (file: File) => durableFileSig(file).catch(() => null);
  const layout = exportMixLayout(opts, sources);
  const planSources: Record<string, string> = {};
  for (const [key, rig] of sources.rigs) {
    if (!rig.hasSound || key.startsWith('g_')) continue;
    const file = rig.denoised ?? sources.files.get(key);
    const sig = file ? await sigOf(file) : null;
    if (!sig) return null;
    planSources[key] = sig;
  }
  const clips: PlanClip[] = [];
  for (const a of opts.audio ?? []) {
    const sig = await sigOf(a.file);
    if (!sig) return null;
    const masks = opts.clipMasks?.get(a.clip.id);
    clips.push({ clip: a.clip, source: sig, ...(masks?.length ? { masks } : {}) });
  }
  return {
    totalSec: sources.durationSec,
    segs: layout.segs.filter((seg) => seg.key in planSources),
    sources: planSources,
    clips,
    tones: layout.tones,
    ...(opts.comp.audioLoudness ? { loudness: opts.comp.audioLoudness } : {}),
  };
}

export async function measureExportLoudness(opts: ClientExportOpts): Promise<number | null> {
  assertExportableComposition(opts.comp);
  const sources = await openExportSources(opts, undefined, { needVideo: false });
  try {
    return await mixLoudness(opts, sources);
  } finally {
    sources.dispose();
  }
}

async function mixLoudness(opts: ClientExportOpts, sources: ExportSources, onMixed?: (timelineSec: number) => void): Promise<number | null> {
  let meter: LoudnessMeter | null = null;
  await mixExportAudio(opts, sources, async (sample) => {
    try {
      if (opts.shouldCancel?.()) throw new ExportCanceled();
      onMixed?.(sample.timestamp);
      const channels = sample.numberOfChannels;
      meter ??= new LoudnessMeter(sample.sampleRate, channels);
      meter.push(Array.from({ length: channels }, (_, plane) => {
        const data = new Float32Array(sample.numberOfFrames);
        sample.copyTo(data, { planeIndex: plane, format: 'f32-planar' });
        return data;
      }));
    } finally {
      sample.close();
    }
  });
  const lufs = meter ? (meter as LoudnessMeter).integrated() : -Infinity;
  return Number.isFinite(lufs) ? lufs : null;
}

async function exportMasterGainDb(opts: ClientExportOpts, sources: ExportSources, loudness: { targetLufs: number; gainDb: number }, onMixed?: (timelineSec: number) => void): Promise<number> {
  const measured = await mixLoudness(opts, sources, onMixed);
  const gainDb = measured === null ? loudness.gainDb : loudnessGainDb(measured, loudness.targetLufs) ?? loudness.gainDb;
  console.info(`[export] mix ${measured === null ? 'silent' : `${measured.toFixed(1)} LUFS`} → master ${gainDb >= 0 ? '+' : ''}${gainDb} dB for ${loudness.targetLufs} LUFS (stored ${loudness.gainDb >= 0 ? '+' : ''}${loudness.gainDb} dB)`);
  return gainDb;
}

function exportHasSound(opts: ClientExportOpts, sources: ExportSources): boolean {
  const { tones, segs, rigs, visualVideos, visualVideoKeys } = sources;
  return !!opts.audio?.length
    || tones.length > 0
    || segs.some((s) => (s.gain ?? 1) > 0 && rigs.get(s.key)?.hasSound)
    || visualVideos.some((visual) => !visual.muted && rigs.get(visualVideoKeys.get(visual.clipId)!)?.hasSound);
}

async function writeExportSound(
  opts: ClientExportOpts,
  sources: ExportSources,
  into: { native?: NativeExportJob; audioSource?: AudioSampleSource | null },
  stage: (name: ExportStage, fraction?: number) => void,
  audioRange?: { startSec: number; endSec: number },
): Promise<void> {
  const { comp } = opts;
  const { durationSec, segs, tones, visualVideos, rigs } = sources;
  const native = into.native;
  const audioSource = into.audioSource ?? null;
  const withClips = !!opts.audio?.length;
  const clipMaskBeep = [...(opts.clipMasks?.values() ?? [])].some((ranges) => ranges.some((range) => range.audio === 'beep'));
  const unencodableSource = [...rigs.values()].some((rig) => rig.audio && (![44100, 48000].includes(rig.audio.sampleRate) || rig.audio.numberOfChannels > 2));
  const needsTimelineMix = !!audioRange || !!native || exportNeedsTimelineMix({ loudness: !!comp.audioLoudness, clips: withClips, visualVideos: visualVideos.length, tones: tones.length, clipMaskBeep, unencodableSource, retimed: segs.some((segment) =>
    Math.abs(segmentSourceRate(segment, segment.timelineStart, segment.timelineEnd) - 1) > 1e-6,
  ) });
  let hostMixed = false;
  if (native?.mix && !audioRange) {
    stage('sound');
    const plan = await exportMixPlan(opts, sources);
    hostMixed = !!plan && await native.mix(plan, (fraction) => {
      stage('sound', fraction);
      if (opts.shouldCancel?.()) void native.abort().catch(() => {});
    }).catch((error: unknown) => {
      if (!opts.shouldCancel?.()) console.warn('[export] the app could not mix the sound, mixing it here', error);
      return false;
    });
    if (opts.shouldCancel?.()) throw new ExportCanceled();
  }
  const nativeSound = native && !hostMixed ? nativeSoundWriter(native) : null;
  const sound = audioSource
    ? { add: (sample: AudioSample) => audioSource.add(sample), close: async () => audioSource.close() }
    : nativeSound
      ? {
          add: (sample: AudioSample) => nativeSound.add({
            timestamp: sample.timestamp,
            sampleRate: sample.sampleRate,
            numberOfChannels: sample.numberOfChannels,
            numberOfFrames: sample.numberOfFrames,
            interleaved: () => {
              const data = new Float32Array(sample.numberOfFrames * sample.numberOfChannels);
              sample.copyTo(data, { planeIndex: 0, format: 'f32' });
              return data;
            },
          }),
          close: () => nativeSound.close(),
        }
      : null;

  const soundSpan = Math.max(0.001, audioRange ? audioRange.endSec - audioRange.startSec : durationSec);
  if (sound && needsTimelineMix) {
    stage('sound');
    const measured = !!comp.audioLoudness;
    const master = comp.audioLoudness
      ? { gainDb: await exportMasterGainDb(opts, sources, comp.audioLoudness, (sec) => stage('sound', (sec / Math.max(0.001, durationSec)) * 0.5)) }
      : undefined;
    await mixExportAudio(opts, sources, (sample) => {
      const part = sample.timestamp / soundSpan;
      stage('sound', measured ? 0.5 + part * 0.5 : part);
      return sound.add(sample).then(() => sample.close());
    }, master, audioRange);
  } else if (sound) {
    stage('sound');
    for (const s of segs) {
      const rig = rigs.get(s.key);
      const gain = s.gain ?? 1;
      if (rig?.audio && gain > 0) {
        const asink = new AudioSampleSink(rig.audio);
        const flat = gain === 1 && !s.fadeAt;
        for await (const sample of asink.samples(s.srcStart, s.srcEnd)) {
          if (opts.shouldCancel?.()) { sample.close(); throw new ExportCanceled(); }
          const base = sample.timestamp - s.srcStart;
          const out = flat ? sample : scaleAudioSample(sample, (off) => gain * (s.fadeAt ? s.fadeAt(base + off) : 1));
          out.setTimestamp(Math.max(0, s.timelineStart + (sample.timestamp - s.srcStart)));
          stage('sound', out.timestamp / soundSpan);
          await sound.add(out);
          if (out !== sample) out.close();
          sample.close();
        }
      }
    }
  }
  await sound?.close();
}

export async function clientExportSoundNative(opts: ClientExportOpts, native: NativeExportJob): Promise<void> {
  assertExportableComposition(opts.comp);
  let reported = '';
  const stage = (name: ExportStage, fraction = 0) => {
    const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
    if (reported === `${name}:${percent}`) return;
    reported = `${name}:${percent}`;
    opts.onStage?.(name, percent / 100);
  };
  const sources = await openExportSources(opts, undefined, { needVideo: false });
  try {
    if (exportHasSound(opts, sources)) await writeExportSound(opts, sources, { native }, stage);
  } finally {
    sources.dispose();
  }
}

export async function clientExportVideo(opts: ClientExportOpts): Promise<Blob> {
  return (await runClientExport(opts)) as Blob;
}

export async function clientExportVideoNative(
  opts: ClientExportOpts,
  open: (size: { width: number; height: number; fps: number }) => Promise<NativeExportJob | null>,
): Promise<NativeExportDone | null> {
  return (await runClientExport(opts, open)) as NativeExportDone | null;
}

async function runClientExport(
  opts: ClientExportOpts,
  openNative?: (size: { width: number; height: number; fps: number }) => Promise<NativeExportJob | null>,
): Promise<Blob | NativeExportDone | null> {
  const { comp } = opts;
  assertExportableComposition(comp);
  const render = await exportRenderOpts(opts.render);
  const FPS = render.fps;
  const W = comp.width;
  const H = comp.height;
  const { width: outW, height: outH } = exportFrameSize(comp, render);
  const Sx = outW / W;
  const Sy = outH / H;
  const native = openNative ? await openNative({ width: outW, height: outH, fps: FPS }) : undefined;
  if (native === null) return null;
  let reported = '';
  const stage = (name: ExportStage, fraction = 0) => {
    const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
    if (reported === `${name}:${percent}`) return;
    reported = `${name}:${percent}`;
    opts.onStage?.(name, percent / 100);
  };
  stage('preparing');
  await loadLutsFor([...videoTrackShots(comp).map((shot) => shot.filter), ...(opts.visualMediaClips ?? []).map((visual) => visual.filter)], opts.luts ? { luts: opts.luts } : null);
  const timelineSec = Math.max(0.5, opts.timelineDurationSec ?? totalDuration(comp));
  const total = exportFrameCount(timelineSec, FPS);
  const span = exportFrameSpan(total, opts.range);
  const spanStartSec = span.startFrame / FPS;
  const spanEndSec = span.endFrame / FPS;
  const overlayComp = opts.range ? compositionInRange(comp, spanStartSec, spanEndSec) : comp;
  const soundOnlyNative = !!native && SOUND_ONLY_FORMATS.has(render.format);
  const sources = await openExportSources(
    opts,
    opts.range ? { startSec: spanStartSec, endSec: spanEndSec } : undefined,
    { decodeHere: true, needVideo: !soundOnlyNative },
  ).catch(async (error: unknown) => {
    await native?.abort().catch(() => {});
    throw error;
  });
  const { shots, durationSec, segs, visualMediaClips, visualVideos, visualVideoKeys, rigs, lazyRigs, files } = sources;
  let visualImageBitmaps: Awaited<ReturnType<typeof loadVisualImageBitmaps>> | undefined;
  let overlay: Overlay;
  let sink: ExportFileSink | undefined;
  let output: Output | undefined;
  try {
    visualImageBitmaps = await loadVisualImageBitmaps(visualMediaClips);
    overlay = await createOverlay(injectPreviewRuntime(assembleHtml(overlayComp, undefined, opts.videoPlacements, opts.visualMediaClips)), W, H);
    applyPrimaryOverlayVisibility(overlay, opts.primaryVisualHidden);
  } catch (error) {
    sources.dispose();
    if (visualImageBitmaps) disposeVisualImageBitmaps(visualImageBitmaps);
    await native?.abort().catch(() => {});
    throw error;
  }
  let painter: OverlayPainter | undefined;
  let coverImage: ImageBitmap | null = null;
  let mixer: ReturnType<typeof createGlMixer> = null;
  let liveStage: TreatStages | null = null;
  let ghostStage: TreatStages | null = null;
  const visualStages = new Map<string, TreatStages>();
  const ownedCanvases: (HTMLCanvasElement | OffscreenCanvas)[] = [];
  const layerScratchImgs: HTMLImageElement[] = [];
  let pendingAdd: Promise<void> | null = null;
  let disposed = false;
  try {
    await inlineImages(overlay.root);
    painter = await overlayPainter(overlay, overlayComp, W, H, outW, outH);
    let bgCanvas: OffscreenCanvas | null = null;
    if (!isRootBackgroundDefault(overlay)) {
      bgCanvas = new OffscreenCanvas(outW, outH);
      ownedCanvases.push(bgCanvas);
      await rasterizeDataUriToCanvas(
        SVG_DATA_PREFIX + encodeURIComponent(svgOpen(W, H, outW, outH, overlay.headCss) + `<div xmlns="http://www.w3.org/1999/xhtml" id="root"></div>` + SVG_CLOSE),
        bgCanvas,
        new Image(),
      );
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    ownedCanvases.push(canvas);
    const readsPixels = !!native && !native.canvasFrame;
    const ctx = canvas.getContext('2d', readsPixels ? { willReadFrequently: true } : undefined)!;

    const mime = render.format === 'webm' ? 'video/webm' : render.format === 'mov' ? 'video/quicktime' : 'video/mp4';
    sink = native ? undefined : await openExportFileSink({ mime, extension: render.format, saveTo: opts.saveTo });
    const reserveIndex = !!sink?.streamed && render.format !== 'webm';
    const container = reserveIndex ? { fastStart: 'reserve' as const } : {};
    const outFormat = render.format === 'webm' ? new WebMOutputFormat() : render.format === 'mov' ? new MovOutputFormat(container) : new Mp4OutputFormat(container);
    output = sink ? new Output({ format: outFormat, target: sink.target }) : undefined;
    const videoSource = output ? new CanvasSource(canvas, { codec: render.format === 'webm' ? 'vp9' : 'avc', bitrate: QUALITY_HIGH }) : null;
    if (output && videoSource) output.addVideoTrack(videoSource, { frameRate: FPS, ...(reserveIndex ? { maximumPacketCount: exportVideoPacketLimit(total) } : {}) });
    const anyAudio = (!opts.range || opts.range.includeAudio === true) && exportHasSound(opts, sources);
    const audioSource = anyAudio && output ? new AudioSampleSource({ codec: render.format === 'webm' ? 'opus' : 'aac', bitrate: QUALITY_MEDIUM }) : null;
    const outDurationSec = opts.range ? Math.max(0.001, spanEndSec - spanStartSec) : durationSec;
    if (output && audioSource) output.addAudioTrack(audioSource, reserveIndex ? { maximumPacketCount: exportAudioPacketLimit(outDurationSec) } : {});
    await output?.start();
    if (anyAudio) await writeExportSound(opts, sources, { native, audioSource }, stage, opts.range?.includeAudio ? { startSec: spanStartSec, endSec: spanEndSec } : undefined);
    if (native && SOUND_ONLY_FORMATS.has(render.format)) return await native.finish();
    stage('picture');

    const segStarts = segs.map((segment) => segment.timelineStart);
    const blankSeg: ExpSeg = { srcStart: 0, srcEnd: 0, key: '__blank', timelineStart: 0, timelineEnd: 0 };
    const segAt = (te: number): { seg: ExpSeg; srcT: number } => {
      if (!segs.length) return { seg: blankSeg, srcT: 0 };
      const t = Math.max(0, te);
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i]!;
        const end = s.timelineEnd;
        if (t >= segStarts[i]! - 1e-6 && t < end - 1e-6) {
          return { seg: s, srcT: segmentSourceTimeAt(s, t, segStarts[i]!, end) };
        }
      }
      return { seg: blankSeg, srcT: 0 };
    };

    const trsX: { start: number; end: number; cut: number | null; effect: string; dir: string; preKey?: string; postKey?: string; segA?: ExpSeg; segB?: ExpSeg; split?: boolean }[] = [];
    for (const tr of opts.primaryVisualHidden ? [] : transitionWindows(opts.comp.transitions, shots, opts.videoPlacements)) {
      if (opts.range && (tr.end < spanStartSec - 1 / FPS || tr.start > spanEndSec)) continue;
      if (tr.cut == null) {
        trsX.push({ start: tr.start, end: tr.end, cut: null, effect: tr.effect, dir: tr.dir });
        continue;
      }
      let iB = -1;
      for (let bi = 1; bi < segs.length; bi++) {
        if (Math.abs(segStarts[bi]! - tr.cut) < 0.05) {
          iB = bi;
          break;
        }
      }
      if (iB < 1) continue;
      const segA = segs[iB - 1]!;
      const segB = segs[iB]!;
      const fA = files.get(segA.key);
      const fB = files.get(segB.key);
      if (!fA || !fB) continue;
      const preKey = `g_pre_${trsX.length}`;
      const postKey = `g_post_${trsX.length}`;
      const rateA = segmentSourceRate(segA, segA.timelineStart, segA.timelineEnd);
      const rateB = segmentSourceRate(segB, segB.timelineStart, segB.timelineEnd);
      lazyRigs.set(preKey, { file: fB, from: Math.max(0, segB.srcStart - (tr.cut - tr.start) * rateB), to: segB.srcStart + 0.2 * rateB, decodeHere: true, needAudio: false });
      lazyRigs.set(postKey, { file: fA, from: Math.max(0, segA.srcEnd - 0.1 * rateA), to: segA.srcEnd + (tr.end - tr.cut + 0.2) * rateA, decodeHere: true, needAudio: false });
      trsX.push({ start: tr.start, end: tr.end, cut: tr.cut, effect: tr.effect, dir: tr.dir, preKey, postKey, segA, segB, split: isSourceSplit(segA, segB, fA === fB) });
    }

    const openingRigs = new Map<string, Promise<SourceRig | undefined>>();
    const ensureRig = (key: string): Promise<SourceRig | undefined> => {
      const existing = rigs.get(key);
      if (existing) return Promise.resolve(existing);
      const inflight = openingRigs.get(key);
      if (inflight) return inflight;
      const spec = lazyRigs.get(key);
      if (!spec) return Promise.resolve(undefined);
      const promise = openSource(spec.file, spec.from, spec.to, { decodeHere: spec.decodeHere, needAudio: spec.needAudio })
        .then((opened) => {
          if (disposed) {
            disposeSourceRig(opened);
            return undefined;
          }
          rigs.set(key, opened);
          lazyRigs.delete(key);
          return opened;
        })
        .finally(() => {
          openingRigs.delete(key);
        });
      openingRigs.set(key, promise);
      return promise;
    };

    const needsBlur = spineBlurred(comp);
    const blurC = needsBlur ? new OffscreenCanvas(outW, outH) : null;
    const bctx = blurC ? blurC.getContext('2d')! : null;
    if (blurC) ownedCanvases.push(blurC);

    const hasTransitions = trsX.length > 0;
    const hasHandover = trsX.some((x) => x.cut != null);
    const vidC = hasTransitions ? new OffscreenCanvas(outW, outH) : null;
    const vctx = vidC ? vidC.getContext('2d')! : null;
    const liveC = hasTransitions ? new OffscreenCanvas(outW, outH) : null;
    const lctx = liveC ? liveC.getContext('2d')! : null;
    const ghostC = hasHandover ? new OffscreenCanvas(outW, outH) : null;
    const gctx = ghostC ? ghostC.getContext('2d')! : null;
    if (vidC) ownedCanvases.push(vidC);
    if (liveC) ownedCanvases.push(liveC);
    if (ghostC) ownedCanvases.push(ghostC);
    mixer = hasTransitions ? createGlMixer(outW, outH) : null;
    liveStage = treatStages();
    ghostStage = hasHandover ? treatStages() : null;

    const lastUse = new Map<string, number>();
    for (let si = 0; si < segs.length; si++) {
      const end = segs[si]!.timelineEnd;
      lastUse.set(segs[si]!.key, Math.max(lastUse.get(segs[si]!.key) ?? 0, end));
    }
    const visualStageLastUse = new Map<string, number>();
    for (const visual of visualVideos) {
      lastUse.set(visualVideoKeys.get(visual.clipId)!, visual.endSec);
      visualStageLastUse.set(visual.clipId, visual.endSec);
    }
    for (const x of trsX) {
      if (x.preKey) lastUse.set(x.preKey, x.end);
      if (x.postKey) lastUse.set(x.postKey, x.end);
    }

    const visualLayers = browserVisualLayerPlan(overlayComp, visualMediaClips, opts.videoPlacements);
    const htmlLayers = visualLayers.filter((layer): layer is Extract<CompositionVisualLayer, { kind: 'html' }> => layer.kind === 'html');
    const htmlLayerElements = htmlLayers.map((layer) => (
      layer.blocks
        ? layer.blocks.map((block) => overlay.doc.getElementById(block.id)).filter((element): element is HTMLElement => !!element)
        : [...overlay.root.children] as HTMLElement[]
    ));
    const rootOpen = overlayRootOpenTag(overlay.root);
    const layerCanvases = htmlLayers.map<OffscreenCanvas | null>(() => null);
    for (let index = 0; index < htmlLayers.length; index += 1) layerScratchImgs.push(new Image());
    const lastSerials = htmlLayers.map(() => '');
    const layerHasContent = htmlLayers.map(() => false);
    const clearRenderCache = (native as (NativeExportJob & { clearCache?: () => void }) | undefined)?.clearCache;
    let hotRasterSinceClear = 0;
    const tm = { prep: 0, raster: 0, video: 0, draw: 0, enc: 0, rasterN: 0 };
    const expT0 = performance.now();
    coverImage = opts.cover && span.startFrame === 0 ? await createImageBitmap(opts.cover) : null;
    const coverFrames = Math.max(1, Math.round(EXPORT_COVER_SEC * FPS));
    const spanFrames = span.endFrame - span.startFrame;
    for (let i = span.startFrame; i < span.endFrame; i++) {
      if (opts.shouldCancel?.()) throw new ExportCanceled();
      const t = i / FPS;
      const tPrep = performance.now();
      overlay.win.__hfPreview!.seekTimelines(t);
      const { seg, srcT } = segAt(t);
      const spineState = readSpineState(overlay.win);
      const visiblePerLayer = htmlLayerElements.map((elements) => elements.filter((element) => element.style.visibility !== 'hidden'));
      const serials = visiblePerLayer.map((visible) => serializeVisibleOverlayElements(rootOpen, overlay.doc, visible));
      tm.prep += performance.now() - tPrep;
      const overlayP = Promise.all(serials.map((serial, index) => {
        if (!serial) {
          layerHasContent[index] = false;
          return Promise.resolve();
        }
        const hot = serial !== lastSerials[index] || !layerHasContent[index];
        if (!hot) return Promise.resolve();
        tm.rasterN++;
        const s0 = performance.now();
        let target = layerCanvases[index];
        if (!target) {
          target = new OffscreenCanvas(outW, outH);
          layerCanvases[index] = target;
          ownedCanvases.push(target);
        }
        return painter!.paint(serial, visiblePerLayer[index]!, target, layerScratchImgs[index]!)
          .then(() => {
            layerHasContent[index] = true;
            hotRasterSinceClear += 1;
            tm.raster += performance.now() - s0;
          });
      }));

      const tr = trsX.find((x) => t >= x.start && t <= x.end) ?? null;
      const handover = tr && tr.cut != null ? tr : null;
      const pre = handover ? t < handover.cut! : false;
      const gseg = handover ? (pre ? handover.segB! : handover.segA!) : null;
      const gKey = handover ? (pre ? handover.preKey! : handover.postKey!) : null;
      const gRate = gseg ? segmentSourceRate(gseg, gseg.timelineStart, gseg.timelineEnd) : 1;
      const gSrcT = handover && gseg
        ? transitionHandleTime(pre ? 'pre' : 'post', gseg, pre ? handover.cut! - t : t - handover.cut!, gRate, !!handover.split)
        : 0;
      const visualSamplesP = Promise.all(visualVideos.map(async (visual) => {
        if (t < visual.startSec - 1e-6 || t >= visual.endSec - 1e-6) return null;
        const key = visualVideoKeys.get(visual.clipId)!;
        const visualRig = rigs.get(key) ?? (lazyRigs.has(key) || openingRigs.has(key) ? await ensureRig(key) : undefined);
        if (!visualRig) return null;
        const segment = { srcStart: visual.sourceInSec, srcEnd: visual.sourceOutSec };
        const visualSrcT = segmentSourceTimeAt(segment, t, visual.startSec, visual.endSec);
        const visualSample = await sampleAt(visualRig, visualSrcT);
        return visualSample ? {
          clipId: visual.clipId,
          sourceWidth: visualRig.sw,
          sourceHeight: visualRig.sh,
          sample: visualSample,
          ...(visualRig.fullRange ? { fullRange: true } : {}),
        } : null;
      }));
      const v0 = performance.now();
      const sampleP = !opts.primaryVisualHidden
        ? (() => {
            const existing = rigs.get(seg.key);
            if (existing) return sampleAt(existing, srcT).then((s) => ((tm.video += performance.now() - v0), s));
            if (!lazyRigs.has(seg.key) && !openingRigs.has(seg.key)) return null;
            return ensureRig(seg.key).then((opened) => (opened ? sampleAt(opened, srcT).then((s) => ((tm.video += performance.now() - v0), s)) : null));
          })()
        : null;
      const gSampleP = gKey
        ? (() => {
            const existing = rigs.get(gKey);
            if (existing) return sampleAt(existing, gSrcT);
            if (!lazyRigs.has(gKey) && !openingRigs.has(gKey)) return null;
            return ensureRig(gKey).then((opened) => (opened ? sampleAt(opened, gSrcT) : null));
          })()
        : null;
      const [, sample, gSample, visualSamples] = await Promise.all([
        overlayP,
        sampleP,
        gSampleP,
        visualSamplesP,
      ]);
      if (hotRasterSinceClear >= 48) {
        hotRasterSinceClear = 0;
        clearRenderCache?.();
      }
      const rig = rigs.get(seg.key);
      const gRig = gKey ? rigs.get(gKey) : undefined;
      for (let layerIndex = 0; layerIndex < serials.length; layerIndex++) {
        lastSerials[layerIndex] = serials[layerIndex]!;
      }
      const paintLayer = (
        tc: OffscreenCanvasRenderingContext2D,
        smp: Drawable,
        rg: SourceRig,
        layerSeg: ExpSeg,
        stageOf: TreatStages,
      ) => {
        const shown = treatedDrawable(smp, rg.sw, rg.sh, colorForRange(layerSeg.color, !!rg.fullRange), t - layerSeg.timelineStart, stageOf);
        const { region } = spinePictureDraw(spineState, { width: rg.sw, height: rg.sh }, { width: W, height: H });
        const rect = regionPlacement({ window: { x: 0, y: 0, w: outW, h: outH }, region }, rg.sw, rg.sh);
        tc.setTransform(1, 0, 0, 1, 0, 0);
        tc.clearRect(0, 0, outW, outH);
        shown.draw(tc, rect.x, rect.y, rect.w, rect.h);
        return shown;
      };
      const [live, ghost] = await Promise.all([
        sample && rig ? portraitDrawable(sample, rig.sw, rig.sh, seg.color, portraitKey(seg.key, srcT)) : null,
        handover && gSample && gRig && gseg ? portraitDrawable(gSample, gRig.sw, gRig.sh, gseg.color, portraitKey(gKey ?? '', gSrcT)) : null,
      ]);
      try {
        if (bctx && blurC) {
          bctx.setTransform(1, 0, 0, 1, 0, 0);
          bctx.clearRect(0, 0, outW, outH);
        }
        let blurred = false;
        let directShown: Drawable | null = null;
        if (tr && lctx && vctx && liveC && vidC) {
          lctx.setTransform(1, 0, 0, 1, 0, 0);
          lctx.clearRect(0, 0, outW, outH);
          vctx.setTransform(1, 0, 0, 1, 0, 0);
          vctx.clearRect(0, 0, outW, outH);
          if (live && rig) {
            const shown = paintLayer(lctx, live.drawable, rig, seg, liveStage);
            if (needsBlur && bctx) {
              bctx.setTransform(Sx, 0, 0, Sy, 0, 0);
              paintBlurredBackdrop(bctx, shown, rig.sw, rig.sh, { x: 0, y: 0, width: W, height: H }, Sx);
              bctx.setTransform(1, 0, 0, 1, 0, 0);
              blurred = true;
            }
          }
          let ghostReady = false;
          if (handover && gctx && ghostStage) {
            gctx.setTransform(1, 0, 0, 1, 0, 0);
            gctx.clearRect(0, 0, outW, outH);
            if (ghost && gRig && gseg) {
              paintLayer(gctx, ghost.drawable, gRig, gseg, ghostStage);
              ghostReady = true;
            }
          }
          let mixed = false;
          if (mixer && (ghostReady || !handover)) {
            const p = Math.min(1, Math.max(0, (t - tr.start) / Math.max(1e-3, tr.end - tr.start)));
            const F = !handover ? liveC : pre ? liveC : ghostC!;
            const T = !handover ? liveC : pre ? ghostC! : liveC;
            const staticFrame = !spineState?.box && !spineState?.crop && !spineState?.radius;
            const liveKey = sample && staticFrame && !seg.color?.effects?.length && !seg.color?.portrait
              ? `l:${seg.key}:${seg.timelineStart}:${sample.timestamp}`
              : `l:${i}`;
            const ghostKey = gSample && gseg && staticFrame && !gseg.color?.effects?.length && !gseg.color?.portrait
              ? `g:${gKey ?? ''}:${gseg.timelineStart}:${gSample.timestamp}`
              : `g:${i}`;
            const fromKey = !handover ? liveKey : pre ? liveKey : ghostKey;
            const toKey = !handover ? liveKey : pre ? ghostKey : liveKey;
            const [dx, dy] = glDirection(tr.dir as TransitionDirection);
            mixed = mixer.render(F, T, tr.effect, p, dx, dy, fromKey, toKey);
          }
          const spineWindow = spinePictureDraw(spineState, { width: W, height: H }, { width: W, height: H });
          vctx.save();
          vctx.setTransform(Sx, 0, 0, Sy, 0, 0);
          clipToWindow(vctx, spineWindow);
          vctx.drawImage(mixed && mixer ? mixer.canvas : liveC, 0, 0, outW, outH, spineWindow.window.x, spineWindow.window.y, spineWindow.window.w, spineWindow.window.h);
          vctx.restore();
        } else if (live && rig) {
          directShown = treatedDrawable(live.drawable, rig.sw, rig.sh, colorForRange(seg.color, !!rig.fullRange), t - seg.timelineStart, liveStage);
          if (needsBlur && bctx) {
            bctx.setTransform(Sx, 0, 0, Sy, 0, 0);
            paintBlurredBackdrop(bctx, directShown, rig.sw, rig.sh, { x: 0, y: 0, width: W, height: H }, Sx);
            bctx.setTransform(1, 0, 0, 1, 0, 0);
            blurred = true;
          }
        }
        const videoLayers = new Map<string, SampledVisualVideo>();
        for (const layer of visualSamples) {
          if (!layer) continue;
          videoLayers.set(layer.clipId, layer);
        }

        const releasePortraits = await prepareVisualPortraits(visualMediaClips, videoLayers, t);
        const releaseMattes = await prepareVisualPersonMattes(visualMediaClips, videoLayers, t);
        gradeVisualVideos(visualMediaClips, videoLayers, t, visualStages);
        try {
          const d0 = performance.now();
          if (bgCanvas) {
            paintExportFrameBase(ctx, outW, outH, bgCanvas, blurred ? blurC! : undefined);
          } else {
            resetExportFrameGround(ctx, outW, outH);
            if (blurred && blurC) ctx.drawImage(blurC, 0, 0);
          }
          eachVisualLayer(visualLayers, {
            spine: () => {
              if (tr && vidC) {
                ctx.drawImage(vidC, 0, 0);
              } else if (directShown && rig) {
                const draw = spinePictureDraw(spineState, { width: rig.sw, height: rig.sh }, { width: W, height: H });
                const rect = regionPlacement(draw, rig.sw, rig.sh);
                ctx.save();
                ctx.setTransform(Sx, 0, 0, Sy, 0, 0);
                clipToWindow(ctx, draw);
                directShown.draw(ctx, rect.x, rect.y, rect.w, rect.h);
                ctx.restore();
              }
            },
            media: (layer) => drawSupplementalVisualMedia({
              ctx,
              visuals: layer.visuals,
              timelineTime: t,
              imageBitmaps: visualImageBitmaps,
              videoSamples: videoLayers,
              targetWidth: W,
              targetHeight: H,
              scaleX: Sx,
              scaleY: Sy,
            }),
            html: (index) => {
              const layerCanvas = layerHasContent[index] ? layerCanvases[index] : null;
              if (layerCanvas) ctx.drawImage(layerCanvas, 0, 0);
            },
          });
          tm.draw += performance.now() - d0;
        } finally { releaseMattes(); releasePortraits(); }
      } finally {
        live?.release();
        ghost?.release();
      }
      if (coverImage) {
        paintCover(ctx, coverImage, outW, outH);
        if (i + 1 >= coverFrames) { coverImage.close(); coverImage = null; }
      }
      const e0 = performance.now();
      if (pendingAdd) {
        await pendingAdd;
        pendingAdd = null;
      }
      pendingAdd = !native
        ? videoSource!.add((i - span.startFrame) / FPS, 1 / FPS)
        : native.canvasFrame
          ? native.canvasFrame(canvas)
          : native.frame(new Uint8Array(ctx.getImageData(0, 0, outW, outH).data.buffer));
      tm.enc += performance.now() - e0;
      if (i % FPS === 0) {
        for (const [key, r2] of rigs) {
          const lu = lastUse.get(key);
          if (lu !== undefined && t > lu + 0.5) {
            disposeSourceRig(r2);
            rigs.delete(key);
          }
        }
        for (const [clipId, stageOf] of visualStages) {
          const lu = visualStageLastUse.get(clipId);
          if (lu !== undefined && t > lu + 0.5) {
            releaseTreatStages(stageOf);
            visualStages.delete(clipId);
          }
        }
      }
      opts.onProgress?.(i + 1 - span.startFrame, spanFrames);
    }
    if (pendingAdd) {
      await pendingAdd;
      pendingAdd = null;
    }
    {
      const wall = (performance.now() - expT0) / 1000;
      const pct = (x: number) => `${Math.round((x / 1000 / wall) * 100)}%`;
      console.info(
        `[export] ${spanFrames} frames${opts.range ? ` (${span.startFrame}–${span.endFrame} of ${total})` : ''}/${(spanFrames / FPS).toFixed(1)}s → ${wall.toFixed(1)}s (${(spanFrames / FPS / wall).toFixed(2)}x) · ` +
          `raster ${pct(tm.raster)} (hot passes ${tm.rasterN}) · fetch ${pct(tm.video)} · layout ${pct(tm.prep)} · draw ${pct(tm.draw)} · encoder wait ${pct(tm.enc)}`,
      );
    }

    if (native) return await native.finish();
    await output!.finalize();
    return await sink!.finish();
  } catch (error) {
    if (pendingAdd) await pendingAdd.catch(() => {});
    if (output && output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    await sink?.discard();
    await native?.abort().catch(() => {});
    throw error;
  } finally {
    disposed = true;
    if (coverImage) { coverImage.close(); coverImage = null; }
    mixer?.dispose();
    if (liveStage) releaseTreatStages(liveStage);
    if (ghostStage) releaseTreatStages(ghostStage);
    for (const stageOf of visualStages.values()) releaseTreatStages(stageOf);
    visualStages.clear();
    for (const owned of ownedCanvases) shrinkCanvas(owned);
    ownedCanvases.length = 0;
    for (const img of layerScratchImgs) img.removeAttribute('src');
    layerScratchImgs.length = 0;
    clearBackdropSamples();
    painter?.dispose();
    releaseExportVisualScratch();
    releasePortraitNode();
    releaseColorNode();
    releasePictureEffectNode();
    sources.dispose();
    disposeVisualImageBitmaps(visualImageBitmaps);
    overlay.dispose();
  }
}


export interface GraphicRenderJob {
  blockId: string;
  startSec: number;
  durationSec: number;
}

export async function renderGraphicFramesPng(opts: {
  comp: Composition;
  jobs: readonly GraphicRenderJob[];
  fps: number;
  onGraphic: (blockId: string, frames: Uint8Array[]) => Promise<void> | void;
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
}): Promise<void> {
  const { comp, fps } = opts;
  assertExportableComposition(comp);
  const W = comp.width;
  const H = comp.height;
  const overlay = await createOverlay(injectPreviewRuntime(assembleHtml(comp)), W, H);
  let painter: OverlayPainter | undefined;
  let canvas: HTMLCanvasElement | undefined;
  const scratchImg = new Image();
  try {
    await inlineImages(overlay.root);
    painter = await overlayPainter(overlay, comp, W, H, W, H);
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const rootOpen = overlayRootOpenTag(overlay.root);
    const total = opts.jobs.reduce((sum, job) => sum + Math.max(1, Math.round(job.durationSec * fps)), 0);
    let done = 0;
    for (const job of opts.jobs) {
      const count = Math.max(1, Math.round(job.durationSec * fps));
      const frames: Uint8Array[] = [];
      let lastMarkup = '';
      for (let i = 0; i < count; i += 1) {
        if (opts.shouldCancel?.()) throw new ExportCanceled();
        overlay.win.__hfPreview!.seekTimelines(job.startSec + i / fps);
        const visible = browserOverlayElements(overlay.root, overlay.doc, [{ id: job.blockId }]);
        const markup = serializeVisibleOverlayElements(rootOpen, overlay.doc, visible);
        if (markup === lastMarkup && frames.length) {
          frames.push(frames[frames.length - 1]!);
        } else {
          lastMarkup = markup;
          if (markup) {
            await painter.paint(markup, visible, canvas, scratchImg);
          } else {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, W, H);
          }
          const png = await new Promise<Blob>((resolve, reject) => canvas!.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))), 'image/png'));
          frames.push(new Uint8Array(await png.arrayBuffer()));
        }
        done += 1;
        opts.onProgress?.(done, total);
      }
      await opts.onGraphic(job.blockId, frames);
    }
  } finally {
    scratchImg.removeAttribute('src');
    painter?.dispose();
    shrinkCanvas(canvas);
    overlay.dispose();
  }
}
