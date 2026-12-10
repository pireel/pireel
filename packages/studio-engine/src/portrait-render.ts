import { facePoint, PORTRAIT_PARTS_SIZE, type PortraitFace, type PortraitLook, type PortraitReading } from './portrait';

export interface Ellipse { cx: number; cy: number; ux: number; uy: number; rx: number; ry: number }

export interface PortraitPlan {
  width: number;
  height: number;
  half: [number, number];
  quarter: [number, number];
  focus: number;
  blur: { amount: number; near: number; far: number } | null;
  skin: { smooth: number; blemish: number; fine: number; mid: number; base: number; oval: Ellipse; exclude: Ellipse[] } | null;
}

export const PORTRAIT_MAX_RADIUS = 32;
export const PORTRAIT_MAX_EXCLUDE = 6;
const BLUR_SHARE = 0.02;
const FINE_SHARE = 0.006;
const MID_SHARE = 0.025;
const BASE_SHARE = 0.035;
const MIN_FACE_PX = 24;
const K = { edgeLo: 0.02, edgeHi: 0.06, broad: 0.5, band: 0.6, grain: 0.25, spotLo: 0.02, spotHi: 0.06, spotTop: 0.15, spotEnd: 0.25 } as const;
const f = (v: number) => v.toFixed(4);

type P = { x: number; y: number };

function ellipseThrough(a: P, b: P, width: number, height: number, along: number, across: number, center?: P): Ellipse {
  const ax = a.x * width, ay = a.y * height, bx = b.x * width, by = b.y * height;
  const len = Math.max(1e-3, Math.hypot(bx - ax, by - ay));
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  const cx = center ? center.x * width : (ax + bx) / 2, cy = center ? center.y * height : (ay + by) / 2;
  return { cx, cy, ux, uy, rx: (len / 2) * along, ry: Math.max(1, across) };
}

function eyeEllipse(face: PortraitFace, side: 'A' | 'B', width: number, height: number): Ellipse {
  const e = ellipseThrough(facePoint(face, `eye${side}Outer`), facePoint(face, `eye${side}Inner`), width, height, 1, 1);
  const across = (p: P) => (p.x * width - e.cx) * -e.uy + (p.y * height - e.cy) * e.ux;
  const top = across(facePoint(face, `eye${side}Upper`)), bottom = across(facePoint(face, `eye${side}Lower`));
  const mid = (top + bottom) / 2;
  return { ...e, cx: e.cx - e.uy * mid, cy: e.cy + e.ux * mid, rx: e.rx * 1.35, ry: Math.max((Math.abs(bottom - top) / 2) * 2.6, e.rx * 0.55) };
}

const span = (face: PortraitFace, a: Parameters<typeof facePoint>[1], b: Parameters<typeof facePoint>[1], width: number, height: number) => {
  const p = facePoint(face, a), q = facePoint(face, b);
  return Math.hypot((q.x - p.x) * width, (q.y - p.y) * height);
};

export function planPortrait(look: PortraitLook, reading: PortraitReading, width: number, height: number): PortraitPlan | null {
  const half: [number, number] = [Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2))];
  const quarter: [number, number] = [Math.max(1, Math.round(half[0] / 2)), Math.max(1, Math.round(half[1] / 2))];
  const plan: PortraitPlan = { width, height, half, quarter, focus: reading.focus / 255, blur: null, skin: null };
  if (look.blur) {
    const sigma = look.blur * BLUR_SHARE * Math.min(width, height);
    plan.blur = { amount: look.blur, near: sigma / 4, far: sigma / 4 };
  }
  const face = reading.face;
  const faceWidth = face ? span(face, 'cheekA', 'cheekB', width, height) : 0;
  if (face && (look.smooth || look.blemish) && faceWidth >= MIN_FACE_PX) {
    const faceHeight = span(face, 'forehead', 'chin', width, height);
    const exclude: Ellipse[] = [];
    for (const side of ['A', 'B'] as const) {
      exclude.push(eyeEllipse(face, side, width, height));
      exclude.push(ellipseThrough(facePoint(face, `brow${side}Outer`), facePoint(face, `brow${side}Inner`), width, height, 1.3, faceHeight * 0.05, facePoint(face, `brow${side}Mid`)));
    }
    exclude.push(ellipseThrough(facePoint(face, 'mouthA'), facePoint(face, 'mouthB'), width, height, 1.15, Math.max(4, span(face, 'lipTop', 'lipBottom', width, height) * 0.65)));
    exclude.push(ellipseThrough(facePoint(face, 'nostrilA'), facePoint(face, 'nostrilB'), width, height, 1.1, faceHeight * 0.05, facePoint(face, 'noseBase')));
    plan.skin = {
      smooth: look.smooth ?? 0,
      blemish: look.blemish ?? 0,
      fine: (faceWidth * FINE_SHARE) / 2,
      mid: (faceWidth * MID_SHARE) / 2,
      base: (faceWidth * BASE_SHARE) / 4,
      oval: ellipseThrough(facePoint(face, 'chin'), facePoint(face, 'forehead'), width, height, 1.12, (faceWidth / 2) * 1.08),
      exclude,
    };
  }
  return plan.blur || plan.skin ? plan : null;
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const LUMA = [0.2126, 0.7152, 0.0722] as const;

export function ellipseInside(e: Ellipse, x: number, y: number, inner: number): number {
  const dx = x - e.cx, dy = y - e.cy;
  const u = (dx * e.ux + dy * e.uy) / e.rx, v = (-dx * e.uy + dy * e.ux) / e.ry;
  return 1 - smoothstep(inner, 1, Math.hypot(u, v));
}

export function gaussianTaps(sigma: number): Float32Array {
  const radius = Math.min(PORTRAIT_MAX_RADIUS, Math.ceil(sigma * 3));
  const taps = new Float32Array(radius + 1);
  if (sigma < 0.3) {
    taps[0] = 1;
    return taps;
  }
  let sum = 0;
  for (let k = 0; k <= radius; k++) {
    taps[k] = Math.exp(-(k * k) / (2 * sigma * sigma));
    sum += k ? 2 * taps[k]! : taps[k]!;
  }
  for (let k = 0; k <= radius; k++) taps[k]! /= sum;
  return taps;
}

export const DOWN_PLAIN = 0;
export const DOWN_BACKGROUND = 1;
export const DOWN_SKIN = 2;

export const PORTRAIT_VERTEX_GLSL = `#version 300 es
in vec2 a;
out vec2 uv;
void main(){ uv = vec2(a.x * 0.5 + 0.5, 0.5 - a.y * 0.5); gl_Position = vec4(a, 0.0, 1.0); }`;

export const PORTRAIT_DOWN_GLSL = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D src;
uniform sampler2D parts;
uniform vec2 size;
uniform int weighted;
void main(){
  vec2 t = gl_FragCoord.xy / size;
  vec4 c = texture(src, t);
  if (weighted == ${DOWN_PLAIN}) { outColor = c; return; }
  vec4 m = texture(parts, t);
  float w = weighted == ${DOWN_BACKGROUND} ? 1.0 - smoothstep(0.3, 0.7, m.a) : clamp(max(m.g, m.b), 0.0, 1.0);
  outColor = vec4(c.rgb * w, w);
}`;

export const PORTRAIT_GAUSS_GLSL = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D src;
uniform vec2 size;
uniform vec2 dir;
uniform float taps[${PORTRAIT_MAX_RADIUS + 1}];
uniform int radius;
void main(){
  vec2 t = gl_FragCoord.xy / size;
  vec4 acc = texture(src, t) * taps[0];
  for (int k = 1; k <= ${PORTRAIT_MAX_RADIUS}; k++) {
    if (k > radius) break;
    vec2 o = dir * float(k) / size;
    acc += (texture(src, t + o) + texture(src, t - o)) * taps[k];
  }
  outColor = acc;
}`;

export const PORTRAIT_FINAL_GLSL = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D src;
uniform sampler2D depth;
uniform sampler2D parts;
uniform sampler2D fineT;
uniform sampler2D midT;
uniform sampler2D baseT;
uniform sampler2D nearT;
uniform sampler2D farT;
uniform vec2 size;
uniform float focus;
uniform int blurOn;
uniform int skinOn;
uniform float smoothAmt;
uniform float blemishAmt;
uniform vec4 oval[2];
uniform vec4 excl[${PORTRAIT_MAX_EXCLUDE * 2}];
uniform int exclCount;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float inside(vec4 c, vec4 r, vec2 p, float inner){
  vec2 d = p - c.xy;
  vec2 q = vec2(dot(d, c.zw), dot(d, vec2(-c.w, c.z))) / r.xy;
  return 1.0 - smoothstep(inner, 1.0, length(q));
}
vec3 unweigh(vec4 v, vec3 fallback){ return v.a > 0.02 ? v.rgb / v.a : fallback; }
void main(){
  vec2 p = uv * size;
  vec4 s = texture(src, uv);
  vec3 c = s.rgb;
  float d = texture(depth, uv).r;
  vec4 part = texture(parts, uv);
  if (skinOn == 1) {
    float keep = 0.0;
    for (int i = 0; i < ${PORTRAIT_MAX_EXCLUDE}; i++) {
      if (i >= exclCount) break;
      keep = max(keep, inside(excl[i * 2], excl[i * 2 + 1], p, 0.8));
    }
    float face = part.g * inside(oval[0], oval[1], p, 0.85);
    float skin = clamp(max(face, part.b), 0.0, 1.0) * (1.0 - keep) * (1.0 - smoothstep(0.1, 0.22, focus - d));
    vec3 fine = unweigh(texture(fineT, uv), c);
    vec3 mid = unweigh(texture(midT, uv), fine);
    vec3 base = unweigh(texture(baseT, uv), mid);
    vec3 hi = c - fine;
    vec3 b1 = fine - mid;
    vec3 b2 = mid - base;
    float e1 = smoothstep(${f(K.edgeLo)}, ${f(K.edgeHi)}, abs(dot(b1, LUMA)));
    float e2 = smoothstep(${f(K.edgeLo)}, ${f(K.edgeHi)}, abs(dot(b2, LUMA)));
    float m = smoothAmt * skin;
    float dark = -dot(c - mid, LUMA);
    float spot = blemishAmt * skin * smoothstep(${f(K.spotLo)}, ${f(K.spotHi)}, dark) * (1.0 - smoothstep(${f(K.spotTop)}, ${f(K.spotEnd)}, dark));
    c = clamp(base + b2 * (1.0 - ${f(K.broad)} * m * (1.0 - e2)) + b1 * (1.0 - ${f(K.band)} * m * (1.0 - e1)) * (1.0 - spot) + hi * (1.0 - ${f(K.grain)} * m) * (1.0 - 0.7 * spot), 0.0, 1.0);
  }
  if (blurOn == 1) {
    float person = smoothstep(0.3, 0.7, part.a);
    float coc = max(smoothstep(0.03, 0.3, focus - d), 0.6 * smoothstep(0.15, 0.45, d - focus)) * (1.0 - person);
    vec3 nc = unweigh(texture(nearT, uv), c);
    vec3 fc = unweigh(texture(farT, uv), nc);
    vec3 b = coc < 0.5 ? mix(c, nc, coc * 2.0) : mix(nc, fc, coc * 2.0 - 1.0);
    c = mix(c, b, smoothstep(0.0, 0.05, coc));
  }
  outColor = vec4(c, s.a);
}`;

export interface PortraitImage { data: Uint8Array | Uint8ClampedArray; width: number; height: number; channels: 1 | 4 }

const q8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

interface Axis { a: Int32Array; b: Int32Array; f: Float32Array }

function axis(to: number, from: number): Axis {
  const a = new Int32Array(to), b = new Int32Array(to), f = new Float32Array(to);
  for (let i = 0; i < to; i++) {
    const x = ((i + 0.5) / to) * from - 0.5;
    const x0 = Math.floor(x);
    f[i] = x - x0;
    a[i] = Math.min(from - 1, Math.max(0, x0));
    b[i] = Math.min(from - 1, Math.max(0, x0 + 1));
  }
  return { a, b, f };
}

function bilinear(data: Uint8Array | Uint8ClampedArray, W: number, C: number, xs: Axis, ys: Axis, x: number, y: number, ch: number): number {
  const fx = xs.f[x]!, fy = ys.f[y]!;
  const r0 = ys.a[y]! * W, r1 = ys.b[y]! * W, c0 = xs.a[x]!, c1 = xs.b[x]!;
  return ((data[(r0 + c0) * C + ch]! * (1 - fx) + data[(r0 + c1) * C + ch]! * fx) * (1 - fy) + (data[(r1 + c0) * C + ch]! * (1 - fx) + data[(r1 + c1) * C + ch]! * fx) * fy) / 255;
}

function down(src: PortraitImage, size: [number, number], parts: PortraitImage, weighted: number): PortraitImage {
  const [w, h] = size;
  const out = new Uint8Array(w * h * 4);
  const xs = axis(w, src.width), ys = axis(h, src.height), px = axis(w, parts.width), py = axis(h, parts.height);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (weighted === DOWN_PLAIN) {
        for (let ch = 0; ch < 4; ch++) out[o + ch] = q8(bilinear(src.data, src.width, 4, xs, ys, x, y, ch));
        continue;
      }
      const wt = weighted === DOWN_BACKGROUND
        ? 1 - smoothstep(0.3, 0.7, bilinear(parts.data, parts.width, 4, px, py, x, y, 3))
        : Math.min(1, Math.max(0, Math.max(bilinear(parts.data, parts.width, 4, px, py, x, y, 1), bilinear(parts.data, parts.width, 4, px, py, x, y, 2))));
      for (let ch = 0; ch < 3; ch++) out[o + ch] = q8(bilinear(src.data, src.width, 4, xs, ys, x, y, ch) * wt);
      out[o + 3] = q8(wt);
    }
  }
  return { data: out, width: w, height: h, channels: 4 };
}

function gauss(src: PortraitImage, sigma: number): PortraitImage {
  const taps = gaussianTaps(sigma);
  const radius = taps.length - 1;
  const pass = (img: PortraitImage, horizontal: boolean): PortraitImage => {
    const { data, width: W, height: H } = img;
    const out = new Uint8Array(W * H * 4);
    const len = horizontal ? W : H, lines = horizontal ? H : W, step = horizontal ? 4 : W * 4, jump = horizontal ? W * 4 : 4;
    const line = new Float32Array((len + 2 * radius) * 4);
    for (let l = 0; l < lines; l++) {
      const base = l * jump;
      for (let i = -radius; i < len + radius; i++) {
        const at = base + Math.min(len - 1, Math.max(0, i)) * step;
        const o = (i + radius) * 4;
        line[o] = data[at]! / 255; line[o + 1] = data[at + 1]! / 255; line[o + 2] = data[at + 2]! / 255; line[o + 3] = data[at + 3]! / 255;
      }
      for (let i = 0; i < len; i++) {
        const c = (i + radius) * 4;
        let r = line[c]! * taps[0]!, g = line[c + 1]! * taps[0]!, b = line[c + 2]! * taps[0]!, a = line[c + 3]! * taps[0]!;
        for (let k = 1; k <= radius; k++) {
          const t = taps[k]!, p = c + k * 4, m = c - k * 4;
          r += (line[p]! + line[m]!) * t; g += (line[p + 1]! + line[m + 1]!) * t; b += (line[p + 2]! + line[m + 2]!) * t; a += (line[p + 3]! + line[m + 3]!) * t;
        }
        const o = base + i * step;
        out[o] = q8(r); out[o + 1] = q8(g); out[o + 2] = q8(b); out[o + 3] = q8(a);
      }
    }
    return { data: out, width: W, height: H, channels: 4 };
  };
  return pass(pass(src, true), false);
}

export function partsImage(reading: PortraitReading): PortraitImage {
  return { data: reading.parts, width: PORTRAIT_PARTS_SIZE, height: PORTRAIT_PARTS_SIZE, channels: 4 };
}

export function depthImage(reading: PortraitReading): PortraitImage {
  return { data: reading.depth, width: reading.depthWidth, height: reading.depthHeight, channels: 1 };
}

function ellipseBox(e: Ellipse): [number, number, number, number] {
  const ex = Math.hypot(e.rx * e.ux, e.ry * e.uy), ey = Math.hypot(e.rx * e.uy, e.ry * e.ux);
  return [e.cx - ex, e.cy - ey, e.cx + ex, e.cy + ey];
}

export function renderPortraitCpu(rgba: Uint8Array, plan: PortraitPlan, reading: PortraitReading): Uint8Array {
  const { width: W, height: H } = plan;
  const src: PortraitImage = { data: rgba, width: W, height: H, channels: 4 };
  const parts = partsImage(reading), depth = depthImage(reading);
  let fineT: PortraitImage | null = null, midT: PortraitImage | null = null, baseT: PortraitImage | null = null;
  let nearT: PortraitImage | null = null, farT: PortraitImage | null = null;
  if (plan.skin) {
    const half = down(src, plan.half, parts, DOWN_SKIN);
    fineT = gauss(half, plan.skin.fine);
    midT = gauss(half, plan.skin.mid);
    baseT = gauss(down(half, plan.quarter, parts, DOWN_PLAIN), plan.skin.base);
  }
  if (plan.blur) {
    const half = down(src, plan.half, parts, DOWN_BACKGROUND);
    nearT = gauss(half, plan.blur.near);
    farT = gauss(down(half, plan.quarter, parts, DOWN_PLAIN), plan.blur.far);
  }
  const out = new Uint8Array(rgba);
  const dx = axis(W, depth.width), dy = axis(H, depth.height), px = axis(W, parts.width), py = axis(H, parts.height);
  const hx = axis(W, plan.half[0]), hy = axis(H, plan.half[1]), qx = axis(W, plan.quarter[0]), qy = axis(H, plan.quarter[1]);
  const exclude = plan.skin?.exclude.map((e) => ({ e, box: ellipseBox(e) })) ?? [];
  const oval = plan.skin ? ellipseBox(plan.skin.oval) : null;
  const c = [0, 0, 0], fv = [0, 0, 0], mv = [0, 0, 0], bv = [0, 0, 0];
  const read = (img: PortraitImage, xs: Axis, ys: Axis, x: number, y: number, fallback: number[], into: number[]) => {
    const a = bilinear(img.data, img.width, 4, xs, ys, x, y, 3);
    for (let ch = 0; ch < 3; ch++) into[ch] = a > 0.02 ? bilinear(img.data, img.width, 4, xs, ys, x, y, ch) / a : fallback[ch]!;
  };
  const luma = (x: number[], y: number[]) => (x[0]! - y[0]!) * LUMA[0] + (x[1]! - y[1]!) * LUMA[1] + (x[2]! - y[2]!) * LUMA[2];
  for (let y = 0; y < H; y++) {
    const cy = y + 0.5;
    for (let x = 0; x < W; x++) {
      const cx = x + 0.5;
      const o = (y * W + x) * 4;
      c[0] = rgba[o]! / 255;
      c[1] = rgba[o + 1]! / 255;
      c[2] = rgba[o + 2]! / 255;
      let changed = false;
      const d = bilinear(depth.data, depth.width, 1, dx, dy, x, y, 0);
      if (plan.skin && fineT && midT && baseT) {
        const faceShare = bilinear(parts.data, parts.width, 4, px, py, x, y, 1);
        const bodyShare = bilinear(parts.data, parts.width, 4, px, py, x, y, 2);
        const inOval = oval && cx >= oval[0] && cx <= oval[2] && cy >= oval[1] && cy <= oval[3] ? ellipseInside(plan.skin.oval, cx, cy, 0.85) : 0;
        let skin = Math.min(1, Math.max(0, Math.max(faceShare * inOval, bodyShare)));
        if (skin > 0) {
          let keep = 0;
          for (const { e, box } of exclude) if (cx >= box[0] && cx <= box[2] && cy >= box[1] && cy <= box[3]) keep = Math.max(keep, ellipseInside(e, cx, cy, 0.8));
          skin *= (1 - keep) * (1 - smoothstep(0.1, 0.22, plan.focus - d));
        }
        if (skin > 0) {
          read(fineT, hx, hy, x, y, c, fv);
          read(midT, hx, hy, x, y, fv, mv);
          read(baseT, qx, qy, x, y, mv, bv);
          const e1 = smoothstep(K.edgeLo, K.edgeHi, Math.abs(luma(fv, mv)));
          const e2 = smoothstep(K.edgeLo, K.edgeHi, Math.abs(luma(mv, bv)));
          const amt = plan.skin.smooth * skin;
          const dark = -luma(c, mv);
          const spot = plan.skin.blemish * skin * smoothstep(K.spotLo, K.spotHi, dark) * (1 - smoothstep(K.spotTop, K.spotEnd, dark));
          const k2 = 1 - K.broad * amt * (1 - e2), k1 = (1 - K.band * amt * (1 - e1)) * (1 - spot), k0 = (1 - K.grain * amt) * (1 - 0.7 * spot);
          for (let ch = 0; ch < 3; ch++) c[ch] = Math.min(1, Math.max(0, bv[ch]! + (mv[ch]! - bv[ch]!) * k2 + (fv[ch]! - mv[ch]!) * k1 + (c[ch]! - fv[ch]!) * k0));
          changed = true;
        }
      }
      if (plan.blur && nearT && farT) {
        const person = smoothstep(0.3, 0.7, bilinear(parts.data, parts.width, 4, px, py, x, y, 3));
        const coc = Math.max(smoothstep(0.03, 0.3, plan.focus - d), 0.6 * smoothstep(0.15, 0.45, d - plan.focus)) * (1 - person);
        if (coc > 0) {
          read(nearT, hx, hy, x, y, c, fv);
          read(farT, qx, qy, x, y, fv, mv);
          const k = smoothstep(0, 0.05, coc);
          for (let ch = 0; ch < 3; ch++) {
            const blurred = coc < 0.5 ? c[ch]! + (fv[ch]! - c[ch]!) * coc * 2 : fv[ch]! + (mv[ch]! - fv[ch]!) * (coc * 2 - 1);
            c[ch] = c[ch]! + (blurred - c[ch]!) * k;
          }
          changed = true;
        }
      }
      if (!changed) continue;
      out[o] = q8(c[0]!);
      out[o + 1] = q8(c[1]!);
      out[o + 2] = q8(c[2]!);
    }
  }
  return out;
}
