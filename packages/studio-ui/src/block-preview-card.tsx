'use client';


import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { type Block, type Composition, assembleBlockHtml, blockPreviewDoc, previewMiniComp } from '@pireel/studio-engine/composition';
import { getTheme, themeVarsCss } from '@pireel/studio-engine/theme';
import { injectPreviewRuntime } from './sample-composition';
import { loadGsap as loadStageGsap, PreviewStageHost } from './preview-stage-host';
import { injectPreviewContentBoundsReporter, type PreviewContentBounds } from './preview-content-bounds';

const CHECKER_STYLE: CSSProperties = {
  backgroundColor: '#ffffff',
  backgroundImage:
    'linear-gradient(45deg,#eceef2 25%,transparent 25%,transparent 75%,#eceef2 75%),linear-gradient(45deg,#eceef2 25%,transparent 25%,transparent 75%,#eceef2 75%)',
  backgroundSize: '12px 12px',
  backgroundPosition: '0 0,6px 6px',
};

export function BlockPreviewFrame({
  comp,
  block,
  width,
  height,
  animate = false,
  replayKey,
  playOnReady = false,
  showLoading = false,
  onReady,
  ground = 'checker',
  fit = 'inset',
  focus,
  focusContent = false,
  children,
}: {
  comp: Composition;
  block: Block;
  width: number;
  height?: number;
  ground?: 'stage' | 'checker';
  fit?: 'canvas' | 'inset';
  focus?: { x: number; y: number; w: number; h: number };
  focusContent?: boolean;
  animate?: boolean | 'hover' | 'manual';
  replayKey?: number;
  onReady?: () => void;
  playOnReady?: boolean;
  showLoading?: boolean;
  children?: ReactNode;
}) {
  const stageRef = useRef<PreviewStageHost | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || nearViewport) return;
    if (typeof IntersectionObserver === 'undefined') { setNearViewport(true); return; }
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNearViewport(true); }, { rootMargin: '300px' });
    observer.observe(box);
    return () => observer.disconnect();
  }, [nearViewport]);
  const docLoop = animate === 'manual' ? 'hover' : animate;
  const docKey = [
    block.id,
    block.templateId,
    `${comp.width}x${comp.height}`,
    comp.theme ?? '',
    JSON.stringify(comp.palette ?? null),
    ground,
    String(docLoop),
    block.durationSec,
    JSON.stringify(block.box ?? null),
    String(focusContent),
  ].join('|');
  const latest = useRef(block);
  latest.current = block;
  const doc = useMemo(
    () => {
      const base = injectPreviewRuntime(blockPreviewDoc(comp, latest.current, { loop: docLoop, ground }));
      return focusContent ? injectPreviewContentBoundsReporter(base, block.id) : base;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [block.id, docKey, focusContent],
  );
  const [loadedDocKey, setLoadedDocKey] = useState<string | null>(null);
  const documentReady = loadedDocKey === docKey;
  const [measuredFocus, setMeasuredFocus] = useState<PreviewContentBounds | null>(null);
  useEffect(() => setMeasuredFocus(null), [docKey]);
  const boundsListener = useRef<((event: { data: unknown }) => void) | null>(null);
  useEffect(() => {
    if (!focusContent) return;
    const onMessage = (event: { data: unknown }) => {
      const data = event.data as { type?: unknown; blockId?: unknown; rect?: Partial<PreviewContentBounds> } | null;
      if (!data || data.type !== 'hf:previewContentBounds' || data.blockId !== block.id) return;
      const rect = data.rect;
      const next = rect && [rect.x, rect.y, rect.w, rect.h].every((value) => typeof value === 'number' && Number.isFinite(value))
        ? { x: rect.x!, y: rect.y!, w: Math.max(1, rect.w!), h: Math.max(1, rect.h!) }
        : null;
      if (!next) return;
      setMeasuredFocus((previous) =>
        previous && Math.abs(previous.x - next.x) < 0.5 && Math.abs(previous.y - next.y) < 0.5 && Math.abs(previous.w - next.w) < 0.5 && Math.abs(previous.h - next.h) < 0.5
          ? previous
          : next,
      );
    };
    boundsListener.current = onMessage;
    return () => { boundsListener.current = null; };
  }, [block.id, focusContent]);
  const patchedKey = useRef(docKey);
  useEffect(() => {
    if (patchedKey.current !== docKey) {
      patchedKey.current = docKey;
      return;
    }
    const mini = previewMiniComp(comp, block);
    const r = assembleBlockHtml({ ...block, startSec: 0 }, mini);
    stageRef.current?.contentWindow.postMessage({ type: 'hf:blockAdd', blockId: block.id, html: r.html, timelineBody: r.timelineBody }, '*');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block, docKey]);
  const inset = fit === 'canvas' ? 1 : ground === 'checker' ? 0.86 : 1;
  const h = height ?? Math.round(comp.height * (width / comp.width));
  const framedFocus = focus ?? (focusContent ? measuredFocus ?? undefined : undefined);
  const scale = framedFocus ? Math.min((width * inset) / framedFocus.w, (h * inset) / framedFocus.h) : Math.min(width / comp.width, h / comp.height) * inset;
  const padX = framedFocus ? Math.round(width / 2 - (framedFocus.x + framedFocus.w / 2) * scale) : Math.round((width - comp.width * scale) / 2);
  const padY = framedFocus ? Math.round(h / 2 - (framedFocus.y + framedFocus.h / 2) * scale) : Math.round((h - comp.height * scale) / 2);
  const docKeyRef = useRef(docKey);
  docKeyRef.current = docKey;
  const readyRef = useRef({ onReady, playOnReady });
  readyRef.current = { onReady, playOnReady };
  const attachStage = (element: HTMLDivElement | null) => {
    if (!element || stageRef.current?.element === element) return;
    stageRef.current?.dispose();
    const stage = new PreviewStageHost(element);
    stage.onMessage = (event) => boundsListener.current?.(event);
    stage.addEventListener('load', () => {
      setLoadedDocKey(docKeyRef.current);
      readyRef.current.onReady?.();
      if (readyRef.current.playOnReady) stage.contentWindow.postMessage({ type: 'hf-loop', on: true, once: true }, '*');
    });
    stageRef.current = stage;
  };
  useEffect(() => {
    const stage = stageRef.current;
    if (stage && nearViewport && stage.srcdoc !== doc) stage.srcdoc = doc;
  }, [doc, nearViewport]);
  useEffect(() => () => { stageRef.current?.dispose(); stageRef.current = null; }, []);
  const setLoop = (on: boolean, once = false) => stageRef.current?.contentWindow.postMessage({ type: 'hf-loop', on, once }, '*');
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (replayKey !== undefined) setLoop(true, true);
  }, [replayKey]);
  return (
    <div
      ref={boxRef}
      className={`relative overflow-hidden ${ground === 'checker' ? '' : 'bg-black/40'}`}
      style={{ width, height: h, ...(ground === 'checker' ? CHECKER_STYLE : {}) }}
      onPointerEnter={animate === 'hover' ? () => setLoop(true) : undefined}
      onPointerLeave={animate === 'hover' ? () => setLoop(false) : undefined}
    >
      <div
        ref={attachStage}
        data-block-preview-stage
        className="pointer-events-none"
        style={{ position: 'absolute', left: padX, top: padY, width: comp.width, height: comp.height, transform: `scale(${scale})`, transformOrigin: 'top left' }}
      />
      {showLoading && !documentReady && (
        <div data-preview-loading className="bg-panel-2/85 absolute inset-0 z-10 flex items-center justify-center">
          <span className="border-ink-4 border-t-ink size-4 animate-spin rounded-full border-2" />
        </div>
      )}
      {children}
    </div>
  );
}

type GsapLike = { timeline: (o?: Record<string, unknown>) => GsapTimeline };
interface GsapTimeline {
  play(t?: number): void;
  pause(t?: number): void;
  progress(v: number): GsapTimeline;
  time(): number;
  isActive(): boolean;
  kill(): void;
}
const loadGsap = (): Promise<GsapLike | null> => loadStageGsap() as Promise<GsapLike | null>;

export interface PreviewPerson {
  front?: boolean;
  strokeColor?: string | null;
  size?: 'hero' | 'corner';
}

function PersonBust({ person, canvasH }: { person: PreviewPerson; canvasH: number }) {
  const h = Math.round(canvasH * (person.size === 'corner' ? 0.46 : 0.62));
  return (
    <svg
      viewBox="0 0 200 220"
      style={{
        position: 'absolute',
        right: person.size === 'corner' ? '2.5%' : '6%',
        bottom: -Math.round(h * 0.04),
        height: h,
        pointerEvents: 'none',
        ...(person.strokeColor ? { filter: 'drop-shadow(0 10px 22px rgb(0 0 0 / 0.2))' } : {}),
      }}
      aria-hidden
    >
      <path
        d="M100 14c24 0 41 19 41 45 0 19-9 35-22 43 38 9 66 38 75 84 3 16-7 30-23 30H29c-16 0-26-14-23-30 9-46 37-75 75-84-13-8-22-24-22-43 0-26 17-45 41-45z"
        fill="var(--panel-2)"
        stroke={person.strokeColor ?? 'var(--line)'}
        strokeWidth={person.strokeColor ? 14 : 2}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InlineBlockPreview({
  comp,
  block,
  width,
  animate = false,
  person = null,
  ground = 'checker',
  backdrop,
  replayKey,
  children,
}: {
  comp: Composition;
  block: Block;
  width: number;
  animate?: boolean | 'hover';
  person?: PreviewPerson | null;
  ground?: 'stage' | 'checker' | 'none';
  backdrop?: ReactNode;
  replayKey?: string | number;
  children?: ReactNode;
}) {
  const { html, timelineBody } = useMemo(() => assembleBlockHtml(block, comp), [block, comp]);
  const theme = getTheme(comp.theme);
  const vars = useMemo(() => themeVarsCss(theme, comp.palette), [theme, comp.palette]);
  const stageBg = comp.palette?.paper ?? theme.background;
  const inset = ground === 'checker' ? 0.86 : 1;
  const scale = (width / comp.width) * inset;
  const h = Math.round(comp.height * (width / comp.width));
  const padX = Math.round((width * (1 - inset)) / 2);
  const padY = Math.round((h * (1 - inset)) / 2);
  const tlRef = useRef<GsapTimeline | null>(null);
  const replayAt = useRef(-Infinity);
  const resumeAt = useRef<{ body: string; time: number } | null>(null);
  const firstReplayKey = useRef(replayKey);
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    let dead = false;
    if (content.current) content.current.innerHTML = html;
    void loadGsap().then((g) => {
      if (dead || !g) return;
      const tl = g.timeline(animate === true ? { paused: true, repeat: -1, repeatDelay: 1.2 } : { paused: true });
      try {
        new Function('tl', 'gsap', timelineBody)(tl, g);
      } catch (error) {
        console.warn('[inline preview] timeline failed', error);
      }
      tlRef.current = tl;
      const resume = resumeAt.current?.body === timelineBody ? resumeAt.current.time : null;
      resumeAt.current = null;
      if (animate === true || performance.now() - replayAt.current < 1000) tl.play(0);
      else if (resume != null) tl.play(resume);
      else tl.progress(1).pause();
    });
    return () => {
      dead = true;
      if (tlRef.current?.isActive()) resumeAt.current = { body: timelineBody, time: tlRef.current.time() };
      tlRef.current?.kill();
      tlRef.current = null;
    };
  }, [timelineBody, html, animate]);
  useLayoutEffect(() => {
    if (replayKey === undefined || replayKey === firstReplayKey.current) return;
    firstReplayKey.current = undefined;
    replayAt.current = performance.now();
    tlRef.current?.play(0);
  }, [replayKey]);

  return (
    <div
      className="relative overflow-hidden"
      style={{ width, height: h, ...(ground === 'checker' ? CHECKER_STYLE : {}) }}
      onPointerEnter={animate === 'hover' ? () => tlRef.current?.play(0) : undefined}
      onPointerLeave={animate === 'hover' ? () => tlRef.current?.progress(1).pause() : undefined}
    >
      <div
        ref={(el) => {
          if (el)
            el.style.cssText = `position:absolute;left:${padX}px;top:${padY}px;width:${comp.width}px;height:${comp.height}px;transform:scale(${scale});transform-origin:top left;overflow:hidden;${ground !== 'stage' ? 'background:transparent;' : `background:${stageBg};`}${vars}font-family:var(--font-body);color:var(--fg);`;
        }}
      >
        {backdrop}
        {person && !person.front && <PersonBust person={person} canvasH={comp.height} />}
        <div ref={content} style={{ position: 'absolute', inset: 0 }} />
        {person?.front && <PersonBust person={person} canvasH={comp.height} />}
      </div>
      {children}
    </div>
  );
}
