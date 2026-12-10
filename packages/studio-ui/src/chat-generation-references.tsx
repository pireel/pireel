'use client';

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowLeftRight, Film, Image as ImageIcon, Music, Plus, Upload, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@pireel/ui/dropdown-menu';
import { Spinner } from '@pireel/ui/spinner';
import { toast } from '@pireel/ui/toast';
import { cn } from '@pireel/ui/cn';
import { imageReferenceCap } from '@pireel/studio-engine/image-generation-settings';
import { MAX_IMAGE_REFERENCES, MAX_VIDEO_REFERENCE_IMAGES, videoModelSpec, type ExtendDirection, type VideoTask } from '@pireel/studio-engine/video-generation-settings';
import { SimpleSelect } from '@pireel/ui/simple-select';
import { dreaminaModelOf } from '@pireel/studio-engine/dreamina';
import { ownGenerationAgent } from '@pireel/studio-engine/agent-generation-models';
import { attachmentKind, imagePreview } from '@pireel/studio-ui/chat-agent-attachments';
import type { ChatAgentAttachment } from '@pireel/studio-ui/chat-agents';
import type { GenerationReferences } from '@pireel/studio-ui/chat-generation-intent';
import type { MakerChoices } from '@pireel/studio-ui/chat-generation-params';
import type { StudioElementRef } from '@pireel/studio-ui/chat-local-asset-mention';
import { t } from '@pireel/studio-ui/i18n';

export type ReferenceKind = 'image' | 'video' | 'audio';
export type VideoInput = 'frames' | 'references' | 'source';
export type ReferenceTarget = 'images' | 'first' | 'last' | 'references' | 'source';

export interface PickedReference { assetId: string; label: string; kind: ReferenceKind; preview?: string }

export interface ReferenceSlots {
  images: readonly PickedReference[];
  videos: readonly PickedReference[];
  audios: readonly PickedReference[];
  first?: PickedReference;
  last?: PickedReference;
  source?: PickedReference;
}

export const NO_REFERENCE_SLOTS: ReferenceSlots = { images: [], videos: [], audios: [] };

export interface VideoTasks { edit: boolean; extend: readonly ExtendDirection[] }

export interface ReferenceSupport { images: number; videos: number; audios: number; inputs: readonly VideoInput[]; lastFrame: boolean; tasks?: VideoTasks }

export type ReferenceFileAdded = { assetId: string; kind: ReferenceKind; label: string } | { kind: 'file' };

const VIDEO_REFERENCE_VIDEOS = 3;
const VIDEO_REFERENCE_AUDIOS = 3;
const BOTH: readonly VideoInput[] = ['frames', 'references'];

export function referenceSupport(intent: 'image' | 'video', maker: string | undefined, choices: MakerChoices | null, modelId: string | undefined): ReferenceSupport {
  const dreamina = !!dreaminaModelOf(maker);
  const modes = dreamina ? choices?.modes ?? [] : [];
  const elsewhere = dreamina || !!ownGenerationAgent(maker);
  if (intent === 'image') {
    const images = modes.length && !modes.includes('i2i') ? 0 : elsewhere ? MAX_IMAGE_REFERENCES : imageReferenceCap(modelId);
    return { images, videos: 0, audios: 0, inputs: [], lastFrame: false };
  }
  if (elsewhere) {
    const inputs = modes.length ? BOTH.filter((input) => modes.includes(input === 'frames' ? 'first_last_frame' : 'm2v')) : BOTH;
    return { images: MAX_VIDEO_REFERENCE_IMAGES, videos: VIDEO_REFERENCE_VIDEOS, audios: VIDEO_REFERENCE_AUDIOS, inputs, lastFrame: true };
  }
  const spec = videoModelSpec(modelId);
  const tasks: VideoTasks = { edit: !!spec.edit, extend: spec.extend?.directions ?? [] };
  const source = tasks.edit || tasks.extend.length > 0;
  return {
    images: spec.references?.images ?? 0,
    videos: spec.references?.videos ?? 0,
    audios: spec.references?.audios ?? 0,
    inputs: [...BOTH.filter((input) => (input === 'frames' ? !!spec.frames : !!spec.references)), ...(source ? ['source' as const] : [])],
    lastFrame: !!spec.frames?.last,
    ...(source ? { tasks } : {}),
  };
}

const roomOf = (slots: ReferenceSlots, kind: ReferenceKind, support: ReferenceSupport) =>
  kind === 'image' ? support.images - slots.images.length : kind === 'video' ? support.videos - slots.videos.length : support.audios - slots.audios.length;

function keepFor(input: VideoInput | undefined, slots: ReferenceSlots): ReferenceSlots {
  if (input === 'source') return slots.source ? { ...NO_REFERENCE_SLOTS, source: slots.source } : NO_REFERENCE_SLOTS;
  if (slots.source) return keepFor(input, { images: slots.images, videos: slots.videos, audios: slots.audios, ...(slots.first ? { first: slots.first } : {}), ...(slots.last ? { last: slots.last } : {}) });
  if (input === 'frames') return slots.images.length || slots.videos.length || slots.audios.length ? { ...NO_REFERENCE_SLOTS, ...(slots.first ? { first: slots.first } : {}), ...(slots.last ? { last: slots.last } : {}) } : slots;
  if (input === 'references') return slots.first || slots.last ? { images: slots.images, videos: slots.videos, audios: slots.audios } : slots;
  return slots;
}

function place(slots: ReferenceSlots, target: ReferenceTarget, picked: readonly PickedReference[], support: ReferenceSupport): { slots: ReferenceSlots; dropped: number } {
  if (target === 'source') {
    const video = picked.find((item) => item.kind === 'video');
    return { slots: video ? { ...slots, source: video } : slots, dropped: picked.length - (video ? 1 : 0) };
  }
  if (target === 'first' || target === 'last') {
    const image = picked.find((item) => item.kind === 'image');
    return { slots: image ? { ...slots, [target]: image } : slots, dropped: picked.length - (image ? 1 : 0) };
  }
  let next = slots;
  let dropped = 0;
  for (const item of picked) {
    const field = item.kind === 'image' ? 'images' : item.kind === 'video' ? 'videos' : 'audios';
    if (target === 'images' && item.kind !== 'image') { dropped += 1; continue; }
    if (next[field].some((held) => held.assetId === item.assetId)) continue;
    if (roomOf(next, item.kind, support) <= 0) { dropped += 1; continue; }
    next = { ...next, [field]: [...next[field], item] };
  }
  return { slots: next, dropped };
}

const kindsFor = (target: ReferenceTarget, slots: ReferenceSlots, support: ReferenceSupport): ReferenceKind[] =>
  target === 'references' ? (['image', 'video', 'audio'] as const).filter((kind) => roomOf(slots, kind, support) > 0) : target === 'source' ? ['video'] : ['image'];

export interface GenerationReferencesState {
  slots: ReferenceSlots;
  setSlots: Dispatch<SetStateAction<ReferenceSlots>>;
  input: VideoInput | undefined;
  pickInput(input: VideoInput): void;
  task: VideoTask | undefined;
  pickTask(task: VideoTask): void;
  uploading: number;
  add(target: ReferenceTarget, picked: readonly PickedReference[]): void;
  addFiles(target: ReferenceTarget, files: readonly File[]): Promise<void>;
  clear(): void;
  sent(): GenerationReferences;
  shown(): ChatAgentAttachment[];
  dropTarget(): ReferenceTarget | null;
}

export function useGenerationReferences(intent: 'image' | 'video' | null, support: ReferenceSupport, upload: ((files: File[]) => Promise<readonly ReferenceFileAdded[]>) | undefined): GenerationReferencesState {
  const [slots, setSlots] = useState<ReferenceSlots>(NO_REFERENCE_SLOTS);
  const [videoInput, setVideoInput] = useState<VideoInput>('frames');
  const [videoTask, setVideoTask] = useState<VideoTask>('edit');
  const [uploading, setUploading] = useState(0);
  const supportRef = useRef(support);
  supportRef.current = support;
  const input = intent === 'video' ? (support.inputs.includes(videoInput) ? videoInput : support.inputs[0]) : undefined;
  const tasks = support.tasks;
  const task: VideoTask | undefined = input !== 'source' || !tasks ? undefined : videoTask === 'extend' && tasks.extend.includes('after') ? 'extend' : tasks.edit ? 'edit' : 'extend';
  useEffect(() => {
    setSlots((current) => keepFor(input, current));
  }, [input]);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const add = (target: ReferenceTarget, picked: readonly PickedReference[]) => {
    if (place(slotsRef.current, target, picked, supportRef.current).dropped) toast.error(t('chatGen.reference.full'));
    setSlots((current) => place(current, target, picked, supportRef.current).slots);
  };
  const addFiles = async (target: ReferenceTarget, files: readonly File[]) => {
    const kinds = kindsFor(target, slotsRef.current, supportRef.current);
    const taken = files.filter((file) => (kinds as string[]).includes(attachmentKind(file)));
    if (taken.length < files.length) toast.error(t('chatGen.attachUnsupported', { n: files.length - taken.length }));
    if (!taken.length || !upload) return;
    setUploading((n) => n + 1);
    try {
      const [added, previews] = await Promise.all([
        upload(taken),
        Promise.all(taken.map((file) => (attachmentKind(file) === 'image' ? imagePreview(file).catch(() => undefined) : Promise.resolve(undefined)))),
      ]);
      const media = added.filter((item): item is Extract<ReferenceFileAdded, { assetId: string }> => item.kind !== 'file');
      const matched = media.length === taken.length;
      add(target, media.map((item, index) => ({ assetId: item.assetId, label: item.label, kind: item.kind, ...(matched && previews[index] ? { preview: previews[index] } : {}) })));
    } catch (error) {
      console.error('[chat] the reference files could not be added to the project', error);
      toast.error(t('chatGen.reference.uploadFailed'));
    } finally {
      setUploading((n) => n - 1);
    }
  };
  const ids = (list: readonly PickedReference[], max: number) => list.slice(0, max).map((item) => item.assetId);
  const picked = (): PickedReference[] => {
    if (intent === 'image') return slots.images.slice(0, support.images);
    if (input === 'frames') return [slots.first, support.lastFrame ? slots.last : undefined].filter((item): item is PickedReference => !!item);
    if (input === 'references') return [...slots.images.slice(0, support.images), ...slots.videos.slice(0, support.videos), ...slots.audios.slice(0, support.audios)];
    if (input === 'source') return slots.source ? [slots.source] : [];
    return [];
  };
  return {
    slots,
    setSlots,
    input,
    pickInput: setVideoInput,
    task,
    pickTask: setVideoTask,
    uploading,
    add,
    addFiles,
    clear: () => setSlots(NO_REFERENCE_SLOTS),
    sent: () => {
      if (intent === 'image') return slots.images.length && support.images ? { images: ids(slots.images, support.images) } : {};
      if (input === 'frames') return { ...(slots.first ? { firstFrame: slots.first.assetId } : {}), ...(support.lastFrame && slots.last ? { lastFrame: slots.last.assetId } : {}) };
      if (input === 'source') return task ? { ...(slots.source ? { sourceVideo: slots.source.assetId } : {}), videoTask: task, ...(task === 'extend' ? { extendDirection: 'after' as const } : {}) } : {};
      if (input === 'references') {
        return {
          ...(slots.images.length && support.images ? { images: ids(slots.images, support.images) } : {}),
          ...(slots.videos.length && support.videos ? { videos: ids(slots.videos, support.videos) } : {}),
          ...(slots.audios.length && support.audios ? { audios: ids(slots.audios, support.audios) } : {}),
        };
      }
      return {};
    },
    shown: () => picked().map((item) => ({ kind: item.kind, name: item.label, ...(item.preview ? { preview: item.preview } : {}) })),
    dropTarget: () => {
      if (intent === 'image') return support.images ? 'images' : null;
      if (input === 'frames') return slots.first && support.lastFrame ? 'last' : 'first';
      if (input === 'source') return 'source';
      return input === 'references' ? 'references' : null;
    },
  };
}

const KIND_ICON = { image: ImageIcon, video: Film, audio: Music } as const;
const TILE = 'border-line bg-canvas relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md border';

function ReferenceTile({ item, label, disabled, onRemove }: { item: PickedReference; label?: string; disabled?: boolean; onRemove: () => void }) {
  const Icon = KIND_ICON[item.kind];
  return (
    <span data-reference-tile={item.assetId} title={item.label} className={cn(TILE, 'group')}>
      {item.preview ? <img src={item.preview} alt="" className="size-full object-cover" /> : <Icon className="text-ink-3 size-4" />}
      {label ? <span className="bg-ink/60 text-canvas absolute inset-x-0 bottom-0 truncate px-0.5 text-center text-[9.5px] leading-[14px]">{label}</span> : null}
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        data-reference-remove={item.assetId}
        aria-label={t('chatGen.reference.remove', { name: item.label })}
        className="bg-ink/70 text-canvas absolute right-0.5 top-0.5 inline-flex size-4 items-center justify-center rounded-sm opacity-0 focus-visible:opacity-100 group-hover:opacity-100 disabled:hidden"
      >
        <X className="size-2.5" strokeWidth={3} />
      </button>
    </span>
  );
}

function AddTile({ target, kinds, label, elements, chosen, disabled, canUpload, onPick, onUpload }: {
  target: ReferenceTarget;
  kinds: readonly ReferenceKind[];
  label?: string;
  elements: readonly StudioElementRef[];
  chosen: ReadonlySet<string>;
  disabled?: boolean;
  canUpload: boolean;
  onPick: (picked: PickedReference) => void;
  onUpload: () => void;
}) {
  const seen = new Set<string>();
  const media = elements.flatMap((element) => {
    const local = element.localAsset;
    if (!local || !kinds.includes(local.kind) || chosen.has(local.assetId) || seen.has(local.assetId)) return [];
    seen.add(local.assetId);
    return [{ element, local }];
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={disabled} data-reference-add={target} aria-label={label ? `${t('chatGen.reference.add')} · ${label}` : t('chatGen.reference.add')} title={label ?? t('chatGen.reference.add')}
          className={cn(TILE, 'text-ink-3 hover:text-ink hover:border-ink-4 data-[state=open]:border-ink-4 flex-col gap-0.5 border-dashed disabled:opacity-40')}>
          <Plus className="size-4" strokeWidth={2} />
          {label ? <span className="max-w-full truncate px-0.5 text-[9.5px] leading-none">{label}</span> : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} collisionPadding={12} className="studio-scope z-[100] max-h-72 w-60 overflow-y-auto">
        <DropdownMenuLabel className="text-ink-4 text-[11px] font-normal">{t('chatGen.reference.fromProject')}</DropdownMenuLabel>
        {media.length ? media.map(({ element, local }) => {
          const Icon = KIND_ICON[local.kind];
          return (
            <DropdownMenuItem key={local.assetId} data-reference-option={local.assetId} className="text-xs" onSelect={() => onPick({ assetId: local.assetId, label: element.label, kind: local.kind })}>
              <Icon size={14} />
              <span className="min-w-0 truncate">{element.label}</span>
            </DropdownMenuItem>
          );
        }) : <div className="text-ink-4 px-2 py-1.5 text-xs">{t('chatGen.reference.noMedia')}</div>}
        {canUpload ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-reference-upload={target} className="text-xs" onSelect={onUpload}>
              <Upload size={14} />
              {t('chatGen.reference.upload')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ACCEPT: Record<ReferenceKind, string> = { image: 'image/*', video: 'video/*', audio: 'audio/*' };

export function GenerationReferenceSlots({ intent, refs, support, elements, disabled, canUpload }: {
  intent: 'image' | 'video';
  refs: GenerationReferencesState;
  support: ReferenceSupport;
  elements: readonly StudioElementRef[];
  disabled?: boolean;
  canUpload: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadTarget, setUploadTarget] = useState<ReferenceTarget | null>(null);
  const { slots } = refs;
  const target: ReferenceTarget | null = intent === 'image' ? (support.images ? 'images' : null) : refs.input === 'frames' ? 'first' : refs.input === 'references' ? 'references' : refs.input === 'source' ? 'source' : null;
  if (!target) return null;
  const upload = (to: ReferenceTarget) => {
    setUploadTarget(to);
    const input = fileRef.current;
    if (!input) return;
    input.accept = kindsFor(to, slots, support).map((kind) => ACCEPT[kind]).join(',');
    input.multiple = to === 'images' || to === 'references';
    input.click();
  };
  const remove = (assetId: string) => refs.setSlots((current) => ({
    ...current,
    images: current.images.filter((item) => item.assetId !== assetId),
    videos: current.videos.filter((item) => item.assetId !== assetId),
    audios: current.audios.filter((item) => item.assetId !== assetId),
    ...(current.first?.assetId === assetId ? { first: undefined } : {}),
    ...(current.last?.assetId === assetId ? { last: undefined } : {}),
    ...(current.source?.assetId === assetId ? { source: undefined } : {}),
  }));
  const addTile = (to: ReferenceTarget, label?: string) => {
    const chosen = new Set(to === 'first' || to === 'last' || to === 'source' ? [] : [...slots.images, ...slots.videos, ...slots.audios].map((item) => item.assetId));
    return <AddTile key={`add-${to}`} target={to} label={label} kinds={kindsFor(to, slots, support)} elements={elements} chosen={chosen} disabled={disabled} canUpload={canUpload} onPick={(picked) => refs.add(to, [picked])} onUpload={() => upload(to)} />;
  };
  const frame = (to: 'first' | 'last', label: string) => {
    const item = slots[to];
    return item
      ? <ReferenceTile key={to} item={item} label={label} disabled={disabled} onRemove={() => refs.setSlots((current) => ({ ...current, [to]: undefined }))} />
      : addTile(to, label);
  };
  const listed = target === 'images' ? slots.images : target === 'source' ? (slots.source ? [slots.source] : []) : [...slots.images, ...slots.videos, ...slots.audios];
  const full = kindsFor(target, slots, support).length === 0 || (target === 'images' && slots.images.length >= support.images);
  return (
    <div data-reference-slots={target === 'first' ? 'frames' : target} className="flex flex-wrap items-center gap-1.5 px-2.5 pt-2.5">
      {intent === 'video' && support.inputs.length > 1 && refs.input ? <VideoInputToggle value={refs.input} inputs={support.inputs} disabled={disabled} onChange={refs.pickInput} /> : null}
      {target === 'first' ? (
        <>
          {frame('first', t('chatGen.frameFirst'))}
          {support.lastFrame ? (
            <>
              <button
                type="button"
                data-reference-swap=""
                disabled={disabled || (!slots.first && !slots.last)}
                onClick={() => refs.setSlots((current) => ({ ...current, first: current.last, last: current.first }))}
                aria-label={t('chatGen.swapFrames')}
                title={t('chatGen.swapFrames')}
                className="text-ink-4 hover:text-ink inline-flex size-6 items-center justify-center rounded-md disabled:opacity-40"
              >
                <ArrowLeftRight className="size-3.5" />
              </button>
              {frame('last', t('chatGen.frameLast'))}
            </>
          ) : null}
        </>
      ) : target === 'source' ? (
        <>
          {slots.source ? <ReferenceTile item={slots.source} label={t('chatGen.sourceVideo')} disabled={disabled} onRemove={() => remove(slots.source!.assetId)} /> : addTile('source', t('chatGen.sourceVideo'))}
          <VideoTaskChoice refs={refs} tasks={support.tasks} disabled={disabled} />
        </>
      ) : (
        <>
          {listed.map((item) => <ReferenceTile key={item.assetId} item={item} disabled={disabled} onRemove={() => remove(item.assetId)} />)}
          {full ? null : addTile(target)}
        </>
      )}
      {refs.uploading ? <span data-reference-uploading="" className={TILE}><Spinner className="size-4" /></span> : null}
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length && uploadTarget) void refs.addFiles(uploadTarget, files);
        }}
      />
    </div>
  );
}

const COMPACT_SELECT = 'h-6 w-auto gap-1 rounded-md px-2 py-0 text-[11px]';

function VideoTaskChoice({ refs, tasks, disabled }: { refs: GenerationReferencesState; tasks: VideoTasks | undefined; disabled?: boolean }) {
  if (!tasks || !refs.task) return null;
  const offered: VideoTask[] = [...(tasks.edit ? ['edit' as const] : []), ...(tasks.extend.includes('after') ? ['extend' as const] : [])];
  return (
    <span data-video-task={refs.task}>
      <SimpleSelect value={refs.task} disabled={disabled || offered.length < 2} ariaLabel={t('chatGen.videoTask.title')} className={COMPACT_SELECT}
        options={offered.map((task) => ({ value: task, label: t(`chatGen.videoTask.${task}`) }))} onValueChange={(value) => refs.pickTask(value as VideoTask)} />
    </span>
  );
}

function VideoInputToggle({ value, inputs, disabled, onChange }: { value: VideoInput; inputs: readonly VideoInput[]; disabled?: boolean; onChange: (input: VideoInput) => void }) {
  return (
    <div role="group" data-video-input={value} aria-label={t('chatGen.videoInput.title')} className="bg-panel-2/35 mr-1 flex shrink-0 gap-0.5 rounded-md p-0.5">
      {inputs.map((input) => (
        <button
          key={input}
          type="button"
          disabled={disabled}
          aria-pressed={input === value}
          data-video-input-option={input}
          onClick={() => onChange(input)}
          className={cn('h-6 whitespace-nowrap rounded-md px-2 text-[11px] transition-colors disabled:opacity-40', input === value ? 'bg-panel-2 text-ink font-medium' : 'text-ink-3 hover:text-ink')}
        >
          {t(`chatGen.videoInput.${input}`)}
        </button>
      ))}
    </div>
  );
}
