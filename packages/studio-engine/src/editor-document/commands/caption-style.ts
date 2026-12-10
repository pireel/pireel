import { isCaptionAnimation } from '../../caption-animations';
import { CAPTION_PRESETS } from '../../caption-presets';
import type { CaptionStyle } from '../../composition-core';
import type { EditorDocumentV2 } from '../types';
import { validateEditorDocumentV2 } from '../validation';
import { commandFailure, emptyCommandReceipt, type CaptionStylePatch, type EditorCommandResult } from './types';
import { isDisplayTextFontId } from '../../display-text-presets';
import { resolveWebFontReference } from '../../font-library';
import { captionTemplatePropsIssue, normalizeCaptionTemplate } from '../../caption-template';
import { structuralEqual } from '../../structural-equal';

const presetIds = new Set(CAPTION_PRESETS.map((preset) => preset.id));

function patchError(patch: CaptionStylePatch): string | null {
  if (!Object.keys(patch).length) return 'Caption style patch is empty.';
  if (patch.preset != null && !presetIds.has(patch.preset)) return `Unknown caption preset: ${patch.preset}`;
  if (patch.animation != null && !isCaptionAnimation(patch.animation)) return `Unknown caption animation: ${patch.animation}`;
  if (patch.sub?.animation != null && !isCaptionAnimation(patch.sub.animation)) return `Unknown subtitle animation: ${patch.sub.animation}`;
  if (patch.emphasis != null && !/^#[0-9a-f]{6}$/i.test(patch.emphasis)) return `Caption highlight color must be #RRGGBB: ${patch.emphasis}`;
  if (patch.on != null && typeof patch.on !== 'boolean') return 'Caption on must be boolean.';
  for (const key of ['yPct', 'xPct', 'wPct', 'scale', 'hPct'] as const) {
    if (patch[key] != null && !Number.isFinite(patch[key])) return `Caption ${key} must be finite.`;
  }
  if (patch.strokeWidth != null && (!Number.isFinite(patch.strokeWidth) || patch.strokeWidth < 0 || patch.strokeWidth > 8)) return 'Caption outline width must be from 0 to 8.';
  for (const key of ['accentColor', 'strokeColor'] as const) if (patch[key] != null && !/^#[a-f0-9]{6}$/i.test(patch[key]!)) return 'Caption color must be a six-digit hex color.';
  if (patch.sub != null && (typeof patch.sub !== 'object' || Array.isArray(patch.sub))) return 'Caption sub style must be an object.';
  if (patch.font != null && (typeof patch.font !== 'string' || (!isDisplayTextFontId(patch.font) && !resolveWebFontReference(patch.font)))) {
    return `Unknown caption font: ${String(patch.font)}`;
  }
  if (patch.sub?.preset != null && !presetIds.has(patch.sub.preset)) return `Unknown subtitle preset: ${patch.sub.preset}`;
  if (patch.template != null) {
    const checked = normalizeCaptionTemplate(patch.template);
    if (!checked.template) return `Caption template: ${checked.issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`;
  }
  if (patch.templateProps != null) {
    const issue = captionTemplatePropsIssue(patch.templateProps);
    if (issue) return issue;
  }
  return null;
}

function mergedStyle(current: Partial<CaptionStyle> | undefined, patch: CaptionStylePatch): Partial<CaptionStyle> {
  const next: Partial<CaptionStyle> = { ...(current ?? {}), ...patch };
  for (const key of Object.keys(patch) as (keyof CaptionStyle)[]) {
    if (patch[key] === undefined) delete next[key];
  }
  return next;
}

export function patchCaptionStyle(document: EditorDocumentV2, patch: CaptionStylePatch): EditorCommandResult {
  const issue = validateEditorDocumentV2(document).find((candidate) => candidate.severity === 'error');
  if (issue) return commandFailure(document, 'invalid-document', issue.message, { path: issue.path });
  const invalid = patchError(patch);
  if (invalid) return commandFailure(document, 'invalid-command', invalid, { path: 'patch' });
  const track = document.semantics.managedCaptionTrackId
    ? document.timeline.tracks.find((candidate) => candidate.id === document.semantics.managedCaptionTrackId)
    : undefined;
  if (track?.locked) return commandFailure(document, 'track-locked', `Track is locked: ${track.id}`, { trackIds: [track.id] });
  const current = document.appearance.captionStyle;
  const captionStyle = mergedStyle(current, patch);
  if (structuralEqual(current ?? {}, captionStyle)) {
    return { ok: true, document, receipt: emptyCommandReceipt('captions.style') };
  }
  const next: EditorDocumentV2 = {
    ...document,
    appearance: { ...document.appearance, captionStyle },
  };
  const receipt = emptyCommandReceipt('captions.style');
  if (track) receipt.affectedTrackIds = [track.id];
  return { ok: true, document: next, receipt };
}
