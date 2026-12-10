'use client';

import { type Composition, type EditorDocumentV2, projectDocumentToComposition } from '@pireel/studio-engine/composition';
import type { StudioProjectContext, StudioProjectDto } from '@pireel/studio-engine/project-dto';

export interface StudioDraft {
  id: string;
  title?: string;
  coverThumb?: string;
  document: EditorDocumentV2;
  comp: Composition;
  videoSig: string | null;
  videoDurationSec: number | null;
  savedAt: number;
  context?: StudioProjectContext;
}

export const newProjectId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function draftFromProject(p: StudioProjectDto): StudioDraft {
  return {
    id: p.id,
    ...(p.title ? { title: p.title } : {}),
    ...(p.coverThumb ? { coverThumb: p.coverThumb } : {}),
    document: p.document,
    comp: projectDocumentToComposition(p.document),
    videoSig: p.videoSig,
    videoDurationSec: p.videoDurationSec,
    savedAt: p.updatedAt,
    ...(p.context && Object.keys(p.context).length ? { context: p.context } : {}),
  };
}
