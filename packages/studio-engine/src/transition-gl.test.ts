import { afterEach, describe, expect, it, vi } from 'vitest';
import { videoFrameShim } from './assemble';
import { CUT_TRANSITION_EFFECTS, DIRECTIONAL_TRANSITIONS } from './composition-core';
import { createGlMixer, TRANSITION_GLSL } from './transition-gl';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('transition shaders', () => {
  it('give every listed effect a shader that follows the mixer contract', () => {
    const ids = CUT_TRANSITION_EFFECTS.map((effect) => effect.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(TRANSITION_GLSL).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const glsl = TRANSITION_GLSL[id];
      expect(glsl, id).toMatch(/vec4\s+transition\s*\(\s*vec2\s+\w+\s*\)/);
      expect(glsl, id).not.toMatch(/^\s*uniform\b/m);
    }
    for (const id of DIRECTIONAL_TRANSITIONS) expect(TRANSITION_GLSL[id], id).toContain('direction');
  });

  it('puts only the shaders a document plays into its preview shim', () => {
    const shim = videoFrameShim([{ s: 1, e: 2, cut: 1.5, effect: 'cube', dx: 1, dy: 0 }]);
    expect(shim).toContain(JSON.stringify(TRANSITION_GLSL.cube).slice(1, 60));
    expect(shim).not.toContain(JSON.stringify(TRANSITION_GLSL.vhs).slice(1, 60));
    expect(videoFrameShim([]).length).toBeLessThan(shim.length);
  });

  it('reuses textures via texSubImage2D for matching dimensions and releases GL resources on dispose', () => {
    const loseContext = vi.fn();
    let lost = false;
    const gl = {
      ARRAY_BUFFER: 1, STATIC_DRAW: 2, TEXTURE_2D: 3, TEXTURE0: 10,
      TEXTURE_WRAP_S: 4, TEXTURE_WRAP_T: 5, TEXTURE_MIN_FILTER: 6, TEXTURE_MAG_FILTER: 7,
      CLAMP_TO_EDGE: 8, LINEAR: 9, VERTEX_SHADER: 11, FRAGMENT_SHADER: 12,
      COMPILE_STATUS: 13, LINK_STATUS: 14, UNPACK_FLIP_Y_WEBGL: 15, RGBA: 16, UNSIGNED_BYTE: 17,
      FLOAT: 18, TRIANGLES: 19,
      createBuffer: vi.fn(() => ({ id: 'buf' })),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      createTexture: vi.fn(() => ({ id: 'tex' })),
      bindTexture: vi.fn(),
      activeTexture: vi.fn(),
      texParameteri: vi.fn(),
      pixelStorei: vi.fn(),
      createShader: vi.fn(() => ({ id: 'sh' })),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({ id: 'prog' })),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      useProgram: vi.fn(),
      getAttribLocation: vi.fn(() => 0),
      getUniformLocation: vi.fn(() => ({})),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      uniform1i: vi.fn(),
      uniform1f: vi.fn(),
      uniform2f: vi.fn(),
      viewport: vi.fn(),
      texImage2D: vi.fn(),
      texSubImage2D: vi.fn(),
      drawArrays: vi.fn(),
      deleteTexture: vi.fn(),
      deleteBuffer: vi.fn(),
      deleteProgram: vi.fn(),
      isContextLost: vi.fn(() => lost),
      getExtension: vi.fn(() => ({ loseContext: () => { lost = true; loseContext(); } })),
    };
    vi.stubGlobal('OffscreenCanvas', class {
      width: number;
      height: number;
      constructor(w: number, h: number) { this.width = w; this.height = h; }
      getContext() { return gl; }
    });
    const mixer = createGlMixer(320, 180)!;
    const frameA = { width: 320, height: 180 } as unknown as TexImageSource;
    const frameB = { width: 320, height: 180 } as unknown as TexImageSource;
    expect(mixer.render(frameA, frameB, 'fade', 0.25, 0, 0, 'a1', 'b1')).toBe(true);
    expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);
    expect(mixer.render(frameA, frameB, 'fade', 0.5, 0, 0, 'a1', 'b1')).toBe(true);
    expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);
    expect(mixer.render(frameA, frameB, 'fade', 0.75, 0, 0, 'a2', 'b2')).toBe(true);
    expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(2);
    const frameBig = { width: 640, height: 360 } as unknown as TexImageSource;
    expect(mixer.render(frameBig, frameB, 'fade', 0.9, 0, 0, 'a3', 'b2')).toBe(true);
    expect(gl.texImage2D).toHaveBeenCalledTimes(3);
    expect(gl.deleteShader).toHaveBeenCalledTimes(2);

    mixer.dispose();
    mixer.dispose();
    expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
    expect(gl.deleteBuffer).toHaveBeenCalledTimes(1);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1);
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(mixer.canvas.width).toBe(0);
    expect(mixer.canvas.height).toBe(0);
    expect(mixer.render(frameA, frameB, 'fade', 0.5)).toBe(false);
  });
});
