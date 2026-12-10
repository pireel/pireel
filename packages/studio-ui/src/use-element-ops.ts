'use client';


import { type MutableRefObject, useState } from 'react';
import { toast } from '@pireel/ui/toast';
import {
  type Block,
  type Composition,
  type EditorDocumentV2,
  type VideoShot,
  blockId,
  blockKind,
  freeTrack,
  isSentenceCaption,
} from '@pireel/studio-engine/composition';
import type { DocumentCommitter } from '@pireel/studio-ui/document-commit';
import { getTheme, themeVarsCss } from '@pireel/studio-engine/theme';
import { kitElement } from '@pireel/studio-engine/kit-templates';
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import { studioProviders } from '@pireel/studio-engine/providers';
import { HARD_LINT_CODES, lintBlock } from '@pireel/studio-engine/block-lint';
import { addElementEntry } from '@pireel/studio-ui/element-history';
import type { GenElementResult } from '@pireel/studio-ui/element-history';
import { fitElementDesignBox } from '@pireel/studio-ui/element-insert-geometry';
import type { StudioChatHandle } from '@pireel/studio-ui/studio-chat';
import { t } from '@pireel/studio-ui/i18n';
import { componentContentSyncTarget } from '@pireel/studio-ui/component-content-sync';
import { fitEditableBoxIntoSafeArea, normalizeElementForInsert } from '@pireel/studio-ui/editable-block-geometry';
import { editorErrorMessage } from '@pireel/studio-ui/editor-error';

export interface ElementOpsDeps {
  projectId: string;
  playing: boolean;
  compRef: MutableRefObject<Composition>;
  tRef: MutableRefObject<number>;
  asrRef: MutableRefObject<AsrSegment[] | null>;
  elementTargetRef: MutableRefObject<string | null>;
  chatRef: MutableRefObject<StudioChatHandle | null>;
  documentRef: MutableRefObject<EditorDocumentV2>;
  commit: DocumentCommitter['commit'];
  setSelectedId: (id: string | null) => void;
  setSelectedShotId: (id: string | null) => void;
  setPendingInsert: (box: { x: number; y: number; w: number; h: number } | null) => void;
  setGenRefreshTick: (fn: (n: number) => number) => void;
  applyT: (v: number) => void;
  ensureShots: (c: Composition) => VideoShot[];
  mappedCaptionSegs: (shots: VideoShot[], narr: AsrSegment[] | null) => AsrSegment[];
  composeBlockChecked: (
    seed: { id: string; kind: string; innerHtml: string; timelineBody: string; label?: string },
    instruction: string,
    onDelta?: (raw: string) => void,
    opts?: { kit?: boolean; current?: { component: string; props: Record<string, unknown> } | null },
  ) => Promise<{ innerHtml: string; timelineBody: string; note: string; kit?: { component: string; props: Record<string, unknown> }; declined?: boolean }>;
  insertKitBlock: (templateId: string, props?: Record<string, unknown>) => void;
  openChat: () => void;
}

export function useElementOps(deps: ElementOpsDeps) {
  const {
    projectId, playing, compRef, tRef, asrRef, elementTargetRef, chatRef, documentRef, commit, setSelectedId, setSelectedShotId,
    setPendingInsert, setGenRefreshTick, applyT, ensureShots, mappedCaptionSegs,
    composeBlockChecked, insertKitBlock, openChat,
  } = deps;
  const generateElementStandalone = async (prompt: string, base?: GenElementResult): Promise<GenElementResult> => {
    const seed = base
      ? { id: blockId('ai'), kind: 'custom', innerHtml: base.innerHtml.replaceAll(base.seedId, 'SEED_'), timelineBody: base.timelineBody.replaceAll(base.seedId, 'SEED_'), label: base.label }
      : { id: blockId('ai'), kind: 'custom', innerHtml: '<div></div>', timelineBody: '', label: t('workbench.newElement') };
    if (base) {
      seed.innerHtml = seed.innerHtml.replaceAll('SEED_', seed.id);
      seed.timelineBody = seed.timelineBody.replaceAll('SEED_', seed.id);
    }
    const instruction = base
      ? `Edit this element's current implementation as requested (keep everything not mentioned as-is): ${prompt}`
      : `Create a new overlay element (title / big number / list / kinetic caption — pick per the content): ${prompt}`;
    const kitOpts = base?.kit ? { kit: true, current: base.kit } : undefined;
    let parsed = await composeBlockChecked(seed, instruction, undefined, kitOpts);
    if (parsed.declined) parsed = await composeBlockChecked(seed, instruction);
    if (parsed.kit) {
      const pv = kitElement(parsed.kit.component, seed.id, parsed.kit.props, { w: 1920, h: 1080 });
      return { seedId: seed.id, innerHtml: pv.innerHtml, timelineBody: pv.timelineBody, label: prompt.slice(0, 12), designW: 1920, designH: 1080, kit: parsed.kit };
    }
    return { seedId: seed.id, innerHtml: parsed.innerHtml, timelineBody: parsed.timelineBody, label: prompt.slice(0, 12) };
  };
  const insertGeneratedElement = (el: GenElementResult, prompt: string, atSec?: number, durationSec?: number) => {
    if (el.kit) {
      if (atSec != null) applyT(Math.max(0, atSec));
      insertKitBlock(`kit:${el.kit.component}`, el.kit.props);
      return;
    }
    const dW = el.designW ?? compRef.current.width;
    const dH = el.designH ?? compRef.current.height;
    const geom = el.insertFit === 'canvas'
      ? { innerHtml: el.innerHtml, box: { x: 0, y: 0, w: 1, h: 1 } }
      : normalizeElementForInsert(el, dW, dH, { fullFluid: !!(el.designW && el.designH) });
    if (el.designW && el.designH) {
      geom.box = fitElementDesignBox({
        canvasW: compRef.current.width,
        canvasH: compRef.current.height,
        designW: el.designW,
        designH: el.designH,
        sourceBox: geom.box,
        initialScale: el.insertScale,
      });
    }
    if (el.insertFit !== 'canvas') {
      geom.box = fitEditableBoxIntoSafeArea(geom.box, compRef.current.width, compRef.current.height);
    }
    if (!geom.innerHtml.includes('data-hf-baked')) {
      const bakeVars = el.presetId ? themeVarsCss(getTheme('general')) : themeVarsCss(getTheme(compRef.current.theme), compRef.current.palette);
      geom.innerHtml += `\n<style data-hf-baked>#${el.seedId}{${bakeVars}}</style>`;
    }
    const targetId = elementTargetRef.current;
    const tb = targetId ? compRef.current.blocks.find((b) => b.id === targetId) : null;
    const tbSlots = tb?.slots as { media?: { url?: string }; spec?: unknown } | undefined;
    if (tb && blockKind(tb) === 'media' && !tbSlots?.media?.url && typeof tbSlots?.spec !== 'string') {
      elementTargetRef.current = null;
      const edit = commit({ op: 'overlay.patch', input: {
        updates: [{
          clipId: tb.id,
          block: {
            templateId: 'custom',
            slots: {
              innerHtml: geom.innerHtml.replaceAll(el.seedId, tb.id),
              timelineBody: el.timelineBody.replaceAll(el.seedId, tb.id),
              ...(el.presetId ? { presetId: el.presetId } : {}),
              ...(el.presetVersion ? { presetVersion: el.presetVersion } : {}),
            },
            label: el.label || prompt.slice(0, 12),
          },
        }],
      } });
      if (!edit.ok) {
        toast.error(editorErrorMessage(edit.error));
        return;
      }
      setSelectedShotId(null);
      setSelectedId(tb.id);
      if (!playing) applyT(Math.max(0, tb.startSec + 0.01));
      toast.success(t('workbench.filledIntoElementCard'));
      return;
    }
    const newId = blockId('cst');
    const at = Math.max(0, Math.round((atSec ?? tRef.current) * 100) / 100);
    const dur = durationSec && durationSec > 0 ? Math.round(durationSec * 100) / 100 : 3;
    const nb: Block = {
      id: newId,
      templateId: 'custom',
      slots: {
        innerHtml: geom.innerHtml.replaceAll(el.seedId, newId),
        timelineBody: el.timelineBody.replaceAll(el.seedId, newId),
        ...(el.presetId ? { presetId: el.presetId } : {}),
        ...(el.presetVersion ? { presetVersion: el.presetVersion } : {}),
      },
      startSec: at,
      durationSec: dur,
      trackIndex: freeTrack(compRef.current.blocks, at, dur),
      label: el.label || prompt.slice(0, 12),
      box: geom.box,
    };
    const inserted = commit({ op: 'overlay.insert', input: { block: nb } });
    if (!inserted.ok) {
      toast.error(editorErrorMessage(inserted.error));
      return;
    }
    if (nb.box) setPendingInsert(nb.box);
    setSelectedShotId(null);
    setSelectedId(newId);
    if (!playing) applyT(Math.max(0, nb.startSec + 0.01));
    toast.success(t('workbench.elementInserted'));
  };
  const bumpBlockLayer = (b: Block, dir: 1 | -1) => {
    const stackOrder = Math.max(1, Math.min(55, b.trackIndex + dir));
    const existing = documentRef.current.timeline.tracks.find((track) =>
      track.type !== 'audio' && track.role !== 'primaryNarrative' && track.stackOrder === stackOrder);
    const used = new Set(documentRef.current.timeline.tracks.map((track) => track.id));
    let trackId = `track_graphics_${stackOrder}`;
    let suffix = 2;
    while (used.has(trackId)) trackId = `track_graphics_${stackOrder}_${suffix++}`;
    const edit = commit({ op: 'overlay.move', input: {
      clipId: b.id,
      ...(existing ? { toTrackId: existing.id } : { newTrack: { id: trackId, stackOrder, name: `Graphics ${stackOrder}` } }),
    } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
  };
  const saveBlockAsElement = (b: Block) => {
    const slots = b.slots as { innerHtml?: string; timelineBody?: string };
    if (typeof slots.innerHtml !== 'string') return;
    const baked = slots.innerHtml.includes('data-hf-baked')
      ? slots.innerHtml
      : `${slots.innerHtml}\n<style data-hf-baked>#${b.id}{${themeVarsCss(getTheme(compRef.current.theme), compRef.current.palette)}}</style>`;
    addElementEntry(projectId, {
      id: `saved:${b.id}`,
      prompt: b.label || t('workbench.canvasElement'),
      createdAt: Date.now(),
      element: { seedId: b.id, innerHtml: baked, timelineBody: slots.timelineBody ?? '', label: b.label || t('panels.element'), ...((b.slots as { presetId?: string }).presetId ? { presetId: (b.slots as { presetId?: string }).presetId } : {}) },
    });
    setGenRefreshTick((n) => n + 1);
    toast.success(t('workbench.savedAsElementAssets'));
  };
  const [syncBusyId, setSyncBusyId] = useState<string | null>(null);
  const syncBlockContent = async (b: Block) => {
    const fill = studioProviders().syncFill;
    if (!fill || syncBusyId) return;
    const slots = b.slots as { innerHtml?: string; timelineBody?: string };
    const kitTarget = componentContentSyncTarget(b);
    let htmlDoc: Document | null = null;
    let nodes: Element[] = [];
    let items = kitTarget?.items ?? [];
    if (!kitTarget && typeof slots.innerHtml === 'string') {
      htmlDoc = new DOMParser().parseFromString(`<div id="__root">${slots.innerHtml}</div>`, 'text/html');
      nodes = Array.from(htmlDoc.querySelectorAll('#__root [data-edit]'));
      items = nodes.map((n, i) => ({ index: i, text: (n.textContent ?? '').trim() })).filter((x) => x.text);
    }
    if (!items.length) {
      toast.error(t('workbench.elementNoFillableText'));
      return;
    }
    let segs = mappedCaptionSegs(ensureShots(compRef.current), asrRef.current);
    if (!segs.length) {
      segs = compRef.current.blocks
        .filter(isSentenceCaption)
        .map((cb) => ({ start: cb.startSec, end: cb.startSec + cb.durationSec, text: cb.label || '' }))
        .filter((x) => !!x.text) as typeof segs;
    }
    const s0 = b.startSec - 3;
    const s1 = b.startSec + b.durationSec + 3;
    let win = segs.filter((x) => x.end > s0 && x.start < s1);
    if (!win.length && segs.length) {
      const mid = b.startSec + b.durationSec / 2;
      win = [...segs].sort((a, c) => Math.abs((a.start + a.end) / 2 - mid) - Math.abs((c.start + c.end) / 2 - mid)).slice(0, 2);
    }
    if (!win.length) {
      toast.error(t('workbench.noTranscriptYetExtract'));
      return;
    }
    setSyncBusyId(b.id);
    try {
      const script = win
        .map((x) => {
          const wl = x.words?.length ? `\n  words: ${x.words.map((w) => `${w.start.toFixed(2)}|${w.text}`).join(' ')}` : '';
          return `[${x.start.toFixed(2)}-${x.end.toFixed(2)}] ${x.text}${wl}`;
        })
        .join('\n');
      const curTlb = slots.timelineBody ?? '';
      const out = await fill(
        items,
        script,
        kitTarget || typeof slots.innerHtml !== 'string' ? undefined : { html: slots.innerHtml, timeline: curTlb, id: b.id },
      );
      const winLo = Math.min(...win.map((x) => x.start));
      const winHi = Math.max(...win.map((x) => x.end));
      const spanFrom = out.span ? Math.min(Math.max(out.span.from, winLo - 1), winHi) : winLo;
      const spanTo = out.span ? Math.max(Math.min(out.span.to, winHi + 1), spanFrom + 1) : winHi;
      const newStart = Math.max(0, Math.round(spanFrom * 100) / 100);
      const newDur = Math.max(1.5, Math.round((spanTo - newStart) * 100) / 100);
      let nextTlb: string | null = null;
      let nextSlots: Block['slots'];
      if (kitTarget) {
        nextSlots = { ...b.slots, props: kitTarget.apply(out.items) };
      } else {
        const byIndex = new Map(out.items.map((x) => [x.index, x.text]));
        const htmlHardIssues = typeof out.html === 'string'
          ? lintBlock({ blockId: b.id, innerHtml: out.html, timelineBody: '', boxPx: { w: (b.box?.w ?? 1) * compRef.current.width, h: (b.box?.h ?? 1) * compRef.current.height } }).filter((issue) => HARD_LINT_CODES.has(issue.code))
          : [];
        const okHtml =
          typeof out.html === 'string' &&
          out.html.includes('data-edit') &&
          out.html.includes(`#${b.id}`) &&
          htmlHardIssues.length === 0;
        let nextHtml = out.html ?? '';
        if (!okHtml) {
          nodes.forEach((n, i) => {
            const text = byIndex.get(i);
            if (text) n.textContent = text;
          });
          nextHtml = htmlDoc?.querySelector('#__root')?.innerHTML ?? slots.innerHtml ?? '';
        }
        if (out.timeline) {
          try {
            const timelineHardIssues = lintBlock({ blockId: b.id, innerHtml: nextHtml, timelineBody: out.timeline, boxPx: { w: (b.box?.w ?? 1) * compRef.current.width, h: (b.box?.h ?? 1) * compRef.current.height } })
              .filter((issue) => HARD_LINT_CODES.has(issue.code));
            if (timelineHardIssues.length) throw new Error(timelineHardIssues[0]!.message);
            new Function('tl', out.timeline);
            nextTlb = out.timeline;
          } catch {
          }
        }
        nextSlots = { ...b.slots, innerHtml: nextHtml, ...(nextTlb ? { timelineBody: nextTlb } : {}) };
      }
      const edit = commit({ op: 'overlay.patch', input: {
        updates: [{
          clipId: b.id,
          startSec: newStart,
          durationSec: newDur,
          block: { slots: nextSlots },
        }],
      } });
      if (!edit.ok) throw new Error(editorErrorMessage(edit.error));
      toast.success(nextTlb ? t('workbench.syncedContentTimingBlock') : t('workbench.syncedContentAlignedNarration'));
    } catch (e) {
      console.warn('[elements] sync failed', e);
      toast.error(t('workbench.syncFailedTryAgain'));
    } finally {
      setSyncBusyId(null);
    }
  };
  const mentionAsset = (text: string) => {
    openChat();
    chatRef.current?.insertText(text);
  };
  return { generateElementStandalone, insertGeneratedElement, bumpBlockLayer, saveBlockAsElement, syncBlockContent, syncBusyId, mentionAsset };
}
