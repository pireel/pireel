export interface PortraitLook {
  blur?: number;
  smooth?: number;
  blemish?: number;
}

export const PORTRAIT_KEYS = ['blur', 'smooth', 'blemish'] as const;
export type PortraitKey = (typeof PORTRAIT_KEYS)[number];

export const PORTRAIT_PARTS_SIZE = 256;
export const PORTRAIT_DEPTH_LONG = 518;
export const PORTRAIT_FRAME_LONG = 1280;

export const PORTRAIT_POINTS = {
  eyeAOuter: 33, eyeAInner: 133, eyeAUpper: 159, eyeALower: 145,
  eyeBOuter: 263, eyeBInner: 362, eyeBUpper: 386, eyeBLower: 374,
  browAOuter: 70, browAMid: 105, browAInner: 107, browBOuter: 300, browBMid: 334, browBInner: 336,
  noseTip: 1, noseBase: 2, nostrilA: 98, nostrilB: 327,
  mouthA: 61, mouthB: 291, lipTop: 0, lipBottom: 17,
  forehead: 10, chin: 152, cheekA: 234, cheekB: 454, jawA: 172, jawB: 397,
} as const;

export type PortraitPoint = keyof typeof PORTRAIT_POINTS;
export const PORTRAIT_POINT_NAMES = Object.keys(PORTRAIT_POINTS) as PortraitPoint[];
export const PORTRAIT_MESH_INDEX: readonly number[] = PORTRAIT_POINT_NAMES.map((name) => PORTRAIT_POINTS[name]);

export interface PortraitFace {
  points: Float32Array;
}

export interface PortraitReading {
  depth: Uint8Array;
  depthWidth: number;
  depthHeight: number;
  parts: Uint8Array;
  focus: number;
  face: PortraitFace | null;
}

export type PortraitAt = { reading: PortraitReading } | { pending: true } | { unknown: true };

export interface PortraitTrackProvider {
  source(source: string, sig?: string): Promise<string | null>;
  at(key: string, t: number): Promise<PortraitAt>;
}

export function facePoint(face: PortraitFace, name: PortraitPoint): { x: number; y: number } {
  const i = PORTRAIT_POINT_NAMES.indexOf(name);
  return { x: face.points[i * 2]!, y: face.points[i * 2 + 1]! };
}

const share = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const round = (v: number) => Math.round(v * 100) / 100;

export function normalizePortrait(value: unknown): PortraitLook | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const out: PortraitLook = {};
  for (const key of PORTRAIT_KEYS) {
    const v = raw[key];
    if (share(v)) {
      const rounded = round(v);
      if (rounded > 0) out[key] = rounded;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

export function isPortraitLook(value: unknown): value is PortraitLook {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value as Record<string, unknown>).every(([key, v]) => (PORTRAIT_KEYS as readonly string[]).includes(key) && share(v));
}

export function portraitWantsFace(look: PortraitLook): boolean {
  return !!(look.smooth || look.blemish);
}

export function describePortrait(look: PortraitLook): string {
  const names: Record<PortraitKey, string> = { blur: 'background blur', smooth: 'skin smoothing', blemish: 'blemish removal' };
  return PORTRAIT_KEYS.filter((key) => look[key]).map((key) => `${names[key]} ${look[key]}`).join(', ');
}
