import type { Block } from '@pireel/studio-engine/composition';
import { blockPropsSchema, componentPropsLiveMessage, parseComponentProps, resolveComponentProps, type ComponentPropSpec } from '@pireel/studio-engine/component-props';
import { applyComponentValues } from '@pireel/studio-engine/component-schema';
import type { DocumentLook } from '@pireel/studio-engine/look';

export function blockPropSpecs(block: Pick<Block, 'templateId' | 'slots'>): ComponentPropSpec[] {
  if (block.templateId !== 'custom') return [];
  return parseComponentProps(blockPropsSchema(block)).specs;
}

export function nextPropsSlots(block: Pick<Block, 'templateId' | 'slots'>, next: Record<string, unknown>, look?: DocumentLook): Record<string, unknown> {
  return applyComponentValues(block, next, look) ?? block.slots;
}

export function liveMessageFor(block: Pick<Block, 'templateId' | 'slots'>, next: Record<string, unknown>) {
  const specs = blockPropSpecs(block);
  return specs.length ? componentPropsLiveMessage(specs, resolveComponentProps(specs, next)) : null;
}
