import { studioProviders } from '@pireel/studio-engine/providers';
import { personCutoutFrame } from './person-cutout-frame';

type Cutout = 'person' | 'subject';

export function alphaBounds(rgba: Uint8ClampedArray, width: number, height: number, what: Cutout = 'person') {
  let left = width, top = height, right = -1, bottom = -1, count = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (rgba[(y * width + x) * 4 + 3] < 32) continue;
    count++; left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (count > width * height * .98) throw Error(`Mask did not separate a ${what} from the background; use the original photo.`);
  if (count < width * height * .005) throw Error(`No usable ${what} mask; use the original photo.`);
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

async function subjectCutoutFrame(frame: ImageBitmap): Promise<ImageBitmap> {
  let mask: ImageBitmap | null = null;
  try {
    mask = await studioProviders().subjectCutout(frame);
    if (!mask) throw Error('No subject found in this photo; use the original photo.');
    const canvas = new OffscreenCanvas(frame.width, frame.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Image preparation canvas unavailable');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(frame, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0, frame.width, frame.height);
    return canvas.transferToImageBitmap();
  } finally { mask?.close(); frame.close(); }
}

async function prepareCutout(file: File, what: Cutout) {
  const original = await createImageBitmap(file);
  if (original.width * original.height > 32_000_000) {
    original.close();
    throw Error('Image exceeds the 32 megapixel preparation budget; use a smaller original photo.');
  }
  const alpha = what === 'person' ? await personCutoutFrame(original) : await subjectCutoutFrame(original);
  try {
    const canvas = new OffscreenCanvas(alpha.width, alpha.height), ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Image preparation canvas unavailable');
    ctx.drawImage(alpha, 0, 0);
    const bounds = alphaBounds(ctx.getImageData(0, 0, alpha.width, alpha.height).data, alpha.width, alpha.height, what);
    const cropped = new OffscreenCanvas(bounds.width, bounds.height), out = cropped.getContext('2d');
    if (!out) throw Error('Image preparation canvas unavailable');
    out.drawImage(alpha, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
    return { file: new File([await cropped.convertToBlob({ type: 'image/png' })], `${what}-cutout.png`, { type: 'image/png' }), width: bounds.width, height: bounds.height, bounds };
  } finally { alpha.close(); }
}

export const preparePersonImage = (file: File) => prepareCutout(file, 'person');

export const prepareSubjectImage = (file: File) => prepareCutout(file, 'subject');
