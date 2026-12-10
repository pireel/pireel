import { OBJECT_MATTE_SIZE } from '@pireel/studio-engine/object-matte';
import { disposeSourceRig, openSource, sampleAt } from './export-video-source';

const SIDE = 720;

export async function sourcePicture(file: File, srcT: number, alpha: Uint8Array | null): Promise<{ dataUrl: string; width: number; height: number }> {
  const rig = await openSource(file, Math.max(0, srcT - 0.2), srcT);
  try {
    const sample = await sampleAt(rig, srcT);
    if (!sample) throw new Error('the picture at that moment could not be read');
    const scale = Math.min(1, SIDE / Math.max(rig.sw, rig.sh));
    const width = Math.round(rig.sw * scale);
    const height = Math.round(rig.sh * scale);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    sample.draw(ctx, 0, 0, width, height);
    if (alpha) {
      const tint = new OffscreenCanvas(OBJECT_MATTE_SIZE, OBJECT_MATTE_SIZE);
      const tctx = tint.getContext('2d');
      if (tctx) {
        const pixels = new Uint8ClampedArray(OBJECT_MATTE_SIZE * OBJECT_MATTE_SIZE * 4);
        for (let i = 0; i < alpha.length; i++) {
          pixels[i * 4] = 255;
          pixels[i * 4 + 2] = 255;
          pixels[i * 4 + 3] = Math.round(alpha[i]! * 0.5);
        }
        tctx.putImageData(new ImageData(pixels, OBJECT_MATTE_SIZE, OBJECT_MATTE_SIZE), 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(tint, 0, 0, width, height);
      }
    }
    ctx.lineWidth = 1;
    ctx.font = `${Math.max(10, Math.round(height / 48))}px ui-monospace, Menlo, monospace`;
    for (let i = 1; i < 10; i++) {
      const x = Math.round((i / 10) * width) + 0.5;
      const y = Math.round((i / 10) * height) + 0.5;
      ctx.strokeStyle = i === 5 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x, height);
      ctx.moveTo(0, y); ctx.lineTo(width, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x + 2, 2, 22, 14);
      ctx.fillRect(2, y + 2, 22, 14);
      ctx.fillStyle = '#fff';
      ctx.fillText(`.${i}`, x + 4, 13);
      ctx.fillText(`.${i}`, 4, y + 13);
    }
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { dataUrl: `data:image/jpeg;base64,${btoa(binary)}`, width, height };
  } finally {
    disposeSourceRig(rig);
  }
}
