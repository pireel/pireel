import type { PortraitReading } from '@pireel/studio-engine/portrait';
import {
  DOWN_BACKGROUND, DOWN_PLAIN, DOWN_SKIN, gaussianTaps, PORTRAIT_DOWN_GLSL, PORTRAIT_FINAL_GLSL, PORTRAIT_GAUSS_GLSL, PORTRAIT_MAX_EXCLUDE, PORTRAIT_MAX_RADIUS,
  PORTRAIT_VERTEX_GLSL, type PortraitPlan,
} from '@pireel/studio-engine/portrait-render';
import { PORTRAIT_PARTS_SIZE } from '@pireel/studio-engine/portrait';

export interface PortraitNode {
  readonly canvas: OffscreenCanvas | HTMLCanvasElement;
  render(source: TexImageSource, plan: PortraitPlan, reading: PortraitReading): boolean;
  bitmap(source: TexImageSource, plan: PortraitPlan, reading: PortraitReading): ImageBitmap | null;
  lost(): boolean;
  dispose(): void;
}

type Gl = WebGL2RenderingContext;
interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }
interface CachedTaps { padded: Float32Array; radius: number }

const MAX_TAPS_CACHE = 64;

function texSourceDims(source: TexImageSource): [number, number] {
  const s = source as { videoWidth?: unknown; videoHeight?: unknown; naturalWidth?: unknown; naturalHeight?: unknown; displayWidth?: unknown; displayHeight?: unknown; width?: unknown; height?: unknown };
  const w = typeof s.videoWidth === 'number' ? s.videoWidth
    : typeof s.naturalWidth === 'number' ? s.naturalWidth
      : typeof s.displayWidth === 'number' ? s.displayWidth
        : typeof s.width === 'number' ? s.width
          : 0;
  const h = typeof s.videoHeight === 'number' ? s.videoHeight
    : typeof s.naturalHeight === 'number' ? s.naturalHeight
      : typeof s.displayHeight === 'number' ? s.displayHeight
        : typeof s.height === 'number' ? s.height
          : 0;
  return w > 0 && h > 0 ? [w, h] : [0, 0];
}

function writeEllipse(out: Float32Array, offset: number, e: { cx: number; cy: number; ux: number; uy: number; rx: number; ry: number }): void {
  out[offset] = e.cx;
  out[offset + 1] = e.cy;
  out[offset + 2] = e.ux;
  out[offset + 3] = e.uy;
  out[offset + 4] = e.rx;
  out[offset + 5] = e.ry;
  out[offset + 6] = 0;
  out[offset + 7] = 0;
}

export function createPortraitNode(): PortraitNode | null {
  const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true }) as Gl | null;
  if (!gl) return null;
  const shader = (type: number, code: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, code);
    gl.compileShader(sh);
    if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
    gl.deleteShader(sh);
    return null;
  };
  const vs = shader(gl.VERTEX_SHADER, PORTRAIT_VERTEX_GLSL);
  if (!vs) return null;
  const program = (code: string) => {
    const fs = shader(gl.FRAGMENT_SHADER, code);
    if (!fs) return null;
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    gl.deleteShader(fs);
    if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
    gl.deleteProgram(p);
    return null;
  };
  const down = program(PORTRAIT_DOWN_GLSL);
  const gauss = program(PORTRAIT_GAUSS_GLSL);
  const final = program(PORTRAIT_FINAL_GLSL);
  gl.deleteShader(vs);
  if (!down || !gauss || !final) {
    if (down) gl.deleteProgram(down);
    if (gauss) gl.deleteProgram(gauss);
    if (final) gl.deleteProgram(final);
    return null;
  }

  gl.useProgram(down);
  gl.uniform1i(gl.getUniformLocation(down, 'src'), 0);
  gl.uniform1i(gl.getUniformLocation(down, 'parts'), 1);
  const uDown = {
    size: gl.getUniformLocation(down, 'size'),
    weighted: gl.getUniformLocation(down, 'weighted'),
  };

  gl.useProgram(gauss);
  gl.uniform1i(gl.getUniformLocation(gauss, 'src'), 0);
  const uGauss = {
    size: gl.getUniformLocation(gauss, 'size'),
    taps: gl.getUniformLocation(gauss, 'taps'),
    radius: gl.getUniformLocation(gauss, 'radius'),
    dir: gl.getUniformLocation(gauss, 'dir'),
  };

  gl.useProgram(final);
  for (const [unit, name] of ['src', 'depth', 'parts', 'fineT', 'midT', 'baseT', 'nearT', 'farT'].entries()) {
    gl.uniform1i(gl.getUniformLocation(final, name), unit);
  }
  const uFinal = {
    size: gl.getUniformLocation(final, 'size'),
    focus: gl.getUniformLocation(final, 'focus'),
    blurOn: gl.getUniformLocation(final, 'blurOn'),
    skinOn: gl.getUniformLocation(final, 'skinOn'),
    smoothAmt: gl.getUniformLocation(final, 'smoothAmt'),
    blemishAmt: gl.getUniformLocation(final, 'blemishAmt'),
    oval: gl.getUniformLocation(final, 'oval'),
    excl: gl.getUniformLocation(final, 'excl'),
    exclCount: gl.getUniformLocation(final, 'exclCount'),
  };

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = () => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  };
  const src = texture();
  const depth = texture();
  const parts = texture();
  let srcW = 0;
  let srcH = 0;
  let depthW = 0;
  let depthH = 0;
  let partsAllocated = false;

  const tapsCache = new Map<number, CachedTaps>();
  const tapsFor = (sigma: number): CachedTaps => {
    const hit = tapsCache.get(sigma);
    if (hit) return hit;
    const taps = gaussianTaps(sigma);
    const padded = new Float32Array(PORTRAIT_MAX_RADIUS + 1);
    padded.set(taps);
    const entry = { padded, radius: taps.length - 1 };
    tapsCache.set(sigma, entry);
    if (tapsCache.size > MAX_TAPS_CACHE) tapsCache.delete(tapsCache.keys().next().value!);
    return entry;
  };
  const ovalBuf = new Float32Array(8);
  const exclBuf = new Float32Array(PORTRAIT_MAX_EXCLUDE * 8);

  const targets = new Map<string, Target>();
  const target = (name: string, [w, h]: readonly [number, number]): Target => {
    const hit = targets.get(name);
    if (hit && hit.w === w && hit.h === h) return hit;
    if (hit) {
      gl.deleteTexture(hit.tex);
      gl.deleteFramebuffer(hit.fbo);
    }
    const tex = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const made = { tex, fbo, w, h };
    targets.set(name, made);
    return made;
  };
  const bind = (unit: number, tex: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  };
  const draw = (out: Target | null, w: number, h: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fbo : null);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const shrink = (from: WebGLTexture, to: Target, weighted: number) => {
    gl.useProgram(down);
    bind(0, from);
    bind(1, parts);
    gl.uniform2f(uDown.size, to.w, to.h);
    gl.uniform1i(uDown.weighted, weighted);
    draw(to, to.w, to.h);
  };
  const blurInto = (from: Target, temp: Target, to: Target, sigma: number) => {
    const { padded, radius } = tapsFor(sigma);
    gl.useProgram(gauss);
    gl.uniform2f(uGauss.size, from.w, from.h);
    gl.uniform1fv(uGauss.taps, padded);
    gl.uniform1i(uGauss.radius, radius);
    bind(0, from.tex);
    gl.uniform2f(uGauss.dir, 1, 0);
    draw(temp, temp.w, temp.h);
    bind(0, temp.tex);
    gl.uniform2f(uGauss.dir, 0, 1);
    draw(to, to.w, to.h);
  };
  let lost = false;
  let disposed = false;
  if ('addEventListener' in canvas) canvas.addEventListener('webglcontextlost', () => { lost = true; });

  const render: PortraitNode['render'] = (source, plan, reading) => {
    if (disposed || lost || gl.isContextLost()) return false;
    const { width: w, height: h } = plan;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    try {
      bind(0, src);
      const [sw, sh] = texSourceDims(source);
      if (sw > 0 && sw === srcW && sh === srcH) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        srcW = sw;
        srcH = sh;
      }
    } catch {
      srcW = 0;
      srcH = 0;
      return false;
    }
    bind(0, depth);
    if (depthW > 0 && depthH > 0 && reading.depthWidth === depthW && reading.depthHeight === depthH) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, depthW, depthH, gl.RED, gl.UNSIGNED_BYTE, reading.depth);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, reading.depthWidth, reading.depthHeight, 0, gl.RED, gl.UNSIGNED_BYTE, reading.depth);
      depthW = reading.depthWidth;
      depthH = reading.depthHeight;
    }
    bind(0, parts);
    if (partsAllocated) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PORTRAIT_PARTS_SIZE, PORTRAIT_PARTS_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, reading.parts);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, PORTRAIT_PARTS_SIZE, PORTRAIT_PARTS_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, reading.parts);
      partsAllocated = true;
    }
    const blank = target('blank', [1, 1]);
    let fine = blank, mid = blank, base = blank, near = blank, far = blank;
    if (plan.skin) {
      const half = target('skinHalf', plan.half);
      shrink(src, half, DOWN_SKIN);
      const temp = target('halfTemp', plan.half);
      fine = target('fine', plan.half);
      blurInto(half, temp, fine, plan.skin.fine);
      mid = target('mid', plan.half);
      blurInto(half, temp, mid, plan.skin.mid);
      const quarter = target('skinQuarter', plan.quarter);
      shrink(half.tex, quarter, DOWN_PLAIN);
      base = target('base', plan.quarter);
      blurInto(quarter, target('quarterTemp', plan.quarter), base, plan.skin.base);
    }
    if (plan.blur) {
      const half = target('backHalf', plan.half);
      shrink(src, half, DOWN_BACKGROUND);
      near = target('near', plan.half);
      blurInto(half, target('halfTemp', plan.half), near, plan.blur.near);
      const quarter = target('backQuarter', plan.quarter);
      shrink(half.tex, quarter, DOWN_PLAIN);
      far = target('far', plan.quarter);
      blurInto(quarter, target('quarterTemp', plan.quarter), far, plan.blur.far);
    }
    gl.useProgram(final);
    bind(0, src);
    bind(1, depth);
    bind(2, parts);
    bind(3, fine.tex);
    bind(4, mid.tex);
    bind(5, base.tex);
    bind(6, near.tex);
    bind(7, far.tex);
    gl.uniform2f(uFinal.size, w, h);
    gl.uniform1f(uFinal.focus, plan.focus);
    gl.uniform1i(uFinal.blurOn, plan.blur ? 1 : 0);
    gl.uniform1i(uFinal.skinOn, plan.skin ? 1 : 0);
    gl.uniform1f(uFinal.smoothAmt, plan.skin?.smooth ?? 0);
    gl.uniform1f(uFinal.blemishAmt, plan.skin?.blemish ?? 0);
    if (plan.skin) writeEllipse(ovalBuf, 0, plan.skin.oval);
    else ovalBuf.fill(0);
    gl.uniform4fv(uFinal.oval, ovalBuf);
    const excludeCount = Math.min(plan.skin?.exclude.length ?? 0, PORTRAIT_MAX_EXCLUDE);
    exclBuf.fill(0);
    for (let i = 0; i < excludeCount; i++) writeEllipse(exclBuf, i * 8, plan.skin!.exclude[i]!);
    gl.uniform4fv(uFinal.excl, exclBuf);
    gl.uniform1i(uFinal.exclCount, excludeCount);
    draw(null, w, h);
    return true;
  };

  return {
    canvas,
    render,
    bitmap(source, plan, reading) {
      if (!render(source, plan, reading)) return null;
      return 'transferToImageBitmap' in canvas ? canvas.transferToImageBitmap() : null;
    },
    lost: () => disposed || lost || gl.isContextLost(),
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        if (!gl.isContextLost()) {
          gl.deleteTexture(src);
          gl.deleteTexture(depth);
          gl.deleteTexture(parts);
          for (const t of targets.values()) {
            gl.deleteTexture(t.tex);
            gl.deleteFramebuffer(t.fbo);
          }
          gl.deleteProgram(down);
          gl.deleteProgram(gauss);
          gl.deleteProgram(final);
          if (buffer) gl.deleteBuffer(buffer);
          (gl.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
        }
      } catch {
      }
      targets.clear();
      tapsCache.clear();
      srcW = 0;
      srcH = 0;
      depthW = 0;
      depthH = 0;
      partsAllocated = false;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
