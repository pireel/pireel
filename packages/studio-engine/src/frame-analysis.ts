import { GRID_H, GRID_W, type FacesFrame, type NRect } from './geometry-math';
import { isMouthVisiblyOpen, type EditorialFaceObservation } from './mouth-state';
import { frameStabilityScore, type FrameMotionVector, type FrameQualityObservation } from './visual-quality';

export interface Rgba { data: Uint8Array | Uint8ClampedArray; width: number; height: number }

export type CropScale = (image: Rgba, x: number, y: number, w: number, h: number, width: number, height: number) => Rgba;

export interface FaceBox { originX: number; originY: number; width: number; height: number; score: number }

export interface FaceReading {
  lipApertureRatio: number | null;
  lipGapToFaceHeight: number | null;
  jawOpen: number | null;
  yaw: number | null;
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export const MESH_JAW_OPEN = 25;

export function readingFromMesh(at: (index: number) => { x: number; y: number } | undefined, jawOpen: number | null): FaceReading {
  const upper = at(13), lower = at(14), left = at(78), right = at(308), top = at(10), chin = at(152);
  const gap = upper && lower ? distance(upper, lower) : null;
  const width = left && right ? distance(left, right) : 0;
  const height = top && chin ? distance(top, chin) : 0;
  const nose = at(1), leftCheek = at(234), rightCheek = at(454);
  const toLeft = nose && leftCheek ? distance(nose, leftCheek) : 0;
  const toRight = nose && rightCheek ? distance(nose, rightCheek) : 0;
  return {
    lipApertureRatio: gap != null && width > 0.001 ? gap / width : null,
    lipGapToFaceHeight: gap != null && height > 0.001 ? gap / height : null,
    jawOpen,
    yaw: toLeft + toRight > 0.001 ? (toLeft - toRight) / (toLeft + toRight) : null,
  };
}

export interface FaceScanModels {
  editorial: (image: Rgba) => Promise<FaceBox[]>;
  read: ((face: Rgba) => Promise<FaceReading | null>) | null;
}

export const EDITORIAL_FACE_LONG_EDGE = 720;
export const PEOPLE_FACE_LONG_EDGE = 1280;
export const FACE_CROP_SIZE = 256;
const PEOPLE_FACE_MIN_SCORE = 0.6;
const LOOK_COLUMNS = 4;
const LOOK_ROWS = 6;

interface PixelFaceBox { x: number; y: number; w: number; h: number; area: number }

export function expandedSquareCrop(box: { x: number; y: number; w: number; h: number }, width: number, height: number): { x: number; y: number; size: number } {
  const desired = Math.min(Math.max(box.w, box.h) * 1.8, width, height);
  const centerX = box.x + box.w / 2;
  const centerY = box.y + box.h / 2;
  return {
    x: Math.max(0, Math.min(width - desired, centerX - desired / 2)),
    y: Math.max(0, Math.min(height - desired, centerY - desired / 2)),
    size: desired,
  };
}

const boxes = (found: FaceBox[], frame: Rgba, minScore = 0): PixelFaceBox[] =>
  found.flatMap((box): PixelFaceBox[] => box.width <= 0 || box.height <= 0 || box.score < minScore ? [] : [{ x: box.originX, y: box.originY, w: box.width, h: box.height, area: (box.width * box.height) / Math.max(1, frame.width * frame.height) }])
    .sort((left, right) => right.area - left.area);

export async function mouthObservation(timeSec: number, frame: Rgba, models: FaceScanModels & { read: NonNullable<FaceScanModels['read']> }, crop: CropScale): Promise<EditorialFaceObservation> {
  const found = boxes(await models.editorial(frame), frame);
  const primary = found[0];
  const prominentFloor = primary ? Math.max(0.0015, primary.area * 0.3) : Infinity;
  const prominentFaceCount = found.filter((box) => box.area >= prominentFloor).length;
  const backgroundFaceCount = Math.max(0, found.length - prominentFaceCount);
  if (!primary) {
    return { timeSec, faceDetected: false, mouthReadable: false, jawOpenScore: null, lipApertureRatio: null, visiblyOpen: false, prominentFaceCount: 0, backgroundFaceCount };
  }
  const square = expandedSquareCrop(primary, frame.width, frame.height);
  const reading = await models.read(crop(frame, square.x, square.y, square.size, square.size, FACE_CROP_SIZE, FACE_CROP_SIZE));
  const signals = { jawOpenScore: reading?.jawOpen ?? null, lipApertureRatio: reading?.lipApertureRatio ?? null };
  return {
    timeSec,
    faceDetected: true,
    mouthReadable: Boolean(reading),
    ...signals,
    visiblyOpen: isMouthVisiblyOpen(signals),
    prominentFaceCount,
    backgroundFaceCount,
    faceHeight: primary.h / frame.height,
    yaw: reading?.yaw ?? null,
  };
}

export async function facesFrame(t: number, frame: Rgba, models: FaceScanModels, crop: CropScale): Promise<FacesFrame> {
  const found = boxes(await models.editorial(frame), frame, PEOPLE_FACE_MIN_SCORE);
  const floor = found[0] ? Math.max(0.0015, found[0].area * 0.3) : Infinity;
  const kept = found.filter((entry) => entry.area >= floor).slice(0, 4);
  const faces: FacesFrame['faces'] = [];
  for (const box of kept) {
    const lookX = Math.max(0, box.x - box.w * 0.25), lookY = Math.max(0, box.y - box.h * 0.4);
    const lookW = Math.min(frame.width - lookX, box.w * 1.5), lookH = Math.min(frame.height - lookY, box.h * 2.6);
    const grid = crop(frame, lookX, lookY, lookW, lookH, LOOK_COLUMNS, LOOK_ROWS).data;
    const look = Array.from({ length: LOOK_COLUMNS * LOOK_ROWS }, (_, cell) => [grid[cell * 4]!, grid[cell * 4 + 1]!, grid[cell * 4 + 2]!]).flat();
    let mouth: number | null = null;
    if (models.read && kept.length > 1) {
      const square = expandedSquareCrop(box, frame.width, frame.height);
      const reading = await models.read(crop(frame, square.x, square.y, square.size, square.size, FACE_CROP_SIZE, FACE_CROP_SIZE));
      mouth = reading ? (reading.lipGapToFaceHeight ?? reading.jawOpen) : null;
    }
    faces.push({ x: box.x / frame.width, y: box.y / frame.height, w: box.w / frame.width, h: box.h / frame.height, mouth, look });
  }
  return { t, faces };
}

export interface GeometryModels {
  geometry: (image: Rgba) => Promise<FaceBox[]>;
  segment: (image: Rgba) => Promise<(x: number, y: number) => number>;
}

export const GEOMETRY_FPS = 2;
export const GEOMETRY_MAX_FRAMES = 420;
export const GEOMETRY_LONG_EDGE = 256;

export function geometryStamps(durationSec: number): number[] {
  const stamps: number[] = [];
  const step = Math.max(1 / GEOMETRY_FPS, durationSec / GEOMETRY_MAX_FRAMES);
  for (let t = 0; t < durationSec && stamps.length < GEOMETRY_MAX_FRAMES; t += step) stamps.push(t);
  return stamps;
}

const SEG_THRESHOLD = 0.4;

export async function geometryFrame(frame: Rgba, models: GeometryModels): Promise<{ face: NRect | null; occ: Uint8Array }> {
  const { width: cw, height: ch } = frame;
  const occ = new Uint8Array(GRID_W * GRID_H);
  try {
    const at = await models.segment(frame);
    for (let gy = 0; gy < GRID_H; gy++) {
      const py = Math.min(ch - 1, Math.floor(((gy + 0.5) / GRID_H) * ch));
      for (let gx = 0; gx < GRID_W; gx++) {
        const px = Math.min(cw - 1, Math.floor(((gx + 0.5) / GRID_W) * cw));
        if (at(px, py) > SEG_THRESHOLD) occ[gy * GRID_W + gx] = 1;
      }
    }
  } catch {
  }
  let face: NRect | null = null;
  try {
    const b = (await models.geometry(frame))[0];
    if (b) face = { x: b.originX / cw, y: b.originY / ch, w: b.width / cw, h: b.height / ch };
  } catch {
  }
  return { face, occ };
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

export function horizontalSubjectCenteredness(occ: Uint8Array, face: NRect | null): number | null {
  let sum = 0;
  let weightedX = 0;
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const value = occ[y * GRID_W + x] ?? 0;
      sum += value;
      weightedX += value * ((x + 0.5) / GRID_W);
    }
  }
  const centerX = sum > 0 ? weightedX / sum : face ? face.x + face.w / 2 : null;
  if (centerX == null) return null;
  return clamp01(1 - Math.abs(centerX - 0.5) / 0.38);
}

export function geometryQuality(
  timeSec: number,
  measured: { sharpness: number; exposure: number; stability: number },
  inferred: { face: NRect | null; occ: Uint8Array } | null,
): FrameQualityObservation {
  const base = { timeSec, sharpness: measured.sharpness, exposure: measured.exposure, stability: measured.stability };
  if (!inferred) return base;
  const occupancy = inferred.occ.reduce((sum, value) => sum + value, 0) / (GRID_W * GRID_H);
  const subjectCenteredness = horizontalSubjectCenteredness(inferred.occ, inferred.face);
  return { ...base, subjectPresence: inferred.face ? 1 : clamp01(occupancy / 0.12), ...(subjectCenteredness == null ? {} : { subjectCenteredness }) };
}

export const QUALITY_LONG_EDGE = 64;

export function measureFrameQuality(
  small: Rgba,
  previousLuma: Float32Array | null,
  previousMotion: FrameMotionVector | null,
): { sharpness: number; exposure: number; stability: number; luma: Float32Array; motion: FrameMotionVector | null; mean: number; change: number | null } {
  const { data: rgba, width, height } = small;
  const luma = new Float32Array(width * height);
  let sum = 0;
  let sumSq = 0;
  let clipped = 0;
  for (let i = 0; i < luma.length; i++) {
    const offset = i * 4;
    const value = ((rgba[offset] ?? 0) * 0.2126 + (rgba[offset + 1] ?? 0) * 0.7152 + (rgba[offset + 2] ?? 0) * 0.0722) / 255;
    luma[i] = value;
    sum += value;
    sumSq += value * value;
    if (value < 0.025 || value > 0.975) clipped += 1;
  }
  const mean = sum / Math.max(1, luma.length);
  const deviation = Math.sqrt(Math.max(0, sumSq / Math.max(1, luma.length) - mean * mean));
  let lapSum = 0;
  let lapSq = 0;
  let lapCount = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = (luma[i - 1] ?? 0) + (luma[i + 1] ?? 0) + (luma[i - width] ?? 0) + (luma[i + width] ?? 0) - 4 * (luma[i] ?? 0);
      lapSum += lap;
      lapSq += lap * lap;
      lapCount += 1;
    }
  }
  const lapMean = lapSum / Math.max(1, lapCount);
  const lapVariance = Math.max(0, lapSq / Math.max(1, lapCount) - lapMean * lapMean);
  const sharpness = clamp01((Math.sqrt(lapVariance) - 0.012) / 0.16);
  const center = mean < 0.18 ? clamp01(mean / 0.18) : mean > 0.82 ? clamp01((1 - mean) / 0.18) : 1;
  const contrast = clamp01(deviation / 0.16);
  const exposure = clamp01(center * 0.58 + contrast * 0.42 - (clipped / Math.max(1, luma.length)) * 1.5);

  let stability = 1;
  let motion: FrameMotionVector | null = null;
  let change: number | null = null;
  if (previousLuma && previousLuma.length === luma.length) {
    let bestDx = 0;
    let bestDy = 0;
    let bestError = Infinity;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        let error = 0;
        let count = 0;
        for (let y = 4; y < height - 4; y += 2) {
          for (let x = 4; x < width - 4; x += 2) {
            error += Math.abs((luma[y * width + x] ?? 0) - (previousLuma[(y + dy) * width + x + dx] ?? 0));
            count += 1;
          }
        }
        const normalized = error / Math.max(1, count);
        if (normalized < bestError) {
          bestError = normalized;
          bestDx = dx;
          bestDy = dy;
        }
      }
    }
    motion = { dx: bestDx, dy: bestDy };
    stability = frameStabilityScore(motion, previousMotion, bestError);
    change = bestError;
  }
  return { sharpness, exposure, stability, luma, motion, mean, change };
}
