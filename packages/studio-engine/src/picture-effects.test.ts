import { describe, expect, it } from 'vitest';
import { colorIsNeutral, gradeOf, normalizeColor } from './color-grade';
import {
  MAX_PICTURE_EFFECT_REGIONS,
  PICTURE_EFFECT_GLSL,
  PICTURE_EFFECT_IDS,
  PICTURE_EFFECT_VERTEX_GLSL,
  PICTURE_EFFECTS,
  normalizePictureEffects,
  describePictureEffects,
  pictureEffectsProblem,
  pictureEffectStrength,
} from './picture-effects';
import { runAgentTimelineTool } from './agent-timeline';
import { applyEditorCommand, emptyEditorDocumentV2, parseEditorDocumentV2, validateEditorDocumentV2 } from './editor-document';
import type { EditorDocumentV2, NarrativeTimelineClip } from './editor-document/types';

describe('picture effect shaders', () => {
  it('give every listed effect one fragment shader with the shared contract', () => {
    expect(PICTURE_EFFECTS.map((spec) => spec.id)).toEqual([...PICTURE_EFFECT_IDS]);
    expect(Object.keys(PICTURE_EFFECT_GLSL).sort()).toEqual([...PICTURE_EFFECT_IDS].sort());
    for (const id of PICTURE_EFFECT_IDS) {
      const glsl = PICTURE_EFFECT_GLSL[id];
      expect(glsl.startsWith('#version 300 es'), id).toBe(true);
      for (const uniform of ['uniform sampler2D src;', 'uniform vec2 size;', 'uniform float time;', 'uniform float strength;']) expect(glsl, `${id} ${uniform}`).toContain(uniform);
      expect(glsl.match(/void\s+main\s*\(\s*\)/g), id).toHaveLength(1);
      expect(glsl, id).toContain('outColor =');
    }
    expect(PICTURE_EFFECT_VERTEX_GLSL).toContain('uniform float flipY;');
  });

  it('wrap every body so its areas mix the effect with the untouched picture through the union of their masks, and leave it alone without any', () => {
    for (const id of PICTURE_EFFECT_IDS) {
      const glsl = PICTURE_EFFECT_GLSL[id];
      expect(glsl, id).toContain(`uniform vec4 regions[${MAX_PICTURE_EFFECT_REGIONS}];`);
      expect(glsl, id).toContain('uniform int regionCount;');
      expect(glsl.match(/void\s+paintEffect\s*\(\s*\)/g), id).toHaveLength(1);
      const main = glsl.slice(glsl.search(/void\s+main\s*\(\s*\)/));
      expect(main.indexOf('paintEffect();'), id).toBeGreaterThan(0);
      expect(main.indexOf('if (regionCount < 1) return;'), id).toBeGreaterThan(main.indexOf('paintEffect();'));
      expect(main, id).toContain(`for (int i = 0; i < ${MAX_PICTURE_EFFECT_REGIONS}; i++)`);
      expect(main, id).toContain('if (i >= regionCount) break;');
      expect(main, id).toContain('mask = max(mask, regionMask(regions[i], p, feather));');
      expect(main, id).toContain('outColor = mix(pick(uv), outColor, mask);');
      expect(glsl.indexOf('float regionMask('), id).toBeLessThan(glsl.search(/void\s+main\s*\(\s*\)/));
      expect(glsl.indexOf('uniform int regionCount;'), id).toBeLessThan(glsl.search(/void\s+main\s*\(\s*\)/));
    }
  });

  it('let every effect but the ones that move the whole picture take a region', () => {
    expect(PICTURE_EFFECTS.filter((spec) => !spec.regional).map((spec) => spec.id)).toEqual(['shake', 'letterbox']);
  });

  it('names each effect through the catalogue and gives it a default strength within 0–1', () => {
    for (const spec of PICTURE_EFFECTS) {
      expect(spec.name).toBe(`panels.effects.${spec.id}`);
      expect(spec.strength).toBeGreaterThan(0);
      expect(spec.strength).toBeLessThanOrEqual(1);
      expect(pictureEffectStrength({ id: spec.id })).toBe(spec.strength);
    }
  });
});

describe('picture effects on a filter', () => {
  it('keeps them in order, drops unknown ids and repeats, and clamps strength', () => {
    expect(normalizePictureEffects([{ id: 'vhs', strength: 0.333 }, { id: 'nope' }, { id: 'grain', strength: 4 }, { id: 'vhs' }, { id: 'bw' }])).toEqual([
      { id: 'vhs', strength: 0.33 }, { id: 'grain', strength: 1 }, { id: 'bw' },
    ]);
    expect(normalizePictureEffects(PICTURE_EFFECT_IDS.map((id) => ({ id })))).toHaveLength(PICTURE_EFFECT_IDS.length);
    expect(normalizePictureEffects([])).toBeUndefined();
    expect(normalizePictureEffects('bw')).toBeUndefined();
  });

  it('names what is wrong with a list', () => {
    expect(pictureEffectsProblem(undefined)).toBeNull();
    expect(pictureEffectsProblem([{ id: 'bw', strength: 0.4 }, { id: 'vignette' }])).toBeNull();
    expect(pictureEffectsProblem(PICTURE_EFFECT_IDS.map((id) => ({ id })))).toBeNull();
    expect(pictureEffectsProblem([{ id: 'sepia' }])).toContain('effects[0].id');
    expect(pictureEffectsProblem([{ id: 'bw', strength: 1.5 }])).toContain('0–1');
    expect(pictureEffectsProblem([{ id: 'bw' }, { id: 'bw' }])).toContain('already');
    expect(pictureEffectsProblem([{ id: 'bw', amount: 1 }])).toContain('amount');
  });

  it('count as a treatment, survive normalising and stay out of the grade', () => {
    const filter = { exposure: 0.5, effects: [{ id: 'vhs' as const, strength: 0.6 }, { id: 'vignette' as const }] };
    expect(normalizeColor(filter)).toEqual(filter);
    expect(JSON.parse(JSON.stringify(normalizeColor(filter)))).toEqual(filter);
    expect(gradeOf(filter)).toEqual({ exposure: 0.5 });
    expect(colorIsNeutral({ effects: [{ id: 'bw' }] })).toBe(false);
    expect(gradeOf({ effects: [{ id: 'bw' }] })).toBeNull();
    expect(normalizeColor({ effects: [] })).toBeNull();
  });
});

describe('picture effects in the document', () => {
  function project(): EditorDocumentV2 {
    const document = runAgentTimelineTool(emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 }), 'register_media', { assets: [
      { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10, width: 1080, height: 1920, hasAudio: true },
    ] }).document!;
    return runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150 }] }).document!;
  }
  const spine = (document: EditorDocumentV2) => document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'spine') as NarrativeTimelineClip;

  it('a narrative patch stores them normalised and refuses a bad list', () => {
    const document = project();
    const patched = applyEditorCommand(document, { type: 'narrative.patch', updates: [{ clipId: 'spine', patch: { filter: { effects: [{ id: 'grain', strength: 0.25 }] } } }] });
    expect(patched.ok, JSON.stringify(patched)).toBe(true);
    if (!patched.ok) return;
    expect(spine(patched.document).properties.filter).toEqual({ effects: [{ id: 'grain', strength: 0.25 }] });
    const refused = applyEditorCommand(document, { type: 'narrative.patch', updates: [{ clipId: 'spine', patch: { filter: { effects: [{ id: 'sepia' }] } as never } }] });
    expect(refused.ok).toBe(false);
  });

  it('validation flags a stored list that is not one', () => {
    const document = structuredClone(project());
    spine(document).properties.filter = { effects: [{ id: 'bw', strength: 3 }] };
    expect(validateEditorDocumentV2(document).map((issue) => issue.code)).toContain('invalid-clip-effects');
    spine(document).properties.filter = { effects: [{ id: 'bw', strength: 0.3 }] };
    expect(validateEditorDocumentV2(document).map((issue) => issue.code)).not.toContain('invalid-clip-effects');
  });

  it('a project saved with one area per effect opens with that area in the list', () => {
    const document = structuredClone(project());
    const area = { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };
    spine(document).properties.filter = { effects: [{ id: 'pixelate', strength: 1, region: area }, { id: 'bw' }] as never };
    const opened = parseEditorDocumentV2(JSON.parse(JSON.stringify(document)))!;
    expect(spine(opened).properties.filter?.effects).toEqual([{ id: 'pixelate', strength: 1, regions: [area] }, { id: 'bw' }]);
    expect(validateEditorDocumentV2(opened).map((issue) => issue.code)).not.toContain('invalid-clip-effects');
  });
});

describe('an effect limited to parts of the picture', () => {
  const area = { x: 0.5, y: 0, w: 0.5, h: 1 };
  const face = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };

  it('keeps its areas inside the picture, drops degenerate ones, caps them and drops them on an effect that moves the whole picture', () => {
    expect(normalizePictureEffects([{ id: 'pixelate', regions: [area] }])).toEqual([{ id: 'pixelate', regions: [area] }]);
    expect(normalizePictureEffects([{ id: 'pixelate', regions: [face, area] }])).toEqual([{ id: 'pixelate', regions: [face, area] }]);
    expect(normalizePictureEffects([{ id: 'blur', strength: 0.3, regions: [{ x: 0.123456, y: -0.2, w: 2, h: 0.5 }] }])).toEqual([{ id: 'blur', strength: 0.3, regions: [{ x: 0.1235, y: 0, w: 0.8765, h: 0.5 }] }]);
    expect(normalizePictureEffects([{ id: 'bw', regions: [{ x: 0.2, y: 0.2, w: 0.005, h: 0.5 }, face] }])).toEqual([{ id: 'bw', regions: [face] }]);
    expect(normalizePictureEffects([{ id: 'bw', regions: [{ x: 0.2, y: 0.2, w: 0.005, h: 0.5 }] }])).toEqual([{ id: 'bw' }]);
    expect(normalizePictureEffects([{ id: 'bw', regions: [] }])).toEqual([{ id: 'bw' }]);
    expect(normalizePictureEffects([{ id: 'bw', regions: Array.from({ length: 6 }, () => face) }])![0]!.regions).toHaveLength(MAX_PICTURE_EFFECT_REGIONS);
    expect(normalizePictureEffects([{ id: 'shake', regions: [area] }])).toEqual([{ id: 'shake' }]);
    expect(normalizePictureEffects([{ id: 'bw', regions: 'face' }])).toEqual([{ id: 'bw' }]);
    expect(normalizePictureEffects([{ id: 'bw', region: area }])).toEqual([{ id: 'bw' }]);
  });

  it('refuses areas that are not boxes, leave the picture, are too small, too many, empty or sit on shake or letterbox', () => {
    expect(pictureEffectsProblem([{ id: 'pixelate', strength: 0.8, regions: [area] }])).toBeNull();
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: Array.from({ length: MAX_PICTURE_EFFECT_REGIONS }, () => face) }])).toBeNull();
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: Array.from({ length: MAX_PICTURE_EFFECT_REGIONS + 1 }, () => face) }])).toContain(`at most ${MAX_PICTURE_EFFECT_REGIONS} areas`);
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: [] }])).toContain('leave it out');
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: area }])).toContain('is a list of');
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: [face, { x: 0.6, y: 0, w: 0.5, h: 1 }] }])).toContain('regions[1] stays inside the picture');
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: [{ x: 0.1, y: 0, w: 0.01, h: 1 }] }])).toContain('above 0.01');
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: [{ x: 0.1, y: 0, w: 0.5 }] }])).toContain('regions[0].h');
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: [{ x: 0.1, y: 0, w: 0.5, h: 0.5, r: 1 }] }])).toContain('regions[0].r');
    expect(pictureEffectsProblem([{ id: 'pixelate', regions: [[0, 0, 1, 1]] }])).toContain('{x, y, w, h}');
    expect(pictureEffectsProblem([{ id: 'pixelate', region: area }])).toContain('region is not a field');
    expect(pictureEffectsProblem([{ id: 'shake', regions: [area] }])).toContain('takes no regions');
    expect(pictureEffectsProblem([{ id: 'letterbox', regions: [area] }])).toContain('takes no regions');
  });

  it('survives normalising a filter and is described', () => {
    const filter = { effects: [{ id: 'pixelate' as const, regions: [area, face] }] };
    expect(normalizeColor(filter)).toEqual(filter);
    expect(describePictureEffects(filter.effects)).toBe('pixelate 0.5 in x 0.5 y 0 w 0.5 h 1 + x 0.1 y 0.1 w 0.2 h 0.2');
  });

  it('a stored area outside the picture fails validation', () => {
    const document = runAgentTimelineTool(runAgentTimelineTool(emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 }), 'register_media', { assets: [
      { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10, width: 1080, height: 1920, hasAudio: true },
    ] }).document!, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150 }] }).document!;
    const copy = structuredClone(document);
    const clip = copy.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === 'spine') as NarrativeTimelineClip;
    clip.properties.filter = { effects: [{ id: 'blur', regions: [face, { x: 0.8, y: 0, w: 0.5, h: 1 }] }] };
    expect(validateEditorDocumentV2(copy).map((issue) => issue.code)).toContain('invalid-clip-effects');
    clip.properties.filter = { effects: [{ id: 'blur', regions: [face, { x: 0.5, y: 0, w: 0.5, h: 1 }] }] };
    expect(validateEditorDocumentV2(copy).map((issue) => issue.code)).not.toContain('invalid-clip-effects');
  });
});
