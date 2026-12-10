import type { Composition, EditorDocumentV2, EditorRenderPlan } from '@pireel/studio-engine/composition';
import type { AudioExportEntry } from './audio-export-payload';
import type { ClientExportOpts } from './client-export';
import { compositionRenderView } from './composition-render-view';
import { clipAudioMasks, exportAudioMasks } from './export-word-masks';
import { primaryNarrativeRenderPlan } from './primary-render-plan';
import { supplementalVisualMedia } from './visual-render-plan';

export interface ExportInputFiles {
  videoFile: File | null;
  clipFiles: Map<string, File>;
  audio: AudioExportEntry[] | null;
  denoise: Map<string, File> | null;
}

export function exportInputOf(comp: Composition, document: EditorDocumentV2, plan: EditorRenderPlan, files: ExportInputFiles): ClientExportOpts {
  const primary = primaryNarrativeRenderPlan(plan);
  return {
    comp: compositionRenderView(comp, plan),
    videoPlacements: primary.activePlacements,
    primaryVisualHidden: primary.hidden,
    primaryAudioMuted: primary.muted,
    visualMediaClips: supplementalVisualMedia(plan),
    timelineDurationSec: plan.durationSec,
    videoFile: files.videoFile,
    clipFiles: files.clipFiles,
    audio: files.audio,
    denoise: files.denoise,
    audioMasks: exportAudioMasks(document, comp),
    clipMasks: clipAudioMasks(document),
    luts: document.luts,
  };
}
