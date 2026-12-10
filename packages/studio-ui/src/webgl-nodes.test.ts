import { afterEach, describe, expect, it, vi } from 'vitest';
import { PORTRAIT_PARTS_SIZE, type PortraitReading } from '@pireel/studio-engine/portrait';
import type { PortraitPlan } from '@pireel/studio-engine/portrait-render';
import { createColorNode } from './color-node';
import { createPictureEffectNode } from './picture-effect-node';
import { createPortraitNode } from './portrait-node';
import { alphaBitmap, releaseObjectMatteScratch } from './object-matte-frame';

function mockWebGl2() {
  let lost = false;
  const loseContext = vi.fn(() => { lost = true; });
  const gl = {
    ARRAY_BUFFER: 1, STATIC_DRAW: 2, TEXTURE_2D: 3, TEXTURE_3D: 4, TEXTURE0: 10,
    TEXTURE_MIN_FILTER: 20, TEXTURE_MAG_FILTER: 21, TEXTURE_WRAP_S: 22, TEXTURE_WRAP_T: 23, TEXTURE_WRAP_R: 24,
    CLAMP_TO_EDGE: 25, LINEAR: 26, LINEAR_MIPMAP_LINEAR: 27,
    VERTEX_SHADER: 30, FRAGMENT_SHADER: 31, COMPILE_STATUS: 32, LINK_STATUS: 33,
    UNPACK_FLIP_Y_WEBGL: 40, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 41, UNPACK_ALIGNMENT: 42,
    RGBA: 50, RGBA8: 51, RGB: 52, RGB16F: 53, R8: 54, RED: 55, UNSIGNED_BYTE: 56, FLOAT: 57,
    FRAMEBUFFER: 60, COLOR_ATTACHMENT0: 61, TRIANGLES: 62,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => ({})),
    attachShader: vi.fn(),
    bindAttribLocation: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    deleteProgram: vi.fn(),
    useProgram: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    getUniformLocation: vi.fn((_p: unknown, name: string) => ({ name })),
    createBuffer: vi.fn(() => ({})),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    deleteBuffer: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    createTexture: vi.fn(() => ({})),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    texImage3D: vi.fn(),
    generateMipmap: vi.fn(),
    deleteTexture: vi.fn(),
    createFramebuffer: vi.fn(() => ({})),
    bindFramebuffer: vi.fn(),
    framebufferTexture2D: vi.fn(),
    deleteFramebuffer: vi.fn(),
    pixelStorei: vi.fn(),
    viewport: vi.fn(),
    uniform1i: vi.fn(),
    uniform1f: vi.fn(),
    uniform1fv: vi.fn(),
    uniform2f: vi.fn(),
    uniform3fv: vi.fn(),
    uniform4fv: vi.fn(),
    uniformMatrix3fv: vi.fn(),
    drawArrays: vi.fn(),
    isContextLost: vi.fn(() => lost),
    getExtension: vi.fn(() => ({ loseContext })),
  };
  vi.stubGlobal('OffscreenCanvas', class {
    width: number;
    height: number;
    constructor(w: number, h: number) { this.width = w; this.height = h; }
    getContext() { return gl; }
    transferToImageBitmap() { return { close: vi.fn() }; }
  });
  return { gl, loseContext };
}

afterEach(() => {
  releaseObjectMatteScratch();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('WebGL2 export nodes', () => {
  it('skips mipmaps for non-mipmap picture effects, enables them for blur/glow, and reuses textures', () => {
    const { gl, loseContext } = mockWebGl2();
    const node = createPictureEffectNode()!;
    const src = { width: 640, height: 360 } as unknown as TexImageSource;

    expect(node.render(src, 640, 360, [{ id: 'grain' }, { id: 'vignette', strength: 0.3 }], 0.5)).toBe(true);
    expect(gl.generateMipmap).not.toHaveBeenCalled();
    expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);

    expect(node.render(src, 640, 360, [{ id: 'grain' }, { id: 'vignette', strength: 0.3 }], 1.0)).toBe(true);
    expect(gl.generateMipmap).not.toHaveBeenCalled();
    expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(1);

    expect(node.render(src, 640, 360, [{ id: 'blur', strength: 0.5 }, { id: 'vignette', strength: 0.2 }], 1.5)).toBe(true);
    expect(gl.generateMipmap).toHaveBeenCalledTimes(1);
    expect(gl.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

    node.dispose();
    node.dispose();
    expect(gl.deleteTexture).toHaveBeenCalledTimes(3);
    expect(gl.deleteFramebuffer).toHaveBeenCalledTimes(2);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(3);
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(node.canvas.width).toBe(0);
    expect(node.canvas.height).toBe(0);
    expect(node.lost()).toBe(true);
  });

  it('caches uniform locations and reuses all 3 portrait textures via texSubImage2D', () => {
    const { gl, loseContext } = mockWebGl2();
    const node = createPortraitNode()!;
    const initLookups = gl.getUniformLocation.mock.calls.length;
    expect(initLookups).toBeGreaterThan(20);
    gl.getUniformLocation.mockClear();

    const src = { width: 1280, height: 720 } as unknown as TexImageSource;
    const plan: PortraitPlan = {
      width: 1280,
      height: 720,
      half: [640, 360],
      quarter: [320, 180],
      focus: 0.5,
      blur: { amount: 0.6, near: 2, far: 4 },
      skin: null,
    };
    const reading: PortraitReading = {
      depth: new Uint8Array(64 * 36),
      depthWidth: 64,
      depthHeight: 36,
      parts: new Uint8Array(PORTRAIT_PARTS_SIZE * PORTRAIT_PARTS_SIZE * 4),
      focus: 0.5,
      face: null,
    };

    expect(node.render(src, plan, reading)).toBe(true);
    expect(gl.getUniformLocation).not.toHaveBeenCalled();
    const firstTexImage = gl.texImage2D.mock.calls.length;
    gl.texImage2D.mockClear();

    expect(node.render(src, plan, reading)).toBe(true);
    expect(gl.getUniformLocation).not.toHaveBeenCalled();
    expect(gl.texImage2D).not.toHaveBeenCalled();
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(3);
    expect(firstTexImage).toBeGreaterThanOrEqual(3);

    node.dispose();
    expect(gl.deleteProgram).toHaveBeenCalledTimes(3);
    expect(gl.deleteFramebuffer).toHaveBeenCalled();
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(node.canvas.width).toBe(0);
    expect(node.canvas.height).toBe(0);
  });

  it('reuses color texture via texSubImage2D and deletes 3D LUT textures on dispose', () => {
    const { gl, loseContext } = mockWebGl2();
    const node = createColorNode()!;
    const src = { width: 1920, height: 1080 } as unknown as TexImageSource;
    const lut = { size: 2, data: new Float32Array(24), domainMin: [0, 0, 0] as [number, number, number], domainMax: [1, 1, 1] as [number, number, number] };

    expect(node.render(src, 1920, 1080, { exposure: 0.5, lut: 'lut:test' }, () => lut)).toBe(true);
    expect(gl.texImage2D).toHaveBeenCalledTimes(1);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);

    expect(node.render(src, 1920, 1080, { exposure: 0.25, lut: 'lut:test' }, () => lut)).toBe(true);
    expect(gl.texImage2D).toHaveBeenCalledTimes(1);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(1);

    node.dispose();
    expect(gl.deleteTexture).toHaveBeenCalledTimes(3);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1);
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(node.canvas.width).toBe(0);
    expect(node.canvas.height).toBe(0);
  });

  it('reuses alpha pixel buffer and ImageData across object matte frames', async () => {
    const seen: unknown[] = [];
    vi.stubGlobal('ImageData', class {
      constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
    });
    vi.stubGlobal('createImageBitmap', vi.fn(async (img: unknown) => { seen.push(img); return {}; }));

    await alphaBitmap(new Uint8Array([10, 20, 30, 40]), 2);
    await alphaBitmap(new Uint8Array([99, 88, 77, 66]), 2);
    expect(seen[0]).toBe(seen[1]);
    const data = (seen[1] as { data: Uint8ClampedArray }).data;
    expect([data[0], data[1], data[2], data[3], data[7]]).toEqual([255, 255, 255, 99, 88]);

    releaseObjectMatteScratch();
    await alphaBitmap(new Uint8Array([1, 2, 3, 4]), 2);
    expect(seen[2]).not.toBe(seen[1]);
  });
});
