
export const xmlText = (value: string | number): string =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const xmlAttr = (value: string | number): string => xmlText(value).replace(/"/g, '&quot;');

export function fileUrl(rootUrl: string, path: string): string {
  return rootUrl + path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

export interface Timebase {
  timebase: number;
  ntsc: boolean;
  frameNum: number;
  frameDen: number;
}

export function timebaseOf(fps: number): Timebase {
  const nominal = Math.round(fps);
  const ntsc = Math.abs(fps - nominal) > 1e-3 && Math.abs(fps - (nominal * 1000) / 1001) < 0.01;
  return ntsc
    ? { timebase: nominal, ntsc: true, frameNum: 1001, frameDen: nominal * 1000 }
    : { timebase: nominal, ntsc: false, frameNum: 1, frameDen: nominal };
}

export const secondsToFrames = (seconds: number, fps: number): number => Math.round(seconds * fps);
