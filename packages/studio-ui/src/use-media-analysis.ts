'use client';


import { useRef, type MutableRefObject } from 'react';
import {
  firstNarrativeAssetId,
  timelineTranscriptionTargets,
  type EditorDocumentV2,
  type EditorMediaAsset,
} from '@pireel/studio-engine/composition';
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import { studioProviders } from '@pireel/studio-engine/providers';
import { measuredSpeechTranscript, storedScriptText } from '@pireel/studio-engine/script-alignment';
import { type VisualTimeline, analyzeVisual } from '@pireel/studio-ui/visual';
import { t } from '@pireel/studio-ui/i18n';
import { deleteCachedAsr } from '@pireel/studio-ui/asr-cache';
import { fileSig } from '@pireel/studio-ui/media-ai';
import type { DocumentCommitter } from '@pireel/studio-ui/document-commit';
import type { DocumentOp } from '@pireel/studio-engine/document-transaction';

export interface MediaAnalysisDeps {
  videoFileRef: MutableRefObject<File | null>;
  asrRef: MutableRefObject<AsrSegment[] | null>;
  visualRef: MutableRefObject<VisualTimeline | null>;
  setAsrSentences: (v: AsrSegment[]) => void;
  setVisual: (v: VisualTimeline | null) => void;
  documentRef: MutableRefObject<EditorDocumentV2>;
  commit: DocumentCommitter['commit'];
  speechFileForAsset: (asset: EditorMediaAsset) => Promise<File | null>;
  currentVideo: () => { url: string; durationSec: number; width: number; height: number } | null;
}

function transcriptWordCount(segments: readonly AsrSegment[]): number {
  return segments.reduce((count, segment) => (
    count + (segment.words?.length ?? Math.max(1, segment.text.trim().split(/\s+|(?=\p{Script=Han})/u).filter(Boolean).length))
  ), 0);
}

export function useMediaAnalysis(deps: MediaAnalysisDeps) {
  const {
    videoFileRef, asrRef, visualRef, setAsrSentences, setVisual, documentRef, commit,
    speechFileForAsset, currentVideo,
  } = deps;

  const inflightRef = useRef<{ asr?: Promise<AsrSegment[]>; visual?: Promise<VisualTimeline | null> }>({});
  function dedup<K extends 'asr' | 'visual', T>(key: K, run: () => Promise<T>): Promise<T> {
    const inflight = inflightRef.current[key] as Promise<T> | undefined;
    if (inflight) return inflight;
    const p = run().finally(() => {
      inflightRef.current[key] = undefined;
    });
    (inflightRef.current as Record<string, unknown>)[key] = p;
    return p;
  }

  function runAsr(report: ((text: string) => void) | undefined, force: boolean, discardEdits = false): Promise<AsrSegment[]> {
    return dedup('asr', async () => {
      const current = documentRef.current;
      const targets = timelineTranscriptionTargets(current, current.semantics.managedCaptionSource ?? { mode: 'auto' });
      if (!targets.length) {
        const silentAssetIds = [...new Set(current.timeline.tracks.flatMap((track) => track.clips.flatMap((clip) => {
          const assetId = 'assetId' in clip && typeof clip.assetId === 'string' ? clip.assetId : null;
          if (!clip.enabled || !assetId) return [];
          const asset = current.assets[assetId];
          return asset?.kind === 'video' && asset.metadata.hasAudio === false ? [asset.id] : [];
        })))];
        if (!silentAssetIds.length) throw new Error(t('common.uploadVideoFirst'));
        if (firstNarrativeAssetId(current) && silentAssetIds.includes(firstNarrativeAssetId(current)!)) {
          asrRef.current = [];
          setAsrSentences([]);
        }
        commit({ op: 'transcripts.set', input: { transcripts: Object.fromEntries(silentAssetIds.map((assetId) => [assetId, []])) } }, { undo: 'none' });
        return [];
      }
      report?.(t('common.transcribing'));
      const firstAssetId = firstNarrativeAssetId(current);
      const transcripts = { ...current.semantics.transcripts };
      const recoveredScripts = new Map<string, string>();
      let firstError: unknown;
      let refreshed = 0;
      for (const target of targets) {
        const refreshThisAsset = force;
        if (Object.prototype.hasOwnProperty.call(transcripts, target.assetId) && !refreshThisAsset) continue;
        const asset = current.assets[target.assetId];
        if (!asset) continue;
        try {
          const file = target.assetId === firstAssetId && videoFileRef.current
            ? videoFileRef.current
            : await speechFileForAsset(asset);
          if (!file) continue;
          if (refreshThisAsset) await deleteCachedAsr(fileSig(file));
          const storedBefore = current.semantics.transcripts[target.assetId];
          transcripts[target.assetId] = measuredSpeechTranscript(asset, storedBefore, await studioProviders().transcriber.transcribe(file));
          refreshed += 1;
          if (!asset.metadata.transcriptText) {
            const recoveredScript = storedScriptText(storedBefore);
            if (recoveredScript) recoveredScripts.set(target.assetId, recoveredScript);
          }
        } catch (error) {
          firstError ??= error;
        }
      }
      const available = targets
        .map((target) => ({ target, segments: transcripts[target.assetId] as AsrSegment[] | undefined }))
        .filter((entry): entry is { target: typeof targets[number]; segments: AsrSegment[] } => !!entry.segments?.length);
      const resolved = targets.filter((target) => Object.prototype.hasOwnProperty.call(transcripts, target.assetId));
      if (!resolved.length || (force && refreshed === 0)) {
        if (firstError instanceof Error) throw firstError;
        throw new Error(t('workbench.restoreVideoSourceBeforeCaptions'));
      }
      const latest = documentRef.current;
      const landed: Record<string, AsrSegment[]> = {};
      for (const target of targets) {
        if (!latest.assets[target.assetId] || !Object.prototype.hasOwnProperty.call(transcripts, target.assetId)) continue;
        landed[target.assetId] = transcripts[target.assetId] as AsrSegment[];
      }
      const ops: DocumentOp[] = Object.keys(landed).length ? [{ op: 'transcripts.set', input: { transcripts: landed, ...(discardEdits ? { discardEdits } : {}) } }] : [];
      for (const [assetId, script] of recoveredScripts) {
        const entry = latest.assets[assetId];
        if (entry && !entry.metadata.transcriptText) ops.push({ op: 'assets.patch', input: { assetId, metadata: { transcriptText: script } } });
      }
      const committed = ops.length ? commit(ops, { undo: 'none' }) : null;
      const mergedTranscripts = (committed?.ok ? committed.document : latest).semantics.transcripts;
      const latestFirstAssetId = firstNarrativeAssetId(latest);
      const main = latestFirstAssetId
        ? mergedTranscripts[latestFirstAssetId] as AsrSegment[] | undefined
        : undefined;
      if (main?.length) {
        asrRef.current = main;
        setAsrSentences(main);
      }
      return main?.length
        ? main
        : available.sort((left, right) => transcriptWordCount(right.segments) - transcriptWordCount(left.segments))[0]?.segments ?? [];
    });
  }
  function stepAsr(report?: (text: string) => void): Promise<AsrSegment[]> {
    return runAsr(report, false);
  }
  function refreshAsr(report?: (text: string) => void, opts?: { discardEdits?: boolean }): Promise<AsrSegment[]> {
    return runAsr(report, true, opts?.discardEdits);
  }

  function stepVisual(report?: (text: string, frac?: number) => void): Promise<VisualTimeline | null> {
    if (visualRef.current) return Promise.resolve(visualRef.current);
    return dedup('visual', () => stepVisualInner(report));
  }
  async function stepVisualInner(report?: (text: string, frac?: number) => void): Promise<VisualTimeline | null> {
    const vf = videoFileRef.current;
    const v = currentVideo();
    if (!vf || !v) return null;
    const total = Math.min(180, Math.max(1, Math.floor(v.durationSec * 2)));
    const start = performance.now();
    report?.(t('common.analyzingVisualsAboutSec', { sec: Math.max(2, Math.ceil(total * 0.13)) }), 0);
    const vis = await analyzeVisual(vf, v.durationSec, (done, tot) => {
      const g = tot > 0 ? done / tot : 0;
      if (g >= 1) {
        report?.(t('common.analyzingVisualSemanticsColor'), 0.9);
        return;
      }
      const frac = g * 0.85;
      const elapsed = (performance.now() - start) / 1000;
      const eta = (g > 0.06 ? elapsed / g - elapsed : total * 0.13 - elapsed) + 2;
      report?.(t('common.analyzingVisualsPctSec', { pct: Math.round(frac * 100), sec: Math.max(1, Math.ceil(eta)) }), frac);
    }).catch(() => null);
    if (vis) {
      visualRef.current = vis;
      setVisual(vis);
      if (vis.palette) {
        commit({ op: 'command', input: { command: { type: 'appearance.patch', patch: { palette: vis.palette } } } }, { origin: 'system', undo: 'none' });
      }
    }
    return vis;
  }

  return { stepAsr, refreshAsr, stepVisual };
}
