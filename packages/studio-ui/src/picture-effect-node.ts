import { MAX_PICTURE_EFFECT_REGIONS, PICTURE_EFFECT_GLSL, PICTURE_EFFECT_VERTEX_GLSL, pictureEffectStrength, type PictureEffect, type PictureEffectId } from '@pireel/studio-engine/picture-effects';

export interface PictureEffectNode {
  readonly canvas: OffscreenCanvas | HTMLCanvasElement;
  render(source: TexImageSource, width: number, height: number, effects: readonly PictureEffect[], time: number): boolean;
  bitmap(source: TexImageSource, width: number, height: number, effects: readonly PictureEffect[], time: number): ImageBitmap | null;
  lost(): boolean;
  dispose(): void;
}

type Gl = WebGL2RenderingContext;
interface Pass { program: WebGLProgram; src: WebGLUniformLocation | null; size: WebGLUniformLocation | null; time: WebGLUniformLocation | null; strength: WebGLUniformLocation | null; flipY: WebGLUniformLocation | null; regions: WebGLUniformLocation | null; regionCount: WebGLUniformLocation | null }
interface TexSlot { tex: WebGLTexture; w: number; h: number; minFilter: number; mipReady: boolean }

const MIPMAP_EFFECTS: ReadonlySet<PictureEffectId> = new Set(['glow', 'dreamy', 'blur', 'pixelate']);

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

export function createPictureEffectNode(): PictureEffectNode | null {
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
  const vs = shader(gl.VERTEX_SHADER, PICTURE_EFFECT_VERTEX_GLSL);
  if (!vs) return null;
  const passes = new Map<PictureEffectId, Pass | null>();
  const passOf = (id: PictureEffectId): Pass | null => {
    if (passes.has(id)) return passes.get(id)!;
    const fs = shader(gl.FRAGMENT_SHADER, PICTURE_EFFECT_GLSL[id]);
    let pass: Pass | null = null;
    if (fs) {
      const program = gl.createProgram()!;
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.bindAttribLocation(program, 0, 'a');
      gl.linkProgram(program);
      gl.deleteShader(fs);
      if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const at = (name: string) => gl.getUniformLocation(program, name);
        pass = { program, src: at('src'), size: at('size'), time: at('time'), strength: at('strength'), flipY: at('flipY'), regions: at('regions'), regionCount: at('regionCount') };
      } else {
        gl.deleteProgram(program);
      }
    }
    passes.set(id, pass);
    return pass;
  };
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const texture = (): TexSlot => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return { tex, w: 0, h: 0, minFilter: gl.LINEAR, mipReady: false };
  };
  const picture = texture();
  const stages = [0, 1].map(() => ({ ...texture(), fbo: gl.createFramebuffer()! }));
  const regionBuf = new Float32Array(MAX_PICTURE_EFFECT_REGIONS * 4);
  let lost = false;
  let disposed = false;
  if ('addEventListener' in canvas) canvas.addEventListener('webglcontextlost', () => { lost = true; });

  const render: PictureEffectNode['render'] = (source, width, height, effects, time) => {
    if (!effects.length || disposed || lost || gl.isContextLost()) return false;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try {
      const [sw, sh] = texSourceDims(source);
      if (sw > 0 && sw === picture.w && sh === picture.h) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        picture.w = sw;
        picture.h = sh;
      }
      picture.mipReady = false;
    } catch {
      picture.w = 0;
      picture.h = 0;
      picture.mipReady = false;
      return false;
    }
    let input: TexSlot = picture;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const [index, effect] of effects.entries()) {
      const pass = passOf(effect.id);
      if (!pass) return false;
      const last = index === effects.length - 1;
      const stage = stages[index % 2]!;
      if (!last && (stage.w !== w || stage.h !== h)) {
        gl.bindTexture(gl.TEXTURE_2D, stage.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, stage.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, stage.tex, 0);
        stage.w = w;
        stage.h = h;
        stage.mipReady = false;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, last ? null : stage.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(pass.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, input.tex);
      const wantMip = MIPMAP_EFFECTS.has(effect.id);
      const wantFilter = wantMip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR;
      if (input.minFilter !== wantFilter) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, wantFilter);
        input.minFilter = wantFilter;
      }
      if (wantMip && !input.mipReady) {
        gl.generateMipmap(gl.TEXTURE_2D);
        input.mipReady = true;
      }
      gl.uniform1i(pass.src, 0);
      gl.uniform2f(pass.size, w, h);
      gl.uniform1f(pass.time, time);
      gl.uniform1f(pass.strength, pictureEffectStrength(effect));
      gl.uniform1f(pass.flipY, last ? 1 : -1);
      const areaCount = Math.min(effect.regions?.length ?? 0, MAX_PICTURE_EFFECT_REGIONS);
      gl.uniform1i(pass.regionCount, areaCount);
      if (areaCount) {
        for (let i = 0; i < areaCount; i++) {
          const area = effect.regions![i]!;
          regionBuf[i * 4] = area.x;
          regionBuf[i * 4 + 1] = area.y;
          regionBuf[i * 4 + 2] = area.w;
          regionBuf[i * 4 + 3] = area.h;
        }
        gl.uniform4fv(pass.regions, regionBuf.subarray(0, areaCount * 4));
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!last) {
        stage.mipReady = false;
        input = stage;
      }
    }
    return true;
  };

  return {
    canvas,
    render,
    bitmap(source, width, height, effects, time) {
      if (!render(source, width, height, effects, time)) return null;
      return 'transferToImageBitmap' in canvas ? canvas.transferToImageBitmap() : null;
    },
    lost: () => disposed || lost || gl.isContextLost(),
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        if (!gl.isContextLost()) {
          gl.deleteTexture(picture.tex);
          for (const stage of stages) {
            gl.deleteTexture(stage.tex);
            gl.deleteFramebuffer(stage.fbo);
          }
          for (const pass of passes.values()) {
            if (pass) gl.deleteProgram(pass.program);
          }
          gl.deleteShader(vs);
          if (buffer) gl.deleteBuffer(buffer);
          (gl.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
        }
      } catch {
      }
      passes.clear();
      picture.w = 0;
      picture.h = 0;
      picture.mipReady = false;
      for (const stage of stages) {
        stage.w = 0;
        stage.h = 0;
        stage.mipReady = false;
      }
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
