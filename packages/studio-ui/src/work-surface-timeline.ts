import { createContext, useContext } from 'react';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { PanelDragAsset, PanelMediaAsset } from './asset-card';

export interface WorkSurfaceOutputUse {
  id: string;
  title: string;
  sigs: ReadonlySet<string>;
}

export interface WorkSurfaceTimeline {
  outputs: readonly WorkSurfaceOutputUse[];
  activeId: string;
  place(pieces: readonly PanelMediaAsset[]): Promise<number>;
  drag(piece: PanelDragAsset | null): void;
}

export const WorkSurfaceTimelineContext = createContext<WorkSurfaceTimeline | null>(null);

export const useWorkSurfaceTimeline = (): WorkSurfaceTimeline | null => useContext(WorkSurfaceTimelineContext);

export function documentSigs(document: EditorDocumentV2): Set<string> {
  const used = new Set<string>();
  for (const track of document.timeline.tracks) {
    for (const clip of track.clips) {
      const assetId = 'assetId' in clip && typeof clip.assetId === 'string' ? clip.assetId : null;
      const sig = assetId ? document.assets[assetId]?.locator.localSig : undefined;
      if (sig) used.add(sig);
    }
  }
  return used;
}
