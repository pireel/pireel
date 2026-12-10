'use client';


import { useEffect, useRef, useState } from 'react';
import { Check, Clock, X, Loader2 } from 'lucide-react';
import { type StudioToolDef, type StudioToolResult } from '@pireel/studio-engine/prompts';
import { studioToolDefFor } from '@pireel/studio-ui/v3-tool-defs';
import type { Composition } from '@pireel/studio-engine/composition';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import { useToolProgress } from '@pireel/studio-ui/tool-progress';
import { CutListCard, cutRowsOf } from '@pireel/studio-ui/chat-cut-list';
import { GraphicsPreviewBody } from '@pireel/studio-ui/chat-graphics-card';
import { AssetSearchResultsBody } from '@pireel/studio-ui/chat-asset-search-results';
import { AskUserCard } from '@pireel/studio-ui/chat-ask-card';
import { ApprovalCard } from '@pireel/studio-ui/chat-approval-card';
import { t } from '@pireel/studio-ui/i18n';
import { CoverToolCard } from '@pireel/studio-ui/cover-scene-dialog';
import type { CoverScene } from '@pireel/studio-ui/cover-scene';
import { CreditsShortfallBody, GeneratedAudioBody, GenerationJobsBody, type GenerationCardActions } from '@pireel/studio-ui/chat-generation-card';


const DUR_KEY = 'studio:tooldur:v1';
function typicalToolDuration(toolId: string): number | null {
  try {
    const m = JSON.parse(window.localStorage.getItem(DUR_KEY) ?? '{}') as Record<string, unknown>;
    const v = m[toolId];
    return typeof v === 'number' && v > 500 ? v : null;
  } catch {
    return null;
  }
}
function recordToolDuration(toolId: string, ms: number) {
  if (ms < 300) return;
  try {
    const m = JSON.parse(window.localStorage.getItem(DUR_KEY) ?? '{}') as Record<string, number>;
    const old = typeof m[toolId] === 'number' ? m[toolId] : null;
    m[toolId] = old ? Math.round(old * 0.6 + ms * 0.4) : Math.round(ms);
    window.localStorage.setItem(DUR_KEY, JSON.stringify(m));
  } catch {
  }
}


export interface ToolPartLike {
  type: string;
  state?: string;
  input?: Record<string, unknown>;
  output?: unknown;
  errorText?: string;
  toolName?: string;
}

const PREVIEW_TOOLS = new Set(['apply_component']);

function toolIdOf(part: ToolPartLike): string {
  if (part.type === 'dynamic-tool') return part.toolName ?? '';
  return part.type.startsWith('tool-') ? part.type.slice(5) : part.type;
}

export function analyzeVisualSourceLabel(part: ToolPartLike): string {
  const output = part.output && typeof part.output === 'object'
    ? part.output as { data?: unknown }
    : null;
  const data = output?.data && typeof output.data === 'object'
    ? output.data as { label?: unknown }
    : null;
  return typeof data?.label === 'string' ? data.label.trim().slice(0, 120) : '';
}

function SpeechAssetBody({ output }: { output: unknown }) {
  const data = output && typeof output === 'object' ? (output as { data?: unknown }).data : null;
  const asset = data && typeof data === 'object' ? (data as { asset?: unknown }).asset : null;
  if (!asset || typeof asset !== 'object') return null;
  const row = asset as { url?: unknown; label?: unknown };
  if (typeof row.url !== 'string' || !/^https?:\/\//i.test(row.url)) return null;
  return (
    <div className="border-line/70 border-t px-2.5 py-2">
      {typeof row.label === 'string' && row.label ? <div className="text-ink-3 mb-1.5 truncate text-[11px]">{row.label}</div> : null}
      <audio src={row.url} controls preload="metadata" className="h-8 w-full" />
    </div>
  );
}

function visibleToolError(error: string | undefined): string {
  if (!error || /(?:\b[a-z]+_[a-z_]+\b|Unknown operation|raw required|[{}]|\b(?:clipId|atFrame|durationFrames|yPct)\b)/i.test(error)) return t('chatGen.failed');
  return error.slice(0, 80);
}

const LOCAL_JOB = /^local_/;

function localJobStarted(part: ToolPartLike): boolean {
  const id = toolIdOf(part);
  if (id !== 'generate_image' && id !== 'generate_video') return false;
  const out = part.output as { status?: unknown; jobId?: unknown } | undefined;
  return out?.status === 'running' && typeof out.jobId === 'string' && LOCAL_JOB.test(out.jobId);
}

export function toolStatus(part: ToolPartLike): { kind: 'running' | 'started' | 'done' | 'error'; text: string } {
  const out = part.output as StudioToolResult | undefined;
  if (part.state === 'output-error') return { kind: 'error', text: visibleToolError(part.errorText) };
  if (part.state === 'output-available') {
    if (out && out.ok === false) return { kind: 'error', text: visibleToolError(out.error) };
    if (localJobStarted(part)) return { kind: 'started', text: t(toolIdOf(part) === 'generate_video' ? 'panels.generatingVideo' : 'panels.generatingImage') };
    return { kind: 'done', text: out?.summary?.slice(0, 60) || t('chatGen.done') };
  }
  return { kind: 'running', text: t('chatGen.running') };
}

function ToolBadge({ def, part, children, quiet }: { def: StudioToolDef; part: ToolPartLike; children?: React.ReactNode; quiet?: boolean }) {
  const st = toolStatus(part);
  const prog = useToolProgress(def.id);
  const live = st.kind === 'running' ? prog?.text ?? null : null;
  const icon =
    st.kind === 'running' ? (
      <Loader2 size={11} className="animate-spin" />
    ) : st.kind === 'error' ? (
      <X size={11} strokeWidth={2.2} />
    ) : st.kind === 'started' ? (
      <Clock size={11} strokeWidth={2.2} />
    ) : (
      <Check size={11} strokeWidth={2.2} />
    );
  const text = live ?? st.text;
  return (
    <div className="border-line/60 w-full overflow-hidden rounded-md border">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <span className="text-ink-2 grid h-5 w-5 shrink-0 place-items-center rounded bg-panel-2 text-[12px]">{def.icon}</span>
        <span className="text-ink-2 shrink-0 text-[12px] font-semibold">{t(def.label)}</span>
        <span className={`ml-auto shrink-0 ${st.kind === 'error' ? 'text-destructive' : 'text-ink-3'}`}>{icon}</span>
      </div>
      {text && !(quiet && st.kind === 'done') && (
        <div className={`border-line/70 break-words border-t px-2.5 py-1.5 text-[12px] leading-relaxed ${st.kind === 'error' ? 'text-destructive' : 'text-ink-3'}`}>
          {text}
        </div>
      )}
      {children}
    </div>
  );
}

function ToolCard({ def, part, children, quiet }: { def: StudioToolDef; part: ToolPartLike; children?: React.ReactNode; quiet?: boolean }) {
  const st = toolStatus(part);
  const running = st.kind === 'running';
  const prog = useToolProgress(def.id);
  const live = running ? prog : null;
  const instruction = typeof part.input?.instruction === 'string' ? (part.input.instruction as string) : '';
  const contextLabel = def.id === 'inspect_media' ? analyzeVisualSourceLabel(part) : instruction;

  const startRef = useRef<number | null>(null);
  if (running && startRef.current == null) startRef.current = Date.now();
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((x) => x + 1), 500);
    return () => clearInterval(id);
  }, [running]);
  const recordedRef = useRef(false);
  useEffect(() => {
    if (st.kind === 'done' && startRef.current != null && !recordedRef.current) {
      recordedRef.current = true;
      recordToolDuration(def.id, Date.now() - startRef.current);
    }
  }, [st.kind, def.id]);

  const elapsedS = running && startRef.current != null ? (Date.now() - startRef.current) / 1000 : 0;
  let timeText = '';
  if (running && elapsedS >= 1) {
    if (live?.frac != null && live.frac >= 0.99) {
      timeText = t('chatGen.wrappingUp', { s: Math.floor(elapsedS) });
    } else {
      let remain: number | null = null;
      if (live?.frac != null && live.frac > 0.05) remain = (elapsedS / live.frac) * (1 - live.frac);
      else {
        const typ = typicalToolDuration(def.id);
        if (typ != null) remain = typ / 1000 - elapsedS;
      }
      timeText = remain != null && remain >= 1 ? t('chatGen.elapsedRemaining', { a: Math.floor(elapsedS), b: Math.ceil(remain) }) : t('chatGen.elapsed', { s: Math.floor(elapsedS) });
    }
  }

  return (
    <div className="border-line/60 w-full overflow-hidden rounded-md border">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <span className="text-ink-2 grid h-5 w-5 shrink-0 place-items-center rounded bg-panel-2 text-[12px]">{def.icon}</span>
        <span className="text-ink-2 shrink-0 text-[12px] font-semibold">{t(def.label)}</span>
        {contextLabel && <span className="text-ink-4 truncate text-[12px]">{contextLabel}</span>}
        <span className={`ml-auto inline-flex min-w-0 shrink-0 items-center gap-1.5 text-[11px] ${st.kind === 'error' ? 'text-destructive' : 'text-ink-3'}`}>
          {running ? <Loader2 size={11} className="animate-spin" /> : st.kind === 'error' ? <X size={11} /> : st.kind === 'started' ? <Clock size={11} /> : <Check size={11} />}
          {running && <span className="tabular-nums">{timeText || t('chatGen.starting')}</span>}
        </span>
      </div>
      {!running && st.text && st.text !== t(def.label) && !(quiet && st.kind !== 'error' && st.kind !== 'started') && (
        <div className={`border-line/70 break-words border-t px-2.5 py-1.5 text-[12px] leading-relaxed ${st.kind === 'error' ? 'text-destructive' : 'text-ink-3'}`}>
          {st.text}
        </div>
      )}
      {running && (
        <div className="border-line/70 text-ink-3 border-t px-2.5 py-1.5 text-[12px] leading-relaxed">
          <div className="line-clamp-3">{live?.text || (def.busyText ? t(def.busyText) : t('chatGen.running'))}</div>
          {live?.items?.length ? (
            <div className="border-line/70 mt-2 max-h-52 space-y-1.5 overflow-y-auto border-t pt-2">
              {live.items.map((item) => {
                const fraction = Math.max(0, Math.min(1, item.frac));
                const done = fraction >= 1;
                return (
                  <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
                    <span className="text-ink-2 truncate" title={item.label}>{item.label}</span>
                    <span className="text-ink-4 tabular-nums">{done ? <Check size={11} /> : `${Math.round(fraction * 100)}%`}</span>
                    <div className="bg-line/50 col-span-2 h-0.5 overflow-hidden rounded-full">
                      <div className="bg-accent h-full transition-[width] duration-200" style={{ width: `${Math.round(fraction * 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
      {children}
      {running &&
        (live?.frac != null ? (
          <div className="bg-line/40 h-1 w-full">
            <div className="bg-accent h-full transition-[width] duration-200" style={{ width: `${Math.round(Math.max(0, Math.min(1, live.frac)) * 100)}%` }} />
          </div>
        ) : (
          <div className="bg-line/40 h-1 w-full overflow-hidden">
            <div className="bg-accent/70 h-full w-1/3 motion-reduce:animate-none" style={{ animation: 'hf-indet 1.2s ease-in-out infinite' }} />
          </div>
        ))}
    </div>
  );
}

function IconsBody({ output }: { output: unknown }) {
  const data = (output as StudioToolResult | undefined)?.data as { icons?: Array<{ name?: unknown; svg?: unknown }> } | undefined;
  const icons = Array.isArray(data?.icons)
    ? data.icons.filter((i): i is { name: string; svg: string } => !!i && typeof i.name === 'string' && typeof i.svg === 'string')
    : [];
  if (!icons.length) return null;
  return (
    <div className="border-line/70 border-t p-2">
      <div className="grid grid-cols-6 gap-1.5">
        {icons.map((ic) => (
          <div
            key={ic.name}
            title={ic.name}
            className="border-line/70 bg-panel text-ink-2 grid aspect-square place-items-center rounded border p-2 [&_svg]:h-full [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: ic.svg }}
          />
        ))}
      </div>
    </div>
  );
}

export function renderToolPart(part: ToolPartLike, key: string, opts?: { onLocate?: (sec: number) => void; getComp?: () => Composition; generation?: GenerationCardActions; coverScene?: CoverScene | null; onOpenCover?: () => void; localAssetIndex?: readonly LocalAssetIndexEntry[]; projectId?: string }): React.ReactNode {
  const id = toolIdOf(part);
  if (id === "generate_cover") return <CoverToolCard key={key} scene={opts?.coverScene} onOpen={opts?.onOpenCover} />;
  const def = studioToolDefFor(id);
  if (!def) return null;
  if (id === 'ask_user' && (part.input as { kind?: unknown } | undefined)?.kind === 'approval') return <div key={key}><ApprovalCard part={part} /></div>;
  if (id === 'ask_user') return <div key={key}><AskUserCard part={part} /></div>;
  if (id === 'request_approval') return <div key={key}><ApprovalCard part={part} /></div>;
  if (id === 'generate_foley'
    && (part.state === 'input-available' || part.state === 'input-streaming')) {
    return <div key={key}><ApprovalCard part={part} /></div>;
  }
  if (id === 'remove_words' && part.state === 'output-available') {
    const rows = cutRowsOf(part.output);
    const out = part.output as StudioToolResult | undefined;
    if (rows && out?.ok !== false) return <div key={key}><CutListCard summary={out?.summary ?? ''} rows={rows} onLocate={opts?.onLocate} /></div>;
  }
  const preview =
    PREVIEW_TOOLS.has(id) && opts?.getComp ? <GraphicsPreviewBody toolId={id} part={part} getComp={opts.getComp} /> : null;
  const assetResults = id === 'search_assets' && part.state === 'output-available'
    ? <AssetSearchResultsBody output={part.output} localAssetIndex={opts?.localAssetIndex} projectId={opts?.projectId} />
    : null;
  const speechAsset = id === 'generate_speech' && part.state === 'output-available'
    ? <SpeechAssetBody output={part.output} />
    : null;
  const iconsResults = id === 'get_icons' && part.state === 'output-available'
    ? <IconsBody output={part.output} />
    : null;
  const args = ((part.input as { args?: Record<string, unknown> } | undefined)?.args ?? part.input ?? {}) as Record<string, unknown>;
  const promptArg = typeof args.prompt === 'string' ? args.prompt : typeof args.text === 'string' ? args.text : '';
  const out = part.output as StudioToolResult | undefined;
  const shortfall = part.state === 'output-available' && out?.ok === false && typeof out.error === 'string' && /insufficient_tokens/i.test(out.error)
    ? <CreditsShortfallBody error={out.error} />
    : null;
  const jobIds = part.state === 'output-available' && out?.ok !== false && (id === 'generate_image' || id === 'generate_video')
    ? ((out?.data as { ids?: unknown } | undefined)?.ids as unknown[] | undefined)?.filter((value): value is string => typeof value === 'string') ?? []
    : [];
  const generation = jobIds.length && opts?.generation
    ? <GenerationJobsBody ids={jobIds} kind={id === 'generate_video' ? 'video' : 'image'} prompt={promptArg} actions={opts.generation} isCover={args.purpose === 'cover'} />
    : id === 'generate_audio' && part.state === 'output-available' && opts?.generation
      ? <GeneratedAudioBody output={part.output} prompt={promptArg} actions={opts.generation} />
      : null;
  const body = shortfall ?? preview ?? assetResults ?? speechAsset ?? iconsResults ?? generation;
  const quiet = !!(preview ?? assetResults ?? speechAsset ?? iconsResults ?? generation);
  return (
    <div key={key}>
      {def.kind === 'card' ? (
        <ToolCard def={def} part={part} quiet={quiet}>
          {body}
        </ToolCard>
      ) : (
        <ToolBadge def={def} part={part} quiet={quiet}>
          {body}
        </ToolBadge>
      )}
    </div>
  );
}
