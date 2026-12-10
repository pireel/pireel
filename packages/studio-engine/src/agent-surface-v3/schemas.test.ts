import { CAPTION_ANIMATION_IDS } from '@pireel/studio-engine/caption-animations';
import { describe, expect, it } from 'vitest';
import { CAPTION_LOOK_HINTS, CAPTION_PRESETS } from '@pireel/studio-engine/caption-presets';
import { validateV3Input } from '@pireel/studio-engine/agent-surface-v3/validate';
import { CUT_TRANSITION_EFFECTS, PLACE_ANCHORS } from '@pireel/studio-engine/composition-core';
import { CAMERA_MOVES } from '@pireel/studio-engine/camera-move';
import { DISPLAY_TEXT_ANIMATION_IDS, DISPLAY_TEXT_PRESETS } from '@pireel/studio-engine/display-text-presets';
import { V3_TOOLS } from '@pireel/studio-engine/agent-surface-v3/registry';
import { CHARGE_MARKER, publishedToolSchema, V3_TOOL_SCHEMAS } from '@pireel/studio-engine/agent-surface-v3/schemas';

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

function* propertyNames(schema: unknown, path = ''): Generator<[string, string]> {
  if (!schema || typeof schema !== 'object') return;
  const node = schema as Record<string, unknown>;
  const props = node.properties as Record<string, unknown> | undefined;
  if (props) for (const [key, value] of Object.entries(props)) { yield [key, `${path}.${key}`]; yield* propertyNames(value, `${path}.${key}`); }
  if (node.items) yield* propertyNames(node.items, `${path}[]`);
}
function* objectNodes(schema: unknown): Generator<Record<string, unknown>> {
  if (!schema || typeof schema !== 'object') return;
  const node = schema as Record<string, unknown>;
  if (node.type === 'object') yield node;
  for (const value of Object.values((node.properties as Record<string, unknown>) ?? {})) yield* objectNodes(value);
  if (node.items) yield* objectNodes(node.items);
}
function findEnum(schema: unknown, key: string): unknown[] | undefined {
  for (const [name, path] of propertyNames(schema)) {
    if (name !== key) continue;
    const node = path.split('.').slice(1).reduce<unknown>((cursor, seg) => {
      const clean = seg.replace('[]', '');
      const c = cursor as Record<string, unknown>;
      const next = (c.properties as Record<string, unknown>)?.[clean] ?? c;
      return seg.endsWith('[]') ? (next as Record<string, unknown>).items : next;
    }, schema) as Record<string, unknown>;
    if (Array.isArray(node?.enum)) return node.enum as unknown[];
  }
  return undefined;
}

describe('agent surface v3 schemas', () => {
  it('every registered tool has a description and schema, and nothing else does', () => {
    const ids = V3_TOOLS.map((tool) => tool.id).sort();
    expect(Object.keys(V3_TOOL_SCHEMAS).sort()).toEqual(ids);
  });

  it('descriptions stay within the budget and speak the v3 vocabulary', () => {
    for (const tool of V3_TOOLS) {
      const { description } = V3_TOOL_SCHEMAS[tool.id]!;
      const count = words(description);
      expect(count, `${tool.id}: ${count} words`).toBeGreaterThanOrEqual(25);
      expect(count, `${tool.id}: ${count} words`).toBeLessThanOrEqual(300);
      expect(description, `${tool.id} mentions shots/blocks`).not.toMatch(/\bshots?\b|\bblocks?\b/i);
      expect(description.includes(CHARGE_MARKER), `${tool.id} charge marker`).toBe(Boolean(tool.charges));
    }
  });

  it('timeline positions are frames: no seconds-based timeline fields and no legacy ids', () => {
    const forbidden = new Set(['atSec', 'startSec', 'toSec', 'fromSec', 'shotId', 'blockId', 'shotIds', 'blockIds', 'fadeInSec', 'fadeOutSec']);
    const allowed: Record<string, string[]> = {
      apply_layout: ['blockIds', 'shotId'],
      set_keyframes: ['atSec'],
      get_beat_grid: ['startSec'],
    };
    for (const tool of V3_TOOLS) {
      for (const [name, path] of propertyNames(V3_TOOL_SCHEMAS[tool.id]!.inputSchema)) {
        if (forbidden.has(name) && !(allowed[tool.id] ?? []).includes(name)) throw new Error(`${tool.id}${path} uses legacy field ${name}`);
      }
    }
  });

  it('every object rejects unknown fields', () => {
    for (const tool of V3_TOOLS) {
      for (const node of objectNodes(V3_TOOL_SCHEMAS[tool.id]!.inputSchema)) {
        expect(node.additionalProperties, `${tool.id} object without additionalProperties:false`).toBe(false);
      }
    }
  });

  it('enums are derived from engine constants', () => {
    expect(findEnum(V3_TOOL_SCHEMAS.set_clip_framing!.inputSchema, 'kind')).toEqual(['full', 'zoom', 'corner', 'half']);
    expect(findEnum(V3_TOOL_SCHEMAS.set_clip_framing!.inputSchema, 'anchor')).toEqual([...PLACE_ANCHORS]);
    expect(findEnum(V3_TOOL_SCHEMAS.set_clip_framing!.inputSchema, 'preset')).toEqual([...CAMERA_MOVES.map((entry) => entry.id), 'none']);
    expect(findEnum(V3_TOOL_SCHEMAS.add_transition!.inputSchema, 'effect')).toEqual([...CUT_TRANSITION_EFFECTS.map((entry) => entry.id), 'none']);
    expect(findEnum(V3_TOOL_SCHEMAS.set_captions!.inputSchema, 'animation')).toEqual(CAPTION_ANIMATION_IDS);
    expect(findEnum(V3_TOOL_SCHEMAS.set_captions!.inputSchema, 'preset')).toEqual(CAPTION_PRESETS.map((preset) => preset.id).filter((id) => id in CAPTION_LOOK_HINTS));
    expect(findEnum(V3_TOOL_SCHEMAS.set_texts!.inputSchema, 'preset')).toEqual(DISPLAY_TEXT_PRESETS.map((preset) => preset.id));
    expect(findEnum(V3_TOOL_SCHEMAS.set_texts!.inputSchema, 'animation')).toEqual([...DISPLAY_TEXT_ANIMATION_IDS]);
  });

  it('publishes the schema a model reads without what only the validator needs', () => {
    for (const tool of V3_TOOLS) {
      const text = JSON.stringify(publishedToolSchema(tool.id)!.inputSchema);
      expect(text, tool.id).not.toMatch(/"additionalProperties":false|"legacyEnum"|"required":\[\]|"description":""/);
      expect(publishedToolSchema(tool.id)!.description).toBe(V3_TOOL_SCHEMAS[tool.id]!.description);
    }
  });

  it('still accepts values kept only for existing projects', () => {
    const legacy = CAPTION_PRESETS.map((preset) => preset.id).find((id) => !(id in CAPTION_LOOK_HINTS))!;
    expect(validateV3Input('set_captions', { preset: legacy })).toBeNull();
    expect(validateV3Input('set_canvas', { preset: '9:16' })).toBeNull();
    expect(validateV3Input('set_captions', { preset: 'nope' })?.error).toBe('invalid_value');
    expect(validateV3Input('set_captions', { color: 'red' })?.error).toBe('unknown_field');
  });

  it('generate_image takes an animation of frames and a frame time, and nothing else in it', () => {
    expect(validateV3Input('generate_image', { prompt: 'a waving cat', modelId: 'gpt-image-2-6', size: '1:1', animation: { frames: 16, frameMs: 100 } })).toBeNull();
    expect(validateV3Input('generate_image', { prompt: 'a waving cat', animation: {} })).toBeNull();
    expect(validateV3Input('generate_image', { prompt: 'a waving cat', animation: { loop: true } })?.error).toBe('unknown_field');
    const animation = (V3_TOOL_SCHEMAS.generate_image!.inputSchema as { properties: Record<string, { description?: string }> }).properties.animation!;
    expect(animation.description).toMatch(/gpt-image-2-6.*transparentBackground/s);
  });
});
