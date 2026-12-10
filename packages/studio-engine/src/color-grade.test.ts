import { describe, expect, it } from 'vitest';
import { colorIsNeutral, colorUniforms, gradePixel, linearToSrgb, normalizeColor, srgbToLinear, whiteBalanceGains } from './color-grade';
import { cubeText, LutParseError, lutFromFunction, parseCube, sampleLut, type LutData } from './color-lut';
import { apply, BUILTIN_LUTS, CAMERA_PROFILES, builtinLut, builtinOf, cameraToRec709, codeOfPicture, colorForRange, displayFromScene, gamutToRec709, GAMUTS, pictureOfCode, rgbToXyz } from './color-luts';
import type { ColorTriple, ShotFilter } from './composition-core';

const close = (a: readonly number[], b: readonly number[], digits = 6) => a.forEach((value, i) => expect(value).toBeCloseTo(b[i]!, digits));

describe('colour settings', () => {
  it('keeps old documents: brightness, contrast and saturate keep their range and step', () => {
    expect(normalizeColor({ brightness: 1.234, contrast: 9, saturate: -1 })).toEqual({ brightness: 1.23, contrast: 3, saturate: 0 });
    expect(normalizeColor({ brightness: 1, contrast: 1, saturate: 1 })).toBeNull();
    expect(colorIsNeutral({ exposure: 0, lift: [0, 0, 0], gamma: [1, 1, 1] })).toBe(true);
  });

  it('drops a mix without a look and refs that are not LUT refs', () => {
    expect(normalizeColor({ lutMix: 0.5 })).toBeNull();
    expect(normalizeColor({ lut: 'builtin:look-warm', lutMix: 1 })).toEqual({ lut: 'builtin:look-warm' });
    expect(normalizeColor({ input: 'javascript:alert(1)', lut: 'lut:my_look' })).toEqual({ lut: 'lut:my_look' });
    expect(normalizeColor({ temperature: 250, gain: [3, 1, 1] })).toEqual({ temperature: 100, gain: [2, 1, 1] });
  });
});

describe('the colour maths', () => {
  const css = {
    brightness: (c: ColorTriple, b: number) => c.map((v) => Math.min(1, v * b)),
    contrast: (c: ColorTriple, k: number) => c.map((v) => Math.min(1, Math.max(0, (v - 0.5) * k + 0.5))),
    saturate: ([r, g, b]: ColorTriple, s: number) => [
      0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
      0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
      0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
    ].reduce<number[]>((out, m, i) => { out[Math.floor(i / 3)] = (out[Math.floor(i / 3)] ?? 0) + m * [r, g, b][i % 3]!; return out; }, []).map((v) => Math.min(1, Math.max(0, v))),
  };

  it('matches the CSS filter functions old clips were drawn with', () => {
    const colours: ColorTriple[] = [[0.2, 0.4, 0.6], [0.9, 0.1, 0.05], [0.5, 0.5, 0.5], [1, 1, 1], [0, 0, 0]];
    for (const c of colours) {
      close(gradePixel(c, { brightness: 1.3 }), css.brightness(c, 1.3));
      close(gradePixel(c, { contrast: 1.4 }), css.contrast(c, 1.4));
      close(gradePixel(c, { saturate: 0.3 }), css.saturate(c, 0.3));
      close(gradePixel(c, { brightness: 0.8, contrast: 1.2, saturate: 1.5 }), css.saturate(css.contrast(css.brightness(c, 0.8) as ColorTriple, 1.2) as ColorTriple, 1.5));
    }
  });

  it('adds a stop of exposure in linear light', () => {
    const grey: ColorTriple = [0.4, 0.4, 0.4];
    const out = gradePixel(grey, { exposure: 1 });
    expect(srgbToLinear(out[0])).toBeCloseTo(srgbToLinear(0.4) * 2, 6);
    expect(linearToSrgb(srgbToLinear(0.3))).toBeCloseTo(0.3, 9);
  });

  it('warms and cools without moving the brightness of white', () => {
    const [r, g, b] = whiteBalanceGains(50, 0);
    expect(r).toBeGreaterThan(1);
    expect(b).toBeLessThan(1);
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeCloseTo(1, 9);
    const [, green] = whiteBalanceGains(0, 40);
    expect(green).toBeLessThan(1);
    const warm = gradePixel([0.5, 0.5, 0.5], { temperature: 60 });
    expect(warm[0]).toBeGreaterThan(warm[1]);
    expect(warm[2]).toBeLessThan(warm[1]);
  });

  it('lifts the blacks, gains the whites and bends the middle', () => {
    close(gradePixel([0, 0, 0], { lift: [0.1, 0.1, 0.1] }), [0.1, 0.1, 0.1]);
    close(gradePixel([1, 1, 1], { gain: [0.8, 0.9, 1] }), [0.8, 0.9, 1]);
    const bent = gradePixel([0.25, 0.25, 0.25], { gamma: [2, 2, 2] });
    expect(bent[0]).toBeCloseTo(0.5, 6);
    expect(colorUniforms({ gamma: [2, 1, 1] })!.invGamma).toEqual([0.5, 1, 1]);
  });

  it('mixes a look by its strength and runs the camera LUT first', () => {
    const invert = lutFromFunction(17, ([r, g, b]) => [1 - r, 1 - g, 1 - b]);
    const half = lutFromFunction(17, ([r, g, b]) => [r / 2, g / 2, b / 2]);
    const luts = (ref: string) => (ref === 'lut:invert' ? invert : ref === 'lut:half' ? half : null);
    close(gradePixel([0.2, 0.4, 0.6], { lut: 'lut:invert', lutMix: 0.5 }, luts), [0.5, 0.5, 0.5]);
    close(gradePixel([0.8, 0.8, 0.8], { input: 'lut:half', brightness: 1.5 }, luts), [0.6, 0.6, 0.6]);
    close(gradePixel([0.8, 0.8, 0.8], { input: 'lut:missing' }, luts), [0.8, 0.8, 0.8]);
  });
});

function naiveTrilinear(lut: LutData, [r, g, b]: ColorTriple): ColorTriple {
  const n = lut.size;
  const cell = (v: number) => {
    const p = Math.min(1, Math.max(0, v)) * (n - 1);
    const lo = Math.min(n - 2, Math.floor(p));
    return { lo, f: p - lo };
  };
  const x = cell(r), y = cell(g), z = cell(b);
  const at = (i: number, j: number, k: number, ch: number) => lut.data[((k * n + j) * n + i) * 3 + ch]!;
  const lerp = (a: number, c: number, t: number) => a + (c - a) * t;
  return [0, 1, 2].map((ch) => lerp(
    lerp(lerp(at(x.lo, y.lo, z.lo, ch), at(x.lo + 1, y.lo, z.lo, ch), x.f), lerp(at(x.lo, y.lo + 1, z.lo, ch), at(x.lo + 1, y.lo + 1, z.lo, ch), x.f), y.f),
    lerp(lerp(at(x.lo, y.lo, z.lo + 1, ch), at(x.lo + 1, y.lo, z.lo + 1, ch), x.f), lerp(at(x.lo, y.lo + 1, z.lo + 1, ch), at(x.lo + 1, y.lo + 1, z.lo + 1, ch), x.f), y.f),
    z.f,
  )) as ColorTriple;
}

describe('.cube files', () => {
  it('reads 17, 33 and 65 point files, red fastest, with comments and a title', () => {
    for (const size of [17, 33, 65]) {
      const swap = lutFromFunction(size, ([r, g, b]) => [b, g, r], { title: 'Swap "RB"' });
      const back = parseCube(`# made by a test\n\n${cubeText(swap)}`);
      expect(back.size).toBe(size);
      expect(back.title).toBe("Swap 'RB'");
      close(sampleLut(back, [0.1, 0.5, 0.9]), [0.9, 0.5, 0.1], 5);
    }
  });

  it('honours the domain and expands 1D curves', () => {
    const wide = parseCube('LUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n');
    close(sampleLut(wide, [1, 1, 1]), [0.5, 0.5, 0.5]);
    const curve = parseCube('LUT_1D_SIZE 3\n0 0 0\n0.25 0.5 0.75\n1 1 1\n');
    close(sampleLut(curve, [0.5, 0.5, 0.5]), [0.25, 0.5, 0.75], 5);
  });

  it('refuses broken files with the reason', () => {
    const reason = (text: string) => { try { parseCube(text); return null; } catch (error) { return (error as LutParseError).reason; } };
    expect(reason('')).toBe('empty');
    expect(reason('LUT_3D_SIZE 2\n0 0 0\n')).toBe('count');
    expect(reason('LUT_3D_SIZE 99\n')).toBe('size');
    expect(reason('LUT_3D_SIZE 2\n0 0 zero\n')).toBe('value');
    expect(reason('FOO 1\n')).toBe('keyword');
  });

  it('samples like an independent trilinear reference, exactly for affine maps', () => {
    const affine = lutFromFunction(17, ([r, g, b]) => [0.2 + 0.5 * r - 0.1 * b, 0.3 * g + 0.4 * b, 1 - r]);
    const curved = lutFromFunction(33, ([r, g, b]) => [r ** 2.2, Math.sqrt(g), Math.sin(b * 3)]);
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const c: ColorTriple = [rand(), rand(), rand()];
      close(sampleLut(affine, c), [0.2 + 0.5 * c[0] - 0.1 * c[2], 0.3 * c[1] + 0.4 * c[2], 1 - c[0]], 5);
      close(sampleLut(curved, c), naiveTrilinear(curved, c), 9);
    }
  });
});

describe('the LUT library', () => {
  const profile = (id: string) => CAMERA_PROFILES.find((entry) => entry.id === id)!;
  const cv = (id: string, reflection: number) => profile(id).encode(reflection) * 1023;

  it('encodes the 10-bit code values the makers publish', () => {
    expect(cv('slog3-sgamut3cine', 0)).toBeCloseTo(95, 0);
    expect(cv('slog3-sgamut3cine', 0.18)).toBeCloseTo(420, 0);
    expect(cv('slog3-sgamut3cine', 0.9)).toBeCloseTo(598, 0);
    expect(cv('slog3-sgamut3', 0.18)).toBeCloseTo(420, 0);
    expect(Math.round(cv('vlog-vgamut', 0))).toBe(128);
    expect(Math.round(cv('vlog-vgamut', 0.18))).toBe(433);
    expect(Math.round(cv('vlog-vgamut', 0.9))).toBe(602);
    expect(Math.round(cv('clog3-cinema', 0))).toBe(128);
    expect(Math.round(cv('clog3-cinema', 0.18))).toBe(351);
    expect(Math.round(cv('clog3-cinema', 0.9))).toBe(577);
    expect(Math.round(cv('clog3-cinema', 8 * 0.9))).toBe(908);
    expect(Math.round(cv('clog3-cinema', 16 * 0.9))).toBe(1020);
    expect(Math.round(cv('flog-fgamut', 0))).toBe(95);
    expect(Math.round(cv('flog-fgamut', 0.18))).toBe(470);
    expect(Math.round(cv('flog-fgamut', 0.9))).toBe(705);
    expect(Math.round(cv('dlog-dgamut', 0))).toBe(95);
    expect(Math.round(cv('dlog-dgamut', 0.18))).toBe(408);
    expect(Math.round(cv('dlog-dgamut', 0.9))).toBe(586);
    expect(cv('nlog', 0.18)).toBeCloseTo(650 * Math.cbrt(0.1875), 6);
    expect(cv('nlog', 0.328)).toBeCloseTo(150 * Math.log(0.328) + 619, 6);
    expect(profile('apple-log').encode(0.18)).toBeCloseTo(0.4882724, 6);
    expect(profile('apple-log-2').encode(0.18)).toBeCloseTo(0.4882724, 6);
  });

  it('reads a 10-bit code from video-range pictures for every camera', () => {
    expect(codeOfPicture(0) * 1023).toBeCloseTo(64, 6);
    expect(codeOfPicture(1) * 1023).toBeCloseTo(940, 6);
    const grey = (id: string, code: number) => cameraToRec709(profile(id))(Array(3).fill(pictureOfCode(code / 1023)) as ColorTriple)[1];
    expect(grey('clog3-cinema', 351)).toBeCloseTo(displayFromScene(0.18), 2);
    expect(grey('slog3-sgamut3cine', 420)).toBeCloseTo(displayFromScene(0.18), 3);
    expect(grey('vlog-vgamut', 433)).toBeCloseTo(displayFromScene(0.18), 2);
  });

  it('reads full-range pictures as the code itself, for camera LUTs only', () => {
    const graded = (color: ShotFilter, code: number) => gradePixel([code / 1023, code / 1023, code / 1023], color, (ref) => builtinLut(ref.slice(8)))[1];
    const slog3 = { input: 'builtin:slog3-sgamut3cine', exposure: 0.5 };
    expect(colorForRange(slog3, true)).toEqual({ input: 'builtin:slog3-sgamut3cine.full', exposure: 0.5 });
    expect(colorForRange(slog3, false)).toBe(slog3);
    expect(colorForRange({ input: 'builtin:look-warm' }, true)).toEqual({ input: 'builtin:look-warm' });
    expect(colorForRange({ input: 'lut:mine' }, true)).toEqual({ input: 'lut:mine' });
    expect(colorForRange(null, true)).toBeNull();
    expect(normalizeColor(colorForRange({ input: 'builtin:apple-log' }, true))).toEqual({ input: 'builtin:apple-log.full' });
    const grey = displayFromScene(0.18);
    expect(graded({ input: 'builtin:slog3-sgamut3cine.full' }, 420)).toBeCloseTo(grey, 2);
    expect(graded({ input: 'builtin:clog3-cinema.full' }, 351)).toBeCloseTo(grey, 2);
    expect(graded({ input: 'builtin:slog3-sgamut3cine.full' }, 598)).toBeCloseTo(displayFromScene(0.9), 1);
    expect(Math.abs(graded({ input: 'builtin:slog3-sgamut3cine' }, 598) - displayFromScene(0.9))).toBeGreaterThan(0.03);
    expect(builtinLut('look-warm.full')).toBeNull();
    expect(builtinOf('builtin:slog3-sgamut3cine.full')).toBeUndefined();
  });

  it('builds the gamut matrices the makers publish', () => {
    close(rgbToXyz(GAMUTS.vGamut), [0.679644, 0.152211, 0.1186, 0.260686, 0.774894, -0.03558, -0.00931, -0.004612, 1.10298], 4);
    close(rgbToXyz(GAMUTS.dGamut), [0.6482, 0.194, 0.1082, 0.283, 0.8132, -0.0962, -0.0183, -0.0832, 1.1903], 3);
    close(gamutToRec709(GAMUTS.dGamut), [1.6746, -0.5797, -0.0949, -0.0981, 1.334, -0.2359, -0.041, -0.243, 1.284], 3);
    close(rgbToXyz(GAMUTS.sGamut3), [0.7064827132, 0.1288010498, 0.1151721641, 0.2709796708, 0.7866064112, -0.057586082, -0.0096778454, 0.0046000375, 1.0941355587], 5);
    close(rgbToXyz(GAMUTS.sGamut3Cine), [0.5990839208, 0.2489255161, 0.1024464902, 0.2150758201, 0.8850685017, -0.1001443219, -0.0320658495, -0.0276583907, 1.148781991], 5);
    for (const gamut of Object.values(GAMUTS)) {
      const m = rgbToXyz(gamut);
      for (const [index, primary] of [gamut.r, gamut.g, gamut.b].entries()) {
        const [x, y, z] = apply(m, [index === 0 ? 1 : 0, index === 1 ? 1 : 0, index === 2 ? 1 : 0]);
        close([x / (x + y + z), y / (x + y + z)], primary, 9);
      }
    }
  });

  it('decodes what it encodes and joins the pieces of each curve', () => {
    for (const camera of CAMERA_PROFILES) {
      for (const linear of [-0.005, 0, 0.001, 0.005, 0.01, 0.02, 0.18, 0.5, 0.9, 2, 8]) {
        expect(camera.decode(camera.encode(linear)), `${camera.id} ${linear}`).toBeCloseTo(linear, 4);
      }
      for (let code = 0.05; code < 1; code += 0.0005) {
        const step = Math.abs(camera.decode(code + 0.0005) - camera.decode(code));
        expect(step, `${camera.id} at ${code}`).toBeLessThan(0.01 * Math.abs(camera.decode(code)) + 0.002);
      }
    }
  });

  it('maps each camera gamut white to white and keeps grey neutral', () => {
    for (const gamut of Object.values(GAMUTS)) {
      const m = gamutToRec709(gamut);
      close([m[0] + m[1] + m[2], m[3] + m[4] + m[5], m[6] + m[7] + m[8]], [1, 1, 1], 9);
    }
    for (const camera of CAMERA_PROFILES) {
      const grey = pictureOfCode(camera.encode(0.18));
      const out = cameraToRec709(camera)([grey, grey, grey]);
      close(out, [displayFromScene(0.18), displayFromScene(0.18), displayFromScene(0.18)], 6);
      expect(out[0]).toBeCloseTo(0.18 ** (1 / 2.4), 6);
    }
  });

  it('builds each LUT from the formulas: grid points equal the conversion', () => {
    expect(BUILTIN_LUTS.filter((lut) => lut.kind === 'camera')).toHaveLength(9);
    for (const camera of CAMERA_PROFILES) {
      const lut = builtinLut(camera.id)!;
      const convert = cameraToRec709(camera);
      for (const [i, j, k] of [[0, 0, 0], [16, 16, 16], [32, 5, 20], [12, 30, 2]] as const) {
        const at = [i / 32, j / 32, k / 32] as ColorTriple;
        close(sampleLut(lut, at), convert(at).map((v) => Math.min(1, Math.max(0, v))), 5);
      }
    }
    for (const look of BUILTIN_LUTS.filter((entry) => entry.kind === 'look')) {
      const lut = builtinLut(look.id)!;
      expect(lut.size).toBe(33);
      expect(Array.from(lut.data).every((v) => v >= 0 && v <= 1)).toBe(true);
    }
    expect(builtinLut('nope')).toBeNull();
  });
});
