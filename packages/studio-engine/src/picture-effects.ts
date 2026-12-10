export const PICTURE_EFFECT_IDS = [
  'bw', 'vhs', 'crt', 'glitch', 'rgbsplit', 'grain', 'lightleak', 'glow', 'dreamy', 'blur', 'sharpen', 'pixelate', 'shake', 'letterbox', 'vignette',
] as const;

export type PictureEffectId = (typeof PICTURE_EFFECT_IDS)[number];

export interface PictureEffectRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PictureEffect {
  id: PictureEffectId;
  strength?: number;
  regions?: PictureEffectRegion[];
}

export interface PictureEffectSpec {
  id: PictureEffectId;
  name: string;
  strength: number;
  moving: boolean;
  regional: boolean;
}

export const PICTURE_EFFECTS: readonly PictureEffectSpec[] = [
  { id: 'bw', name: 'panels.effects.bw', strength: 1, moving: false, regional: true },
  { id: 'vhs', name: 'panels.effects.vhs', strength: 0.7, moving: true, regional: true },
  { id: 'crt', name: 'panels.effects.crt', strength: 0.7, moving: true, regional: true },
  { id: 'glitch', name: 'panels.effects.glitch', strength: 0.6, moving: true, regional: true },
  { id: 'rgbsplit', name: 'panels.effects.rgbsplit', strength: 0.5, moving: false, regional: true },
  { id: 'grain', name: 'panels.effects.grain', strength: 0.5, moving: true, regional: true },
  { id: 'lightleak', name: 'panels.effects.lightleak', strength: 0.6, moving: true, regional: true },
  { id: 'glow', name: 'panels.effects.glow', strength: 0.5, moving: false, regional: true },
  { id: 'dreamy', name: 'panels.effects.dreamy', strength: 0.6, moving: false, regional: true },
  { id: 'blur', name: 'panels.effects.blur', strength: 0.4, moving: false, regional: true },
  { id: 'sharpen', name: 'panels.effects.sharpen', strength: 0.5, moving: false, regional: true },
  { id: 'pixelate', name: 'panels.effects.pixelate', strength: 0.5, moving: false, regional: true },
  { id: 'shake', name: 'panels.effects.shake', strength: 0.5, moving: true, regional: false },
  { id: 'letterbox', name: 'panels.effects.letterbox', strength: 1, moving: false, regional: false },
  { id: 'vignette', name: 'panels.effects.vignette', strength: 0.5, moving: false, regional: true },
];

export const MAX_PICTURE_EFFECTS = PICTURE_EFFECT_IDS.length;
export const MIN_PICTURE_EFFECT_REGION = 0.01;
export const MAX_PICTURE_EFFECT_REGIONS = 4;
export const DEFAULT_PICTURE_EFFECT_REGION: PictureEffectRegion = { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };
export const PICTURE_EFFECT_STILL_SEC = 2.35;

const SPECS = new Map<string, PictureEffectSpec>(PICTURE_EFFECTS.map((spec) => [spec.id, spec]));

export function isPictureEffectId(value: unknown): value is PictureEffectId {
  return typeof value === 'string' && SPECS.has(value);
}

export function pictureEffectSpec(id: PictureEffectId): PictureEffectSpec {
  return SPECS.get(id)!;
}

export function pictureEffectStrength(effect: PictureEffect): number {
  return effect.strength ?? pictureEffectSpec(effect.id).strength;
}

const share = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
const REGION_KEYS = ['x', 'y', 'w', 'h'] as const;
const fine = (value: number) => Math.round(value * 10000) / 10000;

export function pictureEffectRegional(id: PictureEffectId): boolean {
  return pictureEffectSpec(id).regional;
}

export function pictureEffectRegionProblem(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ' is {x, y, w, h}';
  const extra = Object.keys(value).find((key) => !(REGION_KEYS as readonly string[]).includes(key));
  if (extra) return `.${extra} is not a field: a region is {x, y, w, h}`;
  const box = value as Record<string, unknown>;
  for (const key of REGION_KEYS) if (!share(box[key])) return `.${key} is a number 0–1`;
  const { x, y, w, h } = box as unknown as PictureEffectRegion;
  if (w <= MIN_PICTURE_EFFECT_REGION || h <= MIN_PICTURE_EFFECT_REGION) return ` w and h are above ${MIN_PICTURE_EFFECT_REGION}`;
  if (x + w > 1 + 1e-6 || y + h > 1 + 1e-6) return ' stays inside the picture: x + w and y + h are at most 1';
  return null;
}

export function normalizePictureEffectRegion(value: unknown): PictureEffectRegion | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const box = value as Record<string, unknown>;
  if (!REGION_KEYS.every((key) => typeof box[key] === 'number' && Number.isFinite(box[key]))) return undefined;
  const x = Math.min(1, Math.max(0, box.x as number));
  const y = Math.min(1, Math.max(0, box.y as number));
  const w = Math.min(1 - x, Math.max(0, box.w as number));
  const h = Math.min(1 - y, Math.max(0, box.h as number));
  if (w <= MIN_PICTURE_EFFECT_REGION || h <= MIN_PICTURE_EFFECT_REGION) return undefined;
  return { x: fine(x), y: fine(y), w: fine(w), h: fine(h) };
}

export function normalizePictureEffectRegions(value: unknown): PictureEffectRegion[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.map(normalizePictureEffectRegion).filter((region): region is PictureEffectRegion => !!region).slice(0, MAX_PICTURE_EFFECT_REGIONS);
  return out.length ? out : undefined;
}

export function withPictureEffectAreaLists<T>(value: T): T {
  if (!Array.isArray(value) || !value.some((raw) => raw && typeof raw === 'object' && 'region' in raw)) return value;
  return value.map((raw) => {
    if (!raw || typeof raw !== 'object' || !('region' in raw)) return raw;
    const { region, ...rest } = raw as Record<string, unknown>;
    return region && !('regions' in rest) ? { ...rest, regions: [region] } : rest;
  }) as T;
}

export function normalizePictureEffects(value: unknown): PictureEffect[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: PictureEffect[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const { id, strength, regions } = raw as Record<string, unknown>;
    if (!isPictureEffectId(id) || out.some((effect) => effect.id === id)) continue;
    const effect: PictureEffect = typeof strength === 'number' && Number.isFinite(strength) ? { id, strength: Math.round(Math.min(1, Math.max(0, strength)) * 100) / 100 } : { id };
    const areas = pictureEffectRegional(id) ? normalizePictureEffectRegions(regions) : undefined;
    out.push(areas ? { ...effect, regions: areas } : effect);
  }
  return out.length ? out : undefined;
}

export function pictureEffectsProblem(value: unknown): string | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) return 'effects is a list of {id, strength?, regions?}';
  const seen = new Set<string>();
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `effects[${index}] is {id, strength?, regions?}`;
    const extra = Object.keys(raw).find((key) => key !== 'id' && key !== 'strength' && key !== 'regions');
    if (extra) return `effects[${index}].${extra} is not a field: an effect is {id, strength?, regions?}`;
    const { id, strength, regions } = raw as Record<string, unknown>;
    if (!isPictureEffectId(id)) return `effects[${index}].id is one of ${PICTURE_EFFECT_IDS.join(', ')}`;
    if (seen.has(id)) return `effects[${index}].id ${id} is already on the clip`;
    seen.add(id);
    if (strength !== undefined && !share(strength)) return `effects[${index}].strength is a number 0–1`;
    if (regions === undefined) continue;
    if (!pictureEffectRegional(id)) return `effects[${index}].regions: ${id} moves the whole picture and takes no regions`;
    if (!Array.isArray(regions) || !regions.length) return `effects[${index}].regions is a list of 1–${MAX_PICTURE_EFFECT_REGIONS} {x, y, w, h}; leave it out for the whole picture`;
    if (regions.length > MAX_PICTURE_EFFECT_REGIONS) return `effects[${index}].regions has at most ${MAX_PICTURE_EFFECT_REGIONS} areas`;
    for (const [at, region] of regions.entries()) {
      const problem = pictureEffectRegionProblem(region);
      if (problem) return `effects[${index}].regions[${at}]${problem}`;
    }
  }
  return null;
}

export function describePictureEffects(effects: readonly PictureEffect[] | undefined): string {
  const area = (regions: readonly PictureEffectRegion[] | undefined) => (regions?.length ? ` in ${regions.map((region) => `x ${region.x} y ${region.y} w ${region.w} h ${region.h}`).join(' + ')}` : '');
  return effects?.length ? effects.map((effect) => `${effect.id} ${pictureEffectStrength(effect)}${area(effect.regions)}`).join(', ') : 'no effects';
}

export const PICTURE_EFFECT_VERTEX_GLSL = `#version 300 es
in vec2 a;
uniform float flipY;
out vec2 uv;
void main(){ uv = vec2(a.x * 0.5 + 0.5, 0.5 - a.y * 0.5); gl_Position = vec4(a.x, a.y * flipY, 0.0, 1.0); }`;

const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D src;
uniform vec2 size;
uniform float time;
uniform float strength;
vec4 pick(vec2 p){ return textureLod(src, p, 0.0); }
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
vec2 tap(int i, int n){ float r = sqrt((float(i) + 0.5) / float(n)); float a = float(i) * 2.39996323; return vec2(cos(a), sin(a)) * r; }
vec3 screen(vec3 a, vec3 b){ return 1.0 - (1.0 - a) * (1.0 - clamp(b, 0.0, 1.0)); }
`;

const REGION_WRAP = `
uniform vec4 regions[${MAX_PICTURE_EFFECT_REGIONS}];
uniform int regionCount;
float regionMask(vec4 region, vec2 p, float feather){
  vec2 lo = mix(region.xy * size, vec2(-1e6), step(region.xy, vec2(0.0)));
  vec2 hi = mix((region.xy + region.zw) * size, vec2(1e6), step(vec2(1.0), region.xy + region.zw));
  float inside = min(min(p.x - lo.x, hi.x - p.x), min(p.y - lo.y, hi.y - p.y));
  return smoothstep(-0.5 * feather, 0.5 * feather, inside);
}
void main(){
  paintEffect();
  if (regionCount < 1) return;
  vec2 p = uv * size;
  float feather = max(1.0, 0.015 * min(size.x, size.y));
  float mask = 0.0;
  for (int i = 0; i < ${MAX_PICTURE_EFFECT_REGIONS}; i++) {
    if (i >= regionCount) break;
    mask = max(mask, regionMask(regions[i], p, feather));
  }
  outColor = mix(pick(uv), outColor, mask);
}`;

const MAIN = /void\s+main\s*\(\s*\)/;

const BODY: Record<PictureEffectId, string> = {
  bw: `void main(){
  vec4 c = pick(uv);
  float g = clamp((luma(c.rgb) - 0.5) * 1.1 + 0.5, 0.0, 1.0);
  outColor = vec4(mix(c.rgb, vec3(g), strength), c.a);
}`,
  vhs: `void main(){
  float s = strength;
  float frame = floor(time * 30.0);
  float line = floor(uv.y * 480.0);
  float band = 1.0 - smoothstep(0.0, 0.07, abs(uv.y - fract(time * 0.08)));
  float foot = smoothstep(0.035, 0.0, uv.y) + smoothstep(0.965, 1.0, uv.y);
  float wobble = (noise(vec2(uv.y * 40.0, time * 4.0)) - 0.5) * 0.006;
  float tear = (hash(vec2(line, frame)) - 0.5) * 0.06 * max(band, foot);
  vec2 p = vec2(uv.x + (wobble + tear) * s, uv.y);
  float w = 0.003 + 0.012 * s;
  vec3 smear = vec3(0.0);
  float y = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 t = pick(p - vec2(float(i) * w * 0.5, 0.0)).rgb;
    smear += t;
    if (i < 3) y += luma(pick(p + vec2((float(i) - 1.0) * 0.0015, 0.0)).rgb);
  }
  smear /= 8.0;
  y /= 3.0;
  vec4 c = pick(p);
  vec3 chroma = smear - vec3(luma(smear));
  vec3 col = vec3(y) + chroma * 1.15 + vec3(0.025, -0.01, 0.03) * s;
  col = mix(vec3(luma(col)), col, 0.8) * vec3(1.05, 1.0, 0.93);
  col = (col - 0.5) * 0.9 + 0.52;
  float lines = min(240.0, size.y / 3.0);
  col *= 0.86 + 0.14 * cos(uv.y * lines * 6.2831853);
  col += (hash(uv * size + frame) - 0.5) * 0.12 * s;
  col += max(band, foot) * hash(vec2(floor(uv.x * size.x * 0.25), line + frame)) * 0.35 * s;
  outColor = vec4(mix(c.rgb, clamp(col, 0.0, 1.0), s), c.a);
}`,
  crt: `void main(){
  float s = strength;
  vec2 q = uv - 0.5;
  vec2 p = 0.5 + q * (1.0 + 0.36 * s * dot(q, q));
  vec2 soft = 2.0 / size;
  vec2 edge = smoothstep(vec2(0.0), soft, p) * smoothstep(vec2(0.0), soft, 1.0 - p);
  vec4 c = pick(p);
  vec3 col = vec3(pick(p + vec2(0.0015 * s, 0.0)).r, c.g, pick(p - vec2(0.0015 * s, 0.0)).b);
  float lines = min(300.0, size.y / 3.0);
  col *= 1.0 - 0.3 * s * (0.5 + 0.5 * cos(p.y * lines * 6.2831853));
  col *= 1.0 + 0.2 * s;
  float vig = clamp(16.0 * p.x * p.y * (1.0 - p.x) * (1.0 - p.y), 0.0, 1.0);
  col *= mix(1.0, pow(vig, 0.3), s);
  col *= 1.0 + 0.02 * s * sin(time * 50.0);
  outColor = vec4(clamp(col, 0.0, 1.0) * edge.x * edge.y, c.a);
}`,
  glitch: `void main(){
  float s = strength;
  float slot = floor(time * 10.0);
  float burst = step(0.85 - 0.35 * s, hash(vec2(slot, 7.13)));
  float row = floor(uv.y * mix(8.0, 32.0, hash(vec2(slot, 2.71))));
  float shift = (hash(vec2(row, slot + 3.1)) - 0.5) * 0.15 * s * burst * step(0.6, hash(vec2(row, slot)));
  vec2 cell = floor(uv * vec2(24.0, 14.0));
  float block = step(1.0 - 0.08 * s, hash(cell + slot)) * burst;
  vec2 p = vec2(fract(uv.x + shift), uv.y) + block * (vec2(hash(cell + 1.0), hash(cell + 2.0)) - 0.5) * 0.1 * s;
  float split = (0.002 + 0.012 * burst) * s;
  vec4 c = pick(p);
  vec3 col = vec3(pick(p + vec2(split, 0.0)).r, c.g, pick(p - vec2(split, 0.0)).b);
  col = mix(col, 1.0 - col, block * step(0.5, hash(cell + slot + 5.0)));
  outColor = vec4(col, c.a);
}`,
  rgbsplit: `void main(){
  vec2 d = (uv - 0.5) * 0.03 * strength + vec2(0.004 * strength, 0.0);
  vec4 c = pick(uv);
  outColor = vec4(pick(uv + d).r, c.g, pick(uv - d).b, c.a);
}`,
  grain: `void main(){
  vec4 c = pick(uv);
  vec2 cell = floor(uv * size / max(1.0, size.y / 720.0));
  float f = floor(time * 24.0);
  vec2 o = vec2(hash(vec2(f, 1.0)), hash(vec2(f, 2.0))) * 1000.0;
  float n = hash(cell + o) + hash(cell + o + 37.0) - 1.0;
  float amount = 0.16 * strength * (0.35 + 0.65 * (1.0 - abs(luma(c.rgb) * 2.0 - 1.0)));
  outColor = vec4(clamp(c.rgb + n * amount, 0.0, 1.0), c.a);
}`,
  lightleak: `void main(){
  vec4 c = pick(uv);
  float aspect = size.x / size.y;
  vec2 q = vec2(uv.x * aspect, uv.y);
  vec2 a = vec2((0.05 + 0.25 * sin(time * 0.21)) * aspect, 0.25 + 0.2 * sin(time * 0.13 + 1.0));
  vec2 b = vec2((0.95 - 0.2 * sin(time * 0.17 + 2.0)) * aspect, 0.7 + 0.25 * sin(time * 0.11));
  vec2 e = vec2((0.5 + 0.45 * sin(time * 0.07 + 4.0)) * aspect, 0.05 + 0.1 * sin(time * 0.19));
  vec3 leak = vec3(1.0, 0.42, 0.12) * exp(-dot(q - a, q - a) * 5.0)
    + vec3(1.0, 0.72, 0.28) * exp(-dot(q - b, q - b) * 4.0)
    + vec3(0.95, 0.25, 0.35) * exp(-dot(q - e, q - e) * 9.0);
  outColor = vec4(screen(c.rgb, leak * strength * (0.8 + 0.2 * sin(time * 0.7))), c.a);
}`,
  glow: `void main(){
  vec4 c = pick(uv);
  float radius = size.y * 0.05;
  float lod = log2(max(1.0, radius * 0.3));
  vec3 bright = vec3(0.0);
  for (int i = 0; i < 32; i++) {
    vec3 t = textureLod(src, uv + tap(i, 32) * radius / size, lod).rgb;
    bright += t * smoothstep(0.3, 0.85, luma(t));
  }
  outColor = vec4(screen(c.rgb, bright / 32.0 * 2.6 * strength), c.a);
}`,
  dreamy: `void main(){
  vec4 c = pick(uv);
  float radius = size.y * 0.035;
  float lod = log2(max(1.0, radius * 0.3));
  vec3 soft = vec3(0.0);
  for (int i = 0; i < 32; i++) soft += textureLod(src, uv + tap(i, 32) * radius / size, lod).rgb;
  soft /= 32.0;
  vec3 dream = mix(screen(c.rgb, soft * 0.8), soft, 0.45);
  dream = mix(vec3(luma(dream)), dream, 0.85) * vec3(1.04, 1.0, 1.06) + 0.03;
  outColor = vec4(mix(c.rgb, clamp(dream, 0.0, 1.0), strength), c.a);
}`,
  blur: `void main(){
  float radius = size.y * 0.03 * strength;
  float lod = log2(max(1.0, radius * 0.35));
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 48; i++) acc += textureLod(src, uv + tap(i, 48) * radius / size, lod);
  outColor = acc / 48.0;
}`,
  sharpen: `void main(){
  vec2 px = max(1.0, size.y / 1080.0) / size;
  vec4 c = pick(uv);
  vec3 around = pick(uv + vec2(px.x, 0.0)).rgb + pick(uv - vec2(px.x, 0.0)).rgb + pick(uv + vec2(0.0, px.y)).rgb + pick(uv - vec2(0.0, px.y)).rgb;
  outColor = vec4(clamp(c.rgb + (c.rgb - around * 0.25) * 2.5 * strength, 0.0, 1.0), c.a);
}`,
  pixelate: `void main(){
  float cell = min(size.x, size.y) / mix(90.0, 14.0, strength);
  vec2 p = (floor(uv * size / cell) + 0.5) * cell / size;
  outColor = textureLod(src, p, max(0.0, log2(cell) - 0.5));
}`,
  shake: `void main(){
  float s = strength;
  vec2 drift = vec2(noise(vec2(time * 1.1, 1.0)), noise(vec2(time * 1.3, 7.0))) - 0.5;
  vec2 jitter = vec2(noise(vec2(time * 7.0, 3.0)), noise(vec2(time * 6.3, 9.0))) - 0.5;
  vec2 off = (drift * 0.035 + jitter * 0.008) * s;
  float rot = (noise(vec2(time * 0.9, 5.0)) - 0.5) * 0.035 * s;
  float aspect = size.x / size.y;
  vec2 q = (uv - 0.5) * vec2(aspect, 1.0);
  q = mat2(cos(rot), sin(rot), -sin(rot), cos(rot)) * q / (1.0 + 0.08 * s);
  outColor = pick(q / vec2(aspect, 1.0) + 0.5 + off);
}`,
  letterbox: `void main(){
  vec4 c = pick(uv);
  float open = mix(1.0, min(1.0, size.x / size.y / 2.39), strength);
  float bar = smoothstep(0.5 * open, 0.5 * open + 1.0 / size.y, abs(uv.y - 0.5));
  outColor = vec4(mix(c.rgb, vec3(0.0), bar), mix(c.a, 1.0, bar));
}`,
  vignette: `void main(){
  vec4 c = pick(uv);
  float d = length((uv - 0.5) * 2.0) / 1.41421356;
  outColor = vec4(c.rgb * (1.0 - smoothstep(0.35, 1.0, d) * 0.85 * strength), c.a);
}`,
};

export const PICTURE_EFFECT_GLSL: Readonly<Record<PictureEffectId, string>> = Object.fromEntries(
  PICTURE_EFFECT_IDS.map((id) => [id, HEAD + BODY[id].replace(MAIN, 'void paintEffect()') + REGION_WRAP]),
) as Record<PictureEffectId, string>;
