import { describe, expect, it } from 'vitest';
import { facesFrame, geometryFrame, measureFrameQuality, mouthObservation, type CropScale, type FaceBox, type Rgba } from './frame-analysis';
import { GRID_H, GRID_W } from './geometry-math';

const frame = (width: number, height: number, fill = 128): Rgba => ({ data: new Uint8ClampedArray(width * height * 4).fill(fill), width, height });
function recorder() {
  const asked: number[][] = [];
  const crop: CropScale = (_image, x, y, w, h, width, height) => { asked.push([Math.round(x), Math.round(y), Math.round(w), Math.round(h), width, height]); return frame(width, height, 90); };
  return { asked, crop };
}
const box = (originX: number, originY: number, size: number, score = 0.9): FaceBox => ({ originX, originY, width: size, height: size, score });

describe('one frame read for the editor', () => {
  it('counts the faces that compete with the main one, and reads the main face from its square crop', async () => {
    const { asked, crop } = recorder();
    const observation = await mouthObservation(1.5, frame(720, 406), {
      editorial: async () => [box(10, 10, 20), box(300, 100, 100), box(500, 100, 60)],
      read: async (face) => ({ lipApertureRatio: face.width === 256 ? 0.2 : null, lipGapToFaceHeight: null, jawOpen: 0.05, yaw: 0.1 }),
    }, crop);
    expect(observation).toMatchObject({ timeSec: 1.5, faceDetected: true, mouthReadable: true, prominentFaceCount: 2, backgroundFaceCount: 1, lipApertureRatio: 0.2, visiblyOpen: true, yaw: 0.1 });
    expect(asked).toEqual([[260, 60, 180, 180, 256, 256]]);
  });

  it('says a face could not be read rather than closed', async () => {
    const observation = await mouthObservation(0, frame(720, 406), { editorial: async () => [box(300, 100, 100)], read: async () => null }, recorder().crop);
    expect(observation).toMatchObject({ faceDetected: true, mouthReadable: false, visiblyOpen: false, jawOpenScore: null });
    expect((await mouthObservation(0, frame(720, 406), { editorial: async () => [], read: async () => null }, recorder().crop)).faceDetected).toBe(false);
  });

  it('keeps confident faces among several people, each with its look and its lips', async () => {
    const { asked, crop } = recorder();
    const people = await facesFrame(2, frame(1280, 720), {
      editorial: async () => [box(100, 100, 120), box(600, 100, 110), box(900, 100, 110, 0.4)],
      read: async () => ({ lipApertureRatio: null, lipGapToFaceHeight: 0.03, jawOpen: 0.4, yaw: 0 }),
    }, crop);
    expect(people.faces).toHaveLength(2);
    expect(people.faces[0]).toMatchObject({ x: 100 / 1280, mouth: 0.03 });
    expect(people.faces[0]!.look).toHaveLength(4 * 6 * 3);
    expect(asked.filter(([, , , , w]) => w === 4)).toHaveLength(2);
    const alone = await facesFrame(2, frame(1280, 720), { editorial: async () => [box(100, 100, 120)], read: async () => { throw new Error('not asked'); } }, crop);
    expect(alone.faces[0]!.mouth).toBeNull();
  });

  it('marks where the person is on the grid, and the face', async () => {
    const geometry = await geometryFrame(frame(256, 144), { geometry: async () => [box(64, 36, 32)], segment: async () => (x) => (x < 128 ? 0.9 : 0.1) });
    expect(geometry.face).toEqual({ x: 0.25, y: 0.25, w: 0.125, h: 32 / 144 });
    expect(geometry.occ[0]).toBe(1);
    expect(geometry.occ[GRID_W - 1]).toBe(0);
    expect(geometry.occ.length).toBe(GRID_W * GRID_H);
  });

  it('finds a flat picture not sharp, and no movement between two of them', () => {
    const first = measureFrameQuality(frame(64, 36), null, null);
    expect(first.sharpness).toBe(0);
    expect(first.motion).toBeNull();
    const second = measureFrameQuality(frame(64, 36), first.luma, first.motion);
    expect([second.motion, second.change]).toEqual([{ dx: -3, dy: -3 }, 0]);
  });
});
