import { COLOR_FRAGMENT_GLSL, COLOR_VERTEX_GLSL, colorUniforms, saturateMatrix, type LutLookup } from '@pireel/studio-engine/color-grade';
import type { LutData } from '@pireel/studio-engine/color-lut';
import type { ShotFilter } from '@pireel/studio-engine/composition';

export type ColorSource = TexImageSource;

export interface ColorNode {
  readonly canvas: OffscreenCanvas | HTMLCanvasElement;
  render(source: ColorSource, width: number, height: number, color: ShotFilter | null | undefined, luts: LutLookup): boolean;
  bitmap(source: ColorSource, width: number, height: number, color: ShotFilter | null | undefined, luts: LutLookup): ImageBitmap | null;
  lost(): boolean;
  dispose(): void;
}

type Gl = WebGL2RenderingContext;

const ZERO3 = new Float32Array([0, 0, 0]);
const ONE3 = new Float32Array([1, 1, 1]);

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

export function createColorNode(): ColorNode | null {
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
  const vs = shader(gl.VERTEX_SHADER, COLOR_VERTEX_GLSL);
  const fs = shader(gl.FRAGMENT_SHADER, COLOR_FRAGMENT_GLSL);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = {
    src: at('src'), inLut: at('inLut'), lookLut: at('lookLut'),
    inMin: at('inMin'), inMax: at('inMax'), inSize: at('inSize'), hasIn: at('hasIn'),
    lookMin: at('lookMin'), lookMax: at('lookMax'), lookSize: at('lookSize'), lookMix: at('lookMix'),
    linearStep: at('linearStep'), scale: at('scale'), brightness: at('brightness'), contrast: at('contrast'),
    saturation: at('saturation'), lift: at('lift'), invGamma: at('invGamma'), gain: at('gain'),
  };
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const picture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, picture);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
  let picW = 0;
  let picH = 0;
  const satBuf = new Float32Array(9);
  const cubes = new WeakMap<LutData, WebGLTexture>();
  const cubeTextures: WebGLTexture[] = [];
  const cubeOf = (lut: LutData): WebGLTexture => {
    const hit = cubes.get(lut);
    if (hit) return hit;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_3D, k, v);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, lut.size, lut.size, lut.size, 0, gl.RGB, gl.FLOAT, lut.data);
    cubes.set(lut, tex);
    cubeTextures.push(tex);
    return tex;
  };
  const blank = cubeOf({ size: 2, data: new Float32Array(24), domainMin: [0, 0, 0], domainMax: [1, 1, 1] });
  gl.uniform1i(u.src, 0);
  gl.uniform1i(u.inLut, 1);
  gl.uniform1i(u.lookLut, 2);
  let lost = false;
  let disposed = false;
  if ('addEventListener' in canvas) canvas.addEventListener('webglcontextlost', () => { lost = true; });

  const render: ColorNode['render'] = (source, width, height, color, luts) => {
    const p = colorUniforms(color);
    if (!p || disposed || lost || gl.isContextLost()) return false;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try {
      const [sw, sh] = texSourceDims(source);
      if (sw > 0 && sw === picW && sh === picH) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        picW = sw;
        picH = sh;
      }
    } catch {
      picW = 0;
      picH = 0;
      return false;
    }
    const inLut = p.input ? luts(p.input) : null;
    const look = p.lut ? luts(p.lut) : null;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, inLut ? cubeOf(inLut) : blank);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, look ? cubeOf(look) : blank);
    gl.uniform1i(u.hasIn, inLut ? 1 : 0);
    gl.uniform3fv(u.inMin, inLut?.domainMin ?? ZERO3);
    gl.uniform3fv(u.inMax, inLut?.domainMax ?? ONE3);
    gl.uniform1f(u.inSize, inLut?.size ?? 2);
    gl.uniform3fv(u.lookMin, look?.domainMin ?? ZERO3);
    gl.uniform3fv(u.lookMax, look?.domainMax ?? ONE3);
    gl.uniform1f(u.lookSize, look?.size ?? 2);
    gl.uniform1f(u.lookMix, look ? p.lutMix : 0);
    gl.uniform1i(u.linearStep, p.linear ? 1 : 0);
    gl.uniform3fv(u.scale, p.scale);
    gl.uniform1f(u.brightness, p.brightness);
    gl.uniform1f(u.contrast, p.contrast);
    const m = saturateMatrix(p.saturate);
    satBuf[0] = m[0]!; satBuf[1] = m[3]!; satBuf[2] = m[6]!;
    satBuf[3] = m[1]!; satBuf[4] = m[4]!; satBuf[5] = m[7]!;
    satBuf[6] = m[2]!; satBuf[7] = m[5]!; satBuf[8] = m[8]!;
    gl.uniformMatrix3fv(u.saturation, false, satBuf);
    gl.uniform3fv(u.lift, p.lift);
    gl.uniform3fv(u.invGamma, p.invGamma);
    gl.uniform3fv(u.gain, p.gain);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  };

  return {
    canvas,
    render,
    bitmap(source, width, height, color, luts) {
      if (!render(source, width, height, color, luts)) return null;
      return 'transferToImageBitmap' in canvas ? canvas.transferToImageBitmap() : null;
    },
    lost: () => disposed || lost || gl.isContextLost(),
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        if (!gl.isContextLost()) {
          if (picture) gl.deleteTexture(picture);
          for (const tex of cubeTextures) gl.deleteTexture(tex);
          if (buffer) gl.deleteBuffer(buffer);
          gl.deleteProgram(program);
          (gl.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
        }
      } catch {
      }
      cubeTextures.length = 0;
      picW = 0;
      picH = 0;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
