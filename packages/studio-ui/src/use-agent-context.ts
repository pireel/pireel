'use client';


import { type MutableRefObject, useMemo } from 'react';
import { toast } from '@pireel/ui/toast';
import {
  type Composition,
  type EditorDocumentV2,
  type VideoShot,
  primaryNarrativeClips,
} from '@pireel/studio-engine/composition';
import { narrationRowMarks } from '@pireel/studio-engine/trim';
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import { studioProviders } from '@pireel/studio-engine/providers';
import { wrapAgentTranscript } from '@pireel/studio-engine/prompts';
import type { DocumentCommitter } from '@pireel/studio-ui/document-commit';
import type { StudioElementRef } from '@pireel/studio-ui/studio-chat';
import { agentElementRosterKey, agentMediaClipRefs, buildAgentElementRoster } from '@pireel/studio-ui/agent-element-roster';
import { t } from '@pireel/studio-ui/i18n';

export interface AgentContextDeps {
  comp: Composition;
  compRef: MutableRefObject<Composition>;
  documentRef: MutableRefObject<EditorDocumentV2>;
  videoSigRef: MutableRefObject<string | null>;
  videoFileRef: MutableRefObject<File | null>;
  clipAsrRef: MutableRefObject<Record<string, AsrSegment[]>>;
  clipAsrBusyRef: MutableRefObject<Set<string>>;
  clipAsrFailRef: MutableRefObject<Set<string>>;
  setClipAsr: (fn: (m: Record<string, AsrSegment[]>) => Record<string, AsrSegment[]>) => void;
  commit: DocumentCommitter['commit'];
  matteFileForShot: (s: VideoShot) => Promise<{ key: string; file: File; upTo: number } | null>;
}

export function useAgentContext(deps: AgentContextDeps) {
  const {
    comp, compRef, documentRef, videoSigRef,
    videoFileRef, clipAsrRef, clipAsrBusyRef, clipAsrFailRef,
    setClipAsr, commit, matteFileForShot,
  } = deps;
  const mediaClipRefs = agentMediaClipRefs(documentRef.current);
  const chatElemsKey = agentElementRosterKey(comp.blocks, comp.shots ?? [], mediaClipRefs);
  const chatElements = useMemo<StudioElementRef[]>(
    () => buildAgentElementRoster(compRef.current.blocks, compRef.current.shots ?? [], agentMediaClipRefs(documentRef.current)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chatElemsKey],
  );

  const transcriptForAgent = (): string => {
    const rd = (x: number) => Math.round(x * 10) / 10;
    const copy = (s: AsrSegment) => s.captionText && s.captionText !== s.text
      ? `${s.captionText} 〈ASR: ${s.text}〉`
      : s.text;
    const row = (s: AsrSegment, i: number) => `  ${i}. [${rd(s.start)}–${rd(s.end)}s] ${copy(s)}`;
    const parts: string[] = [];
    const bySrc = new Map<string, string[]>();
    for (const s of compRef.current.shots ?? []) {
      if (!s.src) continue;
      bySrc.set(s.src, [...(bySrc.get(s.src) ?? []), s.id]);
    }
    const document = documentRef.current;
    const assetIdByClipId = new Map(primaryNarrativeClips(document).map((clip) => [clip.id, clip.assetId]));
    for (const [src, ids] of bySrc) {
      const assetId = ids.map((id) => assetIdByClipId.get(id)).find(Boolean);
      const segs = assetId ? document.semantics.transcripts[assetId] as AsrSegment[] | undefined : undefined;
      const sourceShots = (compRef.current.shots ?? []).filter((shot) => ids.includes(shot.id));
      const marks = narrationRowMarks(segs ?? [], sourceShots, () => true, assetId ? document.assets[assetId]?.metadata.durationSec : undefined);
      const markedRow = (segment: AsrSegment, index: number) => `  ${index}. [${rd(segment.start)}–${rd(segment.end)}s] ${marks.rows[index]!.prefix}${copy(segment)}${marks.rows[index]!.gapNote}`;
      const lines = [...(marks.head ? [`  ${marks.head}`] : []), ...(segs ?? []).map(markedRow), ...(marks.tail ? [`  ${marks.tail}`] : [])];
      const head = `NARRATIVE SOURCE for shot(s) ${ids.map((x) => `@${x}`).join(', ')} (its own source seconds)`;
      if (!segs) parts.push(`${head}: (no transcript — transcription unavailable for this clip)`);
      else if (!segs.length) parts.push(`${head}: (no speech detected)`);
      else parts.push(`${head}:\n${lines.join('\n')}`);
    }
    const audioByAsset = new Map<string, string[]>();
    for (const track of document.timeline.tracks) {
      if (track.type !== 'audio') continue;
      for (const clip of track.clips) {
        if (clip.kind !== 'audio') continue;
        audioByAsset.set(clip.assetId, [...(audioByAsset.get(clip.assetId) ?? []), clip.id]);
      }
    }
    for (const [assetId, clipIds] of audioByAsset) {
      const asset = document.assets[assetId];
      const segs = document.semantics.transcripts[assetId];
      const head = `AUDIO NARRATION ${asset?.label ? `"${asset.label}" ` : ''}for clip(s) ${clipIds.map((id) => `@${id}`).join(', ')} (asset source seconds)`;
      if (!segs) parts.push(`${head}: (no transcript — call get_transcript with assetId when actual audio timing is needed)`);
      else if (!segs.length) parts.push(`${head}: (no speech detected)`);
      else parts.push(`${head}:\n${segs.map(row).join('\n')}`);
    }
    const out = parts.join('\n');
    return wrapAgentTranscript(out);
  };
  const spokenClipSources = () => [...new Set((compRef.current.shots ?? []).filter((s) => s.src && !s.audioMuted).map((s) => s.src!))];
  const clipSourceAssetId = (src: string) => {
    const assetIdByClipId = new Map(primaryNarrativeClips(documentRef.current).map((clip) => [clip.id, clip.assetId]));
    return assetIdByClipId.get((compRef.current.shots ?? []).find((s) => s.src === src)?.id ?? '');
  };
  const clipSourceSettled = (src: string, assetId: string | undefined) =>
    (!!assetId && Object.prototype.hasOwnProperty.call(documentRef.current.semantics.transcripts, assetId))
    || !!clipAsrRef.current[src]
    || clipAsrFailRef.current.has(src);
  const untranscribedClips = async (): Promise<string[]> => {
    const t0 = Date.now();
    while (spokenClipSources().some((src) => clipAsrBusyRef.current.has(src)) && Date.now() - t0 < 45000) await new Promise((r) => setTimeout(r, 500));
    const shots = compRef.current.shots ?? [];
    return spokenClipSources().flatMap((src) => {
      const assetId = clipSourceAssetId(src);
      if (!assetId || clipSourceSettled(src, assetId) || clipAsrBusyRef.current.has(src)) return [];
      return shots.filter((shot) => shot.src === src && !shot.audioMuted).map((shot) => shot.id);
    });
  };
  const ensureClipTranscripts = async (): Promise<void> => {
    const failClipAsr = (src: string) => {
      if (clipAsrFailRef.current.has(src)) return;
      clipAsrFailRef.current.add(src);
      toast.error(t('workbench.bRollTranscriptionFailed'));
    };
    for (const src of spokenClipSources()) {
      const assetId = clipSourceAssetId(src);
      if (clipSourceSettled(src, assetId)) continue;
      if (clipAsrBusyRef.current.has(src)) {
        const t0 = Date.now();
        while (clipAsrBusyRef.current.has(src) && Date.now() - t0 < 45000) await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      clipAsrBusyRef.current.add(src);
      try {
        const shot = (compRef.current.shots ?? []).find((s) => s.src === src)!;
        const got = await matteFileForShot(shot);
        if (!got) {
          failClipAsr(src);
          continue;
        }
        const segs = await studioProviders().transcriber.transcribe(got.file);
        const landedAssetId = clipSourceAssetId(src) ?? assetId;
        if (landedAssetId && documentRef.current.assets[landedAssetId]) {
          commit({ op: 'transcripts.set', input: { transcripts: { [landedAssetId]: segs } } }, { undo: 'none' });
        }
        setClipAsr((m) => ({ ...m, [src]: segs }));
        clipAsrRef.current = { ...clipAsrRef.current, [src]: segs };
      } catch (e) {
        console.warn('[studio] clip transcribe failed', e);
        failClipAsr(src);
      } finally {
        clipAsrBusyRef.current.delete(src);
      }
    }
  };

  return { chatElements, transcriptForAgent, ensureClipTranscripts, untranscribedClips };
}
