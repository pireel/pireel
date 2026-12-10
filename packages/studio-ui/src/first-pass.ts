import type {CaptionStyle, EditorDocumentV2} from '@pireel/studio-engine/composition';
import type {PlaybookSnapshot} from '@pireel/studio-engine/project-brand-metadata';
import type {WorkflowUsage} from '@pireel/studio-engine/workflow';
import type {EditingRunConfig} from '@pireel/studio-engine/editing-run-config';



export const FIRST_PASS_STEPS = ['transcribe', 'pauses', 'cleanup', 'captions', 'denoise', 'logo', 'loudness'] as const;

export type FirstPassStepId = typeof FIRST_PASS_STEPS[number];

export type FirstPassStepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export interface FirstPassStep {
  id: FirstPassStepId; status: FirstPassStepStatus; detail?: string;
  ms?: number;
}

export const FINE_CUT_SKILLS = ['graphics', 'b-roll', 'sound'] as const;

export type FineCutSkill = typeof FINE_CUT_SKILLS[number];

export type EditingEvidence = Record<FineCutSkill, string[]> & { zoom?: string[]; transitions?: string[]; emptyMusicTracks?: string[] };

export interface FineCutItem { id: FineCutSkill; status: 'running' | 'done' | 'not-needed' | 'not-added' | 'stopped'; count: number }

export interface FirstPassReport {
  state: 'running' | 'stopped' | 'done' | 'partial' | 'failed';
  steps: FirstPassStep[];
  credits: number;
  sourceAssetId?: string;
  captionHighlights?: { assetId: string; mode: 'keywords' | 'numbers'; signature: string; items: { index: number; text: string }[]; applied: boolean }[];
  cleanup?: Record<string, { analysis?: { cuts: { seg: number; text: string; keep: number; kind: 'retake' | 'false-start' | 'crew-talk'; range: [number, number] }[]; sensitive: { seg: number; text: string; range: [number, number] }[]; unsure: { seg: number; text: string; note: string }[] }; applied: string[] }>;
  summary?: string;
}


export function fineCutClipIds(document: EditorDocumentV2): EditingEvidence {
  const ids: EditingEvidence = { graphics: [], 'b-roll': [], sound: [], zoom: [], transitions: (document.timeline.transitions ?? []).map(transition => transition.id), emptyMusicTracks: document.timeline.tracks.filter(track => track.role === 'music' && !track.clips.length).map(track => track.id) };
  for (const track of document.timeline.tracks) {
    if (track.role === 'managedCaptions' || track.hidden) continue;
    for (const clip of track.clips) {
      if (!clip.enabled) continue;
      if ((clip.kind === 'narrative' || clip.kind === 'media') && clip.keyframes?.placement?.some((key) => key.crop)) ids.zoom!.push(clip.id);
      if (clip.kind === 'graphic') ids.graphics.push(clip.id);
      else if ((clip.kind === 'media' || clip.kind === 'narrative') && track.type === 'visual' && track.id !== document.semantics.primaryNarrativeTrackId && clip.assetId !== 'brand-logo') ids['b-roll'].push(clip.id);
      else if (clip.kind === 'audio' && track.role !== 'narration' && track.role !== 'music') ids.sound.push(clip.id);
    }
  }
  return ids;
}


function storyOf(document: EditorDocumentV2) {
  const primary = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  return { primary, story: [...(primary?.clips ?? [])].sort((a, b) => a.startFrame - b.startFrame) };
}

function storyIsCut(document: EditorDocumentV2): boolean {
  const { story } = storyOf(document);
  const whole = (clip: (typeof story)[number], index: number) => {
    if (clip.kind !== 'narrative') return false;
    const sourceSec = document.assets[clip.assetId]?.metadata.durationSec;
    const previous = story[index - 1];
    return clip.sourceInSec <= 0.05 && (sourceSec === undefined || clip.sourceOutSec >= sourceSec - 0.05)
      && (!previous || previous.startFrame + previous.durationFrames === clip.startFrame)
      && story.findIndex((other) => other.kind === 'narrative' && other.assetId === clip.assetId) === index;
  };
  return !story.every(whole);
}

export function observedFirstPassSteps(steps: Record<FirstPassStepId, boolean>, document: EditorDocumentV2): FirstPassStep[] {
  const { story } = storyOf(document);
  const captionTrack = document.timeline.tracks.find((track) => track.id === document.semantics.managedCaptionTrackId);
  const seen: Record<FirstPassStepId, boolean> = {
    transcribe: story.some((clip) => 'assetId' in clip && !!clip.assetId && !!document.semantics.transcripts[clip.assetId]?.length),
    pauses: storyIsCut(document),
    cleanup: storyIsCut(document),
    captions: !!captionTrack?.clips.length || !!document.appearance.captionStyle?.on,
    denoise: !!document.processing?.audioDenoise,
    logo: document.timeline.tracks.some((track) => track.clips.some((clip) => 'assetId' in clip && clip.assetId === 'brand-logo')),
    loudness: !!document.processing?.loudness,
  };
  return FIRST_PASS_STEPS.map((id) => ({ id, status: !steps[id] ? 'skipped' : seen[id] ? 'done' : 'pending' }));
}

export function documentIsEdited(document: EditorDocumentV2): boolean {
  const { primary } = storyOf(document);
  return storyIsCut(document)
    || document.timeline.tracks.some((track) => track !== primary && track.role !== 'managedCaptions' && track.clips.length > 0)
    || !!document.appearance.captionStyle?.on
    || !!document.timeline.transitions?.length
    || !!document.processing?.audioDenoise || !!document.processing?.loudness;
}


export interface FirstPassToolResult { ok: boolean; summary?: string; error?: string; data?: unknown }

export interface FirstPassHost {
  projectId?: string;
  document(): EditorDocumentV2;
  brand: PlaybookSnapshot | null;
  skills: readonly string[];
  tool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<FirstPassToolResult>;
  setUsageSink(sink: ((usage: WorkflowUsage) => void) | null): void;
  applyCaptionPreset(preset: string, style: Partial<CaptionStyle>): Promise<void>;
  captionsOn(): boolean;
  replaceDocument(document: EditorDocumentV2): boolean;
  patchLoudness(loudness: { targetLufs: number; gainDb: number }): boolean;
  measureMixLoudness(): Promise<number | null>;
  persist?(): Promise<void>;
}


export interface RoughCutExecution {
  config?: EditingRunConfig;
  skills?: readonly string[];
  resume?: FirstPassReport;
  onProgress?(report: FirstPassReport): void;
  onLateUsage?(usage: WorkflowUsage): void;
  persist?(): Promise<void>;
}


export interface FirstPassOutcome { report: FirstPassReport; note: string; stopped: boolean; baseline: Record<FineCutSkill, string[]> }
let runner: ((...args:Parameters<typeof runFirstPass>)=>Promise<FirstPassOutcome>) | undefined;
export type OneClickEditKind = 'clean' | 'request' | 'creative';
let startupHint: (kind: OneClickEditKind) => string = () => '';
export function setFirstPassRunner(value: typeof runner, hint: string | ((kind: OneClickEditKind) => string) = '') { runner = value; startupHint = typeof hint === 'string' ? () => hint : hint; }
export const firstPassStartupHint = (kind: OneClickEditKind = 'creative') => startupHint(kind);
export async function runFirstPass(host: FirstPassHost, onUpdate: (report: FirstPassReport) => void, options: { steps?: readonly FirstPassStepId[]; pauses?: 'tight' | 'moderate' | 'natural'; signal?: AbortSignal; onLateUsage?: (usage: WorkflowUsage) => void; resume?: FirstPassReport } = {}): Promise<FirstPassOutcome>{
 if(!runner)throw new Error('This host has not configured an automatic editing workflow.');
 return runner(host,onUpdate,options);
}
