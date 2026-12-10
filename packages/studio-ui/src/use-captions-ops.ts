'use client';


import { type Dispatch, type MutableRefObject, type SetStateAction, useCallback, useMemo, useRef, useState } from 'react';
import { toast } from '@pireel/ui/toast';
import {
  type Block,
  type CaptionStyle,
  type Composition,
  type EditorDocumentV2,
  type VideoShot,
  applyCaptionDocumentEdit,
  isCaptionsOn,
  isSentenceCaption,
  managedCaptionLineRows,
  timelineTranscriptionTargets,
  resolveCaptionStyle,
  resolveSubCaptionStyle,
} from '@pireel/studio-engine/composition';
import { type AsrSegment, applyCaptionTranslations } from '@pireel/studio-engine/build-blocks';
import { applyCaptionTextEdits } from '@pireel/studio-engine/caption-text-edit';
import { captionPatchBreaksLines, type CaptionCueEdit } from '@pireel/studio-engine/caption-document-edit';
import { firstNarrativeAssetId } from '@pireel/studio-engine/editor-document';
import { joinWords, wordsFromText } from '@pireel/studio-engine/caption-fx';
import { mappedCaptionSegs as relayMappedCaptionSegs, relayCaptionLayer as relayCaptionLayerPure } from '@pireel/studio-engine/captions-relay';
import { studioProviders } from '@pireel/studio-engine/providers';
import { t, tEnglish } from '@pireel/studio-ui/i18n';
import { editorErrorMessage } from '@pireel/studio-ui/editor-error';
import type { CaptionLineRow } from '@pireel/studio-ui/captions-panel';
import { inspectCaptionDocument } from '@pireel/studio-ui/caption-document-state';
import { captionTranscriptsByAsset, captionTranscriptsFromDocument, captionTranslationSources } from '@pireel/studio-ui/caption-transcript-bridge';
import { sentenceTranslationUnits } from '@pireel/studio-ui/caption-translation-transaction';
import { deriveCaptionLineRows } from '@pireel/studio-ui/caption-line-rows';
import { captionTranslationKey, captionTranslationOps, translateCaptionUnits } from '@pireel/studio-ui/caption-translation-operation';
import { transcriptInputsFor, type DocumentOpInputs } from '@pireel/studio-engine/document-transaction';
import { fieldCoalesce, restoreOp, type CommitUndo, type DocumentCommitter } from '@pireel/studio-ui/document-commit';

export interface CaptionsOpsDeps {
  comp: Composition;
  tSec: number;
  asrSentences: AsrSegment[] | null;
  clipAsr: Record<string, AsrSegment[]>;
  setClipAsr: (v: Record<string, AsrSegment[]>) => void;
  setAsrSentences: (v: AsrSegment[] | null) => void;
  setSelectedIdRaw: Dispatch<SetStateAction<string | null>>;
  setSelectedBlockIds: Dispatch<SetStateAction<Set<string>>>;
  setPlaying: (v: boolean) => void;
  compRef: MutableRefObject<Composition>;
  clipAsrRef: MutableRefObject<Record<string, AsrSegment[]>>;
  asrRef: MutableRefObject<AsrSegment[] | null>;
  videoFileRef: MutableRefObject<File | null>;
  playingRef: MutableRefObject<boolean>;
  tRef: MutableRefObject<number>;
  documentRef: MutableRefObject<EditorDocumentV2>;
  commit: DocumentCommitter['commit'];
  ensureShots: (c: Composition) => VideoShot[];
  stepAsr: () => Promise<AsrSegment[]>;
  refreshAsr: (report?: (text: string) => void, opts?: { discardEdits?: boolean }) => Promise<AsrSegment[]>;
  ensureClipTranscripts: () => Promise<void>;
  postPreview: (msg: Record<string, unknown>) => void;
  applyT: (v: number) => void;
  runTool: (toolId: string, input: Record<string, unknown>) => Promise<unknown>;
}

export function breaksCaptionLines(comp: Composition, patch: Partial<CaptionStyle>) {
  return isCaptionsOn(comp) && captionPatchBreaksLines(comp.captionStyle, patch);
}

export function useCaptionsOps(deps: CaptionsOpsDeps) {
  const {
    comp, tSec, asrSentences, clipAsr, setClipAsr, setAsrSentences, setSelectedIdRaw, setSelectedBlockIds,
    setPlaying, compRef, clipAsrRef, asrRef, videoFileRef, playingRef, tRef, documentRef, commit, ensureShots, stepAsr, refreshAsr,
    ensureClipTranscripts, postPreview, applyT, runTool,
  } = deps;
  const [capTransBusy, setCapTransBusy] = useState(false);
  const currentTranscripts = () => transcriptInputsFor(
    documentRef.current,
    asrRef.current,
    captionTranscriptsByAsset(documentRef.current, compRef.current, clipAsrRef.current),
  );
  const captionEdit = (patch: Partial<CaptionStyle>) => applyCaptionDocumentEdit({
    document: documentRef.current,
    patch,
    mainTranscript: asrRef.current,
    clipTranscripts: captionTranscriptsByAsset(documentRef.current, compRef.current, clipAsrRef.current),
  });
  const captionCommit = (input: Omit<DocumentOpInputs['captions.edit'], 'mainTranscript' | 'clipTranscripts'>, undo: CommitUndo = 'step') =>
    commit({ op: 'captions.edit', input: { ...input, ...currentTranscripts() } }, { undo });
  const adoptCaptionTranscripts = (document: EditorDocumentV2) => {
    const transcripts = captionTranscriptsFromDocument(document, compRef.current, clipAsrRef.current);
    asrRef.current = transcripts.main;
    clipAsrRef.current = transcripts.clips;
    setAsrSentences(transcripts.main);
    setClipAsr(transcripts.clips);
  };
  const setCaptionStyle = useCallback((patch: Partial<CaptionStyle>) => {
    const relayout = breaksCaptionLines(compRef.current, patch);
    const style = compRef.current.captionStyle ?? {};
    const edit = captionCommit({ patch, ...(relayout ? { relayout: true } : {}) }, relayout ? 'step' : fieldCoalesce('caption-style', style, { ...style, ...patch }));
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    if (relayout) adoptCaptionTranscripts(edit.document);
  }, []);
  const mappedCaptionSegs = (shots: VideoShot[], narr: AsrSegment[] | null): AsrSegment[] => relayMappedCaptionSegs(shots, narr, clipAsrRef.current);
  const relayCaptionLayer = (blocks: Block[], shots: VideoShot[], segs: AsrSegment[] | null, canvasW = compRef.current.width): Block[] =>
    relayCaptionLayerPure(blocks, shots, segs, clipAsrRef.current, {
      subLang: resolveCaptionStyle(compRef.current).sub?.lang,
      canvasW,
      style: compRef.current.captionStyle,
    });
  const [captionLineBusyKey, setCaptionLineBusyKey] = useState<string | null>(null);
  const baseWordsOf = (seg: AsrSegment) => (seg.words?.length ? seg.words : wordsFromText(seg.text, seg.start, seg.end));
  const retranslateCaptionLine = async (src: string | null, index: number, range: { w0: number; w1: number }, langIn?: string) => {
    const tr = studioProviders().translate;
    const lang = langIn ?? resolveCaptionStyle(compRef.current).sub?.lang;
    if (!tr || !lang) return;
    const segs = src ? clipAsrRef.current[src] : asrRef.current;
    const seg = segs?.[index];
    if (!seg) return;
    const base = baseWordsOf(seg);
    const w0 = Math.max(0, Math.min(range.w0, base.length - 1));
    const w1 = Math.max(w0, Math.min(range.w1, base.length - 1));
    const cueText = seg.cueTexts?.[`${w0}:${w1}`] ?? joinWords(base.slice(w0, w1 + 1).map((w) => w.text));
    if (!cueText) return;
    const key = `${src ?? 'main'}:${index}:${w0}`;
    setCaptionLineBusyKey(key);
    try {
      const out = await tr([{ index, text: cueText }], lang);
      const textOut = out.find((o) => o.index === index)?.text?.trim();
      if (!textOut) throw new Error(t('workbench.translationFailedTryAgain'));
      const item = { index, w0, w1, text: textOut };
      const shot = src ? ensureShots(compRef.current).find((s) => s.src === src) : undefined;
      if (src && !shot) throw new Error(t('workbench.translationFailedTryAgain'));
      await runTool('set_captions', { ...(shot ? { clipId: shot.id } : {}), translations: { lang, items: [item] } });
    } catch (e) {
      console.warn('[captions] line translation failed', e);
      toast.error(t('workbench.translationFailedTryAgain'));
    } finally {
      setCaptionLineBusyKey((k) => (k === key ? null : k));
    }
  };
  const documentTranscriptOwner = (row: { src: string | null; assetId?: string }): string | null => {
    const document = documentRef.current;
    let assetId = row.assetId;
    if (!assetId && row.src) {
      const shot = compRef.current.shots?.find((candidate) => candidate.src === row.src);
      const primary = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
      const clip = shot ? primary?.clips.find((candidate) => candidate.id === shot.id) : undefined;
      if (clip && clip.kind === 'narrative') assetId = clip.assetId;
    }
    if (!assetId && !row.src) assetId = firstNarrativeAssetId(document);
    return assetId && document.semantics.transcripts[assetId] ? assetId : null;
  };
  const commitCueEdits = (assetId: string, src: string | null, cueEdits: CaptionCueEdit[]): boolean => {
    const edit = commit({ op: 'captions.edit', input: { cueEdits } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return false;
    }
    const stored = edit.document.semantics.transcripts[assetId] as AsrSegment[] | undefined;
    if (!stored) return true;
    if (src && clipAsrRef.current[src]) {
      const nextClipAsr = { ...clipAsrRef.current, [src]: stored };
      clipAsrRef.current = nextClipAsr;
      setClipAsr(nextClipAsr);
    } else if (!src && asrRef.current) {
      asrRef.current = stored;
      setAsrSentences(stored);
    }
    return true;
  };
  const sentenceCueEdits = (assetId: string, row: { src: string | null; index: number }, override: (candidate: CaptionLineRow) => string | null | undefined): CaptionCueEdit[] =>
    captionLineRows
      .filter((candidate) => candidate.src === row.src && candidate.index === row.index)
      .map((candidate) => {
        const text = override(candidate);
        return { assetId, index: candidate.index, w0: candidate.w0, w1: candidate.w1, text: text === undefined ? candidate.text : text };
      });
  const editCaptionLine = (row: CaptionLineRow, nextText: string, phase: 'live' | 'commit' | 'revert' = 'commit') => {
    if (phase !== 'commit') return;
    if (!nextText.trim()) return;
    const owner = documentTranscriptOwner(row);
    if (owner) {
      commitCueEdits(owner, row.src, sentenceCueEdits(owner, row, (candidate) => (candidate.key === row.key ? nextText : undefined)));
      return;
    }
    const src = row.src;
    const runtimeSegs = src ? clipAsrRef.current[src] : asrRef.current;
    const documentSegs = row.assetId
      ? documentRef.current.semantics.transcripts[row.assetId] as AsrSegment[] | undefined
      : undefined;
    const usesRuntime = !!runtimeSegs?.[row.index];
    const segs = usesRuntime ? runtimeSegs : documentSegs;
    if (!segs?.[row.index] || !nextText.trim()) return;
    const items = captionLineRows
      .filter((candidate) => candidate.src === row.src && candidate.index === row.index)
      .map((candidate) => ({
        index: candidate.index,
        w0: candidate.w0,
        w1: candidate.w1,
        text: candidate.key === row.key ? nextText : candidate.text,
        lock: true,
      }));
    const next = applyCaptionTextEdits(segs, items);
    if (next === segs) return;
    const nextClipAsr = usesRuntime && src ? { ...clipAsrRef.current, [src]: next } : clipAsrRef.current;
    const edit = commit({ op: 'captions.edit', input: {
      mainTranscript: usesRuntime && !src ? next : asrRef.current,
      clipTranscripts: {
        ...captionTranscriptsByAsset(documentRef.current, compRef.current, nextClipAsr),
        ...(!usesRuntime && row.assetId ? { [row.assetId]: next } : {}),
      },
    } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    if (usesRuntime && src) {
      clipAsrRef.current = nextClipAsr;
      setClipAsr(nextClipAsr);
    } else if (usesRuntime) {
      asrRef.current = next;
      setAsrSentences(next);
    }
  };
  const deleteCaptionCue = (clipId: string): boolean => {
    const managed = managedCaptionLineRows(documentRef.current)?.find((row) => row.clipId === clipId);
    const block = managed ? null : compRef.current.blocks.find((candidate) => candidate.id === clipId);
    const ref = block?.slots.ref as { src?: unknown; seg?: unknown; w0?: unknown; w1?: unknown } | undefined;
    const target = managed
      ? { src: managed.src ?? null, assetId: managed.assetId, index: managed.seg, w0: managed.w0, w1: managed.w1 }
      : ref && Number.isInteger(Number(ref.seg))
        ? { src: typeof ref.src === 'string' && ref.src ? ref.src : null, assetId: undefined, index: Number(ref.seg), w0: Number(ref.w0) || 0, w1: Number(ref.w1) || 0 }
        : null;
    if (!target) return false;
    const owner = documentTranscriptOwner(target);
    if (!owner) {
      toast.error(t('workbench.thereNoCaptionsRight'));
      return false;
    }
    postPreview({ type: 'hf:remove', id: clipId });
    const edits = sentenceCueEdits(owner, target, (candidate) => (candidate.w0 === target.w0 && candidate.w1 === target.w1 ? null : undefined));
    if (!edits.some((edit) => edit.text === null)) edits.push({ assetId: owner, index: target.index, w0: target.w0, w1: target.w1, text: null });
    return commitCueEdits(owner, target.src, edits);
  };
  const noticeWhenSourceHasNoAudio = (): boolean => {
    const document = documentRef.current;
    const targets = timelineTranscriptionTargets(document, document.semantics.managedCaptionSource ?? { mode: 'auto' });
    if (!targets.length || !targets.every((target) => document.assets[target.assetId]?.metadata.hasAudio === false)) return false;
    toast.info(t('captions.sourceHasNoAudio'));
    return true;
  };
  const extractCaptionsNow = async () => {
    const source = inspectCaptionDocument(documentRef.current);
    if (!source.hasSpeechTrack) {
      toast.error(t('common.uploadVideoFirst'));
      return;
    }
    if (captionGenBusyRef.current) return;
    captionGenBusyRef.current = true;
    setCapGenBusy(true);
    try {
      const segments = await stepAsr();
      await ensureClipTranscripts();
      if (!segments.length) noticeWhenSourceHasNoAudio();
    } catch {
      toast.error(t('workbench.transcriptExtractionFailedTry'));
    } finally {
      captionGenBusyRef.current = false;
      setCapGenBusy(false);
    }
  };
  const editCaptionSubLine = (row: CaptionLineRow, text: string | null, phase: 'live' | 'commit' | 'revert' = 'commit') => {
    if (phase !== 'commit') return;
    const src = row.src;
    const segs = src ? clipAsrRef.current[src] : asrRef.current;
    const old = segs?.[row.index];
    if (!old) return;
    const nextSub = text?.trim() || undefined;
    const key = `${row.w0}:${row.w1}`;
    if (nextSub === (old.cueSubs?.[key] ?? old.sub)) return;
    const lang = resolveCaptionStyle(compRef.current).sub?.lang;
    const base = old.words?.length ? old.words : wordsFromText(old.text, old.start, old.end);
    const fullRange = row.w0 === 0 && row.w1 === base.length - 1;
    const items = [
      { index: row.index, w0: row.w0, w1: row.w1, text: nextSub ?? '' },
      ...(fullRange ? [{ index: row.index, text: nextSub ?? '' }] : []),
    ];
    const next = applyCaptionTranslations(segs, items, lang);
    if (src) {
      const m = { ...clipAsrRef.current, [src]: next };
      clipAsrRef.current = m;
      setClipAsr(m);
    } else {
      asrRef.current = next;
      setAsrSentences(next);
    }
  };
  const captionsPanelProps = () => ({
    comp,
    generating: capGenBusy,
    onPickPreset: applyCaptionPreset,
    onReextract: () => void reextractCaptionsNow(),
    onRemove: removeCaptionLayer,
    styleCtl: {
      main: resolveCaptionStyle(comp),
      sub: resolveSubCaptionStyle(comp),
      bilingualOn: !!resolveCaptionStyle(comp).sub?.lang,
      onMainPatch: (patch: { animation?: CaptionStyle['animation']; scale?: number; emphasis?: string | undefined; color?: string | undefined; bg?: string | null | undefined; bold?: boolean | undefined; font?: string | undefined }) => setCaptionStyle(patch),
      onSubPatch: (patch: { animation?: CaptionStyle['animation']; preset?: string | undefined; scale?: number; color?: string | undefined; bg?: string | null | undefined; bold?: boolean | undefined; font?: string | undefined; lang?: string | undefined }) =>
        setCaptionStyle({ sub: { ...(compRef.current.captionStyle?.sub ?? {}), ...patch } }),
      onTemplateProps: (templateProps: NonNullable<CaptionStyle['templateProps']>) => setCaptionStyle({ templateProps }),
    },
    rows: captionLineRows.map((row) => ({ ...row, ...(row.words && resolveCaptionStyle(comp).preset === 'kw-yellow' ? { emphasisWords: row.words.map((word) => ({ text: word.text, selected: word.emphasis === true })) } : {}) })),
    onToggleEmphasis: (row: CaptionLineRow, offset: number) => {
      if (!row.assetId || !row.words?.[offset]) return;
      const before = documentRef.current;
      const transcripts = structuredClone(before.semantics.transcripts);
      const segment = transcripts[row.assetId]?.[row.index];
      if (!segment) return;
      const key = `${row.w0}:${row.w1}`;
      const selected = new Set(segment.cueEmphasis?.[key]?.text === row.text ? segment.cueEmphasis[key]!.words : []);
      if (selected.has(offset)) selected.delete(offset); else selected.add(offset);
      segment.cueEmphasis = { ...segment.cueEmphasis, [key]: { text: row.text, words: [...selected].sort((a, b) => a - b) } };
      const edit = applyCaptionDocumentEdit({ document: { ...before, semantics: { ...before.semantics, transcripts } }, mainTranscript: null, clipTranscripts: {} });
      if (!edit.ok) { toast.error(editorErrorMessage(edit.error)); return; }
      const landed = commit(restoreOp(before, edit.document), { origin: 'user' });
      if (!landed.ok) toast.error(editorErrorMessage(landed.error));
    },
    activeKey: (() => {
      let hit: string | null = null;
      for (const r of captionLineRows) if (r.editedStart <= tSec + 0.001) hit = r.key;
      return hit;
    })(),
    onEditLine: editCaptionLine,
    onEditSubLine: editCaptionSubLine,
    onSeekTo: (sec: number) => {
      if (playingRef.current) setPlaying(false);
      applyT(sec);
    },
    onRetranslateLine: (row: CaptionLineRow) => void retranslateCaptionLine(row.src, row.index, { w0: row.w0, w1: row.w1 }),
    lineBusyKey: captionLineBusyKey,
    onExtract: () => void extractCaptionsNow(),
    translation: studioProviders().translate
      ? {
          done: captionLineRows.filter((r) => r.sub).length,
          total: captionLineRows.length,
          busy: capTransBusy,
          lang: resolveCaptionStyle(comp).sub?.lang,
          onTranslate: (lang: string) => void translateCaptionsTo(lang),
          onClear: () => void runTool('set_captions', { translations: { clear: true } }),
        }
      : undefined,
  });
  const captionGenBusyRef = useRef(false);
  const [capGenBusy, setCapGenBusy] = useState(false);
  const applyCaptionPreset = async (preset: string, stylePatch: Partial<CaptionStyle> = {}) => {
    const has = isCaptionsOn(compRef.current);
    const source = inspectCaptionDocument(documentRef.current);
    if (!source.hasSpeechTrack) {
      toast.error(t('workbench.uploadVideoBeforeApplying'));
      return;
    }
    if (captionGenBusyRef.current) return;
    captionGenBusyRef.current = true;
    setCapGenBusy(true);
    try {
      let segs = asrRef.current;
      let transcribedForAttempt = false;
      if (!source.hasSpeechTranscript) {
        toast.info(t('workbench.extractingTranscript'));
        segs = await stepAsr();
        transcribedForAttempt = true;
      }
      await ensureClipTranscripts();
      let edit = captionEdit({ on: true, preset, color: undefined, bg: undefined, ...stylePatch });
      if (!edit.ok) {
        toast.error(editorErrorMessage(edit.error));
        return;
      }
      let output = inspectCaptionDocument(edit.document);
      if (!output.captionCount && videoFileRef.current && !transcribedForAttempt) {
        toast.info(t('workbench.extractingTranscript'));
        segs = await refreshAsr();
        edit = captionEdit({ on: true, preset, color: undefined, bg: undefined, ...stylePatch });
        if (!edit.ok) {
          toast.error(editorErrorMessage(edit.error));
          return;
        }
        output = inspectCaptionDocument(edit.document);
      }
      if (!output.captionCount) {
        toast.error(t('workbench.transcriptEmptyGenerateCaptions'));
        return;
      }
      const patch = { on: true, preset, color: undefined, bg: undefined, ...stylePatch };
      const relayout = has && breaksCaptionLines(compRef.current, patch);
      const landed = captionCommit({ patch, ...(relayout ? { relayout: true } : {}) });
      if (!landed.ok) {
        toast.error(editorErrorMessage(landed.error));
        return;
      }
      if (relayout) adoptCaptionTranscripts(landed.document);
      if (!playingRef.current && output.firstCaptionStartSec != null) {
        const t = tRef.current;
        const within = edit.document.timeline.tracks
          .find((track) => track.id === edit.document.semantics.managedCaptionTrackId)
          ?.clips.some((clip) => clip.kind === 'caption' && clip.enabled
            && t >= clip.startFrame / edit.document.canvas.fps
            && t < (clip.startFrame + clip.durationFrames) / edit.document.canvas.fps);
        if (!within) applyT(output.firstCaptionStartSec + 0.01);
      }
      if (!has) toast.success(t('workbench.laidNCaptionsFrom', { n: output.captionCount }));
    } catch (e) {
      console.warn('[studio] apply caption preset failed', e);
      setCaptionStyle({ preset });
      toast.error(t('workbench.transcriptExtractionFailedStyle'));
    } finally {
      captionGenBusyRef.current = false;
      setCapGenBusy(false);
    }
  };
  const removeCaptionLayer = () => {
    if (!isCaptionsOn(compRef.current)) return;
    const ids = compRef.current.blocks.filter(isSentenceCaption).map((b) => b.id);
    ids.forEach((id) => postPreview({ type: 'hf:remove', id }));
    const edit = captionCommit({ patch: { on: false } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    setSelectedIdRaw((s) => (s && ids.includes(s) ? null : s));
    setSelectedBlockIds((cur) => {
      const n = new Set([...cur].filter((x) => !ids.includes(x)));
      return n.size === cur.size ? cur : n;
    });
    toast.success(t('workbench.removedCaptions'));
  };
  const relayoutCaptions = () => {
    if (!isCaptionsOn(compRef.current)) return { ok: false, error: tEnglish('workbench.thereNoCaptionsRight') };
    const edit = commit({ op: 'captions.edit', input: { relayout: true } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return { ok: false, error: editorErrorMessage(edit.error) };
    }
    adoptCaptionTranscripts(edit.document);
    return { ok: true };
  };
  const reextractCaptionsNow = async () => {
    if (captionGenBusyRef.current) return;
    if (!isCaptionsOn(compRef.current)) {
      toast.error(t('workbench.thereNoCaptionsRight'));
      return;
    }
    const source = inspectCaptionDocument(documentRef.current);
    if (!source.hasSpeechTrack) {
      toast.error(t('common.uploadVideoFirst'));
      return;
    }
    captionGenBusyRef.current = true;
    setCapGenBusy(true);
    try {
      const selection = documentRef.current.semantics.managedCaptionSource ?? { mode: 'auto' as const };
      if (selection.mode !== 'auto' && !timelineTranscriptionTargets(documentRef.current, selection).length) {
        const reselect = captionCommit({ source: { mode: 'auto' } }, 'none');
        if (!reselect.ok) {
          toast.error(editorErrorMessage(reselect.error));
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      const segments = await refreshAsr(undefined, { discardEdits: true });
      await ensureClipTranscripts();
      if (!segments.length && noticeWhenSourceHasNoAudio()) return;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const result = relayoutCaptions();
      const sub = compRef.current.captionStyle?.sub;
      if (result.ok && sub?.lang) setCaptionStyle({ sub: { ...sub, lang: undefined } });
      if (result.ok) toast.success(t('captions.reextractDone'));
    } catch {
      toast.error(t('workbench.transcriptExtractionFailedTry'));
    } finally {
      captionGenBusyRef.current = false;
      setCapGenBusy(false);
    }
  };
  const captionLineRows = useMemo<CaptionLineRow[]>(
    () => deriveCaptionLineRows(documentRef.current, comp, asrSentences, clipAsr),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [comp, comp.shots, comp.width, comp.height, comp.captionStyle, asrSentences, clipAsr],
  );
  const translateCaptionsTo = async (target: string) => {
    const tr = studioProviders().translate;
    if (!tr) return;
    const sourcesFor = () => captionTranslationSources(documentRef.current, compRef.current, asrRef.current, clipAsrRef.current);
    const known = sourcesFor();
    if (!known.main?.length && !Object.values(known.clips).some((segments) => segments.length)) {
      toast.error(t('workbench.noTranscriptShort'));
      return;
    }
    setCapTransBusy(true);
    try {
      await ensureClipTranscripts();
      const sources = sourcesFor();
      const units = sentenceTranslationUnits(deriveCaptionLineRows(documentRef.current, compRef.current, sources.main, sources.clips));
      if (!units.length) {
        toast.error(t('workbench.noTranscriptShort'));
        return;
      }
      const sourceKey = captionTranslationKey(units);
      const writes = await translateCaptionUnits(units, target, tr);
      const currentSources = sourcesFor();
      const currentUnits = sentenceTranslationUnits(deriveCaptionLineRows(documentRef.current, compRef.current, currentSources.main, currentSources.clips));
      if (captionTranslationKey(currentUnits) !== sourceKey) throw new Error('Caption content or layout changed during translation');
      const ops = captionTranslationOps(compRef.current, writes.writes, target);
      const landed = commit(ops, { origin: 'user' });
      if (!landed.ok) throw new Error(editorErrorMessage(landed.error));
      const note = isCaptionsOn(compRef.current) ? '' : t('workbench.enableCaptionsShowThem');
      if (writes.missing.length) toast.warn(t('workbench.translationPartial', { lang: target, n: writes.missing.length }) + note);
      else toast.success(t('workbench.generatedLangTranslations', { lang: target }) + note);
    } catch (e) {
      console.warn('[captions] translation failed', e);
      toast.error(t('workbench.translationFailedTryAgain'));
    } finally {
      setCapTransBusy(false);
    }
  };
  return { setCaptionStyle, mappedCaptionSegs, relayCaptionLayer, captionLineRows, captionsPanelProps, applyCaptionPreset, relayoutCaptions, removeCaptionLayer, deleteCaptionCue };
}
