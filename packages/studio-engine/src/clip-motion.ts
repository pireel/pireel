import { displayTextPreset, isDisplayTextAnimationId, type DisplayTextAnimationId } from './display-text-presets';
import { applyEditorCommand, type EditorCommand, type EditorCommandError } from './editor-document';
import type { EditorDocumentV2, EditorTrack, GraphicTimelineClip, TimelineClip } from './editor-document/types';
import { isLookTemplate } from './look';
import { KIT_TEMPLATE_PREFIX } from './kit-templates';
import { MEDIA_ENTER, MEDIA_EXIT, isNativeDisplayText } from './templates';

export type ClipMotionItem =
  | { kind: 'placement'; keys: number }
  | { kind: 'opacity'; keys: number }
  | { kind: 'follow'; point?: string }
  | { kind: 'enter'; preset: string }
  | { kind: 'exit'; preset: string }
  | { kind: 'text'; preset: DisplayTextAnimationId | null }
  | { kind: 'component'; templateId: string };

export type ClipMotionKind = ClipMotionItem['kind'];

export const CLIP_MOTION_KINDS: readonly ClipMotionKind[] = ['placement', 'opacity', 'follow', 'enter', 'exit', 'text', 'component'];

type MediaAnim = { enter?: unknown; exit?: unknown; dur?: unknown };

function mediaAnimOf(clip: GraphicTimelineClip): MediaAnim | null {
  const media = clip.block.slots.media as { type?: unknown; url?: unknown } | null | undefined;
  if (!media || !media.url || (media.type !== 'image' && media.type !== 'video')) return null;
  const anim = clip.block.slots.anim;
  return anim && typeof anim === 'object' ? anim as MediaAnim : null;
}

function graphicMotion(clip: GraphicTimelineClip): ClipMotionItem[] {
  const { block } = clip;
  if (block.templateId === 'media') {
    const anim = mediaAnimOf(clip);
    if (!anim) return [];
    const items: ClipMotionItem[] = [];
    if (typeof anim.enter === 'string' && Object.hasOwn(MEDIA_ENTER, anim.enter)) items.push({ kind: 'enter', preset: anim.enter });
    if (typeof anim.exit === 'string' && Object.hasOwn(MEDIA_EXIT, anim.exit)) items.push({ kind: 'exit', preset: anim.exit });
    return items;
  }
  if (block.templateId === 'title') {
    if (!isNativeDisplayText(block.slots)) return [{ kind: 'text', preset: null }];
    const preset = isDisplayTextAnimationId(block.slots.animation) ? block.slots.animation : displayTextPreset(block.slots.preset).defaultAnimation;
    return preset === 'none' ? [] : [{ kind: 'text', preset }];
  }
  if (block.motion?.off === true) return [];
  const component = block.templateId.startsWith(KIT_TEMPLATE_PREFIX)
    || isLookTemplate(block.templateId)
    || (block.templateId === 'custom' && typeof block.slots.timelineBody === 'string' && block.slots.timelineBody.trim() !== '');
  return component ? [{ kind: 'component', templateId: block.templateId }] : [];
}

export function timelineClipMotion(clip: TimelineClip): ClipMotionItem[] {
  if (clip.kind === 'graphic') return graphicMotion(clip);
  if (clip.kind !== 'narrative' && clip.kind !== 'media') return [];
  const items: ClipMotionItem[] = [];
  const placement = clip.keyframes?.placement?.length ?? 0;
  if (placement) items.push({ kind: 'placement', keys: placement });
  if (clip.kind === 'media') {
    const opacity = clip.keyframes?.opacity?.length ?? 0;
    if (opacity) items.push({ kind: 'opacity', keys: opacity });
    const follow = clip.keyframes?.follow;
    if (follow) items.push({ kind: 'follow', ...(follow.point ? { point: follow.point } : {}) });
  }
  return items;
}

function locate(document: EditorDocumentV2, clipId: string): { track: EditorTrack; clip: TimelineClip } | null {
  for (const track of document.timeline.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function clipMotion(document: EditorDocumentV2, clipId: string): ClipMotionItem[] {
  const found = locate(document, clipId);
  return found ? timelineClipMotion(found.clip) : [];
}

export function clipsWithMotion(document: EditorDocumentV2): Set<string> {
  const ids = new Set<string>();
  for (const track of document.timeline.tracks) {
    for (const clip of track.clips) if (timelineClipMotion(clip).length) ids.add(clip.id);
  }
  return ids;
}

function clearCommand(track: EditorTrack, clip: TimelineClip, kind: ClipMotionKind): EditorCommand | null {
  if (kind === 'placement' && (clip.kind === 'narrative' || clip.kind === 'media')) {
    return { type: 'clip.patch', trackId: track.id, clipId: clip.id, patch: { placementKeys: null } };
  }
  if ((kind === 'opacity' || kind === 'follow') && clip.kind === 'media') {
    const { [kind]: _cleared, ...rest } = clip.keyframes ?? {};
    return { type: 'clip.patch', trackId: track.id, clipId: clip.id, patch: { keyframes: Object.keys(rest).length ? rest : null } };
  }
  if (clip.kind !== 'graphic') return null;
  const { block } = clip;
  if (kind === 'enter' || kind === 'exit') {
    const anim = (block.slots.anim && typeof block.slots.anim === 'object' ? block.slots.anim : {}) as Record<string, unknown>;
    return { type: 'overlay.patch', updates: [{ clipId: clip.id, patch: { block: { slots: { ...block.slots, anim: { ...anim, [kind]: 'none' } } } } }] };
  }
  if (kind === 'text') {
    return { type: 'overlay.patch', updates: [{ clipId: clip.id, patch: { block: { slots: { ...block.slots, animation: 'none' } } } }] };
  }
  if (kind === 'component') {
    return { type: 'overlay.patch', updates: [{ clipId: clip.id, patch: { block: { motion: { ...block.motion, off: true } } } }] };
  }
  return null;
}

export type ClearClipMotionResult = { ok: true; document: EditorDocumentV2 } | { ok: false; error: EditorCommandError };

export function clearClipMotion(document: EditorDocumentV2, clipId: string, kind: ClipMotionKind): ClearClipMotionResult {
  const found = locate(document, clipId);
  if (!found) return { ok: false, error: { code: 'clip-not-found', message: `Clip does not exist: ${clipId}` } };
  if (!timelineClipMotion(found.clip).some((item) => item.kind === kind)) return { ok: true, document };
  const command = clearCommand(found.track, found.clip, kind);
  if (!command) return { ok: false, error: { code: 'invalid-command', message: `Clip ${clipId} has no ${kind} motion to remove.` } };
  const result = applyEditorCommand(document, command);
  return result.ok ? { ok: true, document: result.document } : { ok: false, error: result.error };
}
