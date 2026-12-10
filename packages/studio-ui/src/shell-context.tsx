
import { createContext, useContext, type ComponentType } from 'react';
import type { Composition, EditorDocumentV2, MediaRef } from '@pireel/studio-engine/composition';
import type { PanelDragAsset, PanelMediaAsset } from './asset-card';
import type { GenElementResult } from './element-history';

export interface ShellQualityOpt {
  value: string;
  label: string;
  credits?: number;
}
export interface ShellQualityConfig {
  options: ShellQualityOpt[];
  default: string;
}

export interface StudioSkillMarketMetadata {
  listingId: string;
  source: 'official' | 'owned' | 'market';
  description: string;
  publisherName?: string | null;
  version?: string | number;
  visibility: 'official' | 'private' | 'unlisted' | 'public';
  publishedAt?: number | null;
  updatedAt?: number | null;
}

export interface StudioScenarioSkillOption {
  id: string;
  title: string;
  summary: string;
  defaultPrompt?: string | null;
  icon?: string;
  custom?: boolean;
  market?: StudioSkillMarketMetadata;
  group?: { id: string; label: string };
  sample?: { still: string; clip?: string };
}

export interface StudioCustomScenarioSkillManager {
  list(): Promise<readonly StudioScenarioSkillOption[]>;
  openMarket(): void;
  delete(id: string): Promise<void>;
}

export type StudioGenerationType = 'image' | 'video' | 'element' | 'audio';

export interface StudioCuratedAssetsPanelProps {
  comp: Composition;
  onInsert: (asset: MediaRef, label?: string, dims?: { w: number; h: number }) => void;
  onInsertClip?: (asset: PanelMediaAsset) => void;
  onInsertKit?: (component: string, props?: Record<string, unknown>) => void;
  onInsertElement: (element: GenElementResult, prompt: string) => void;
  onDragAsset?: (asset: PanelDragAsset | null) => void;
  onOpenGeneration?: (type?: StudioGenerationType, prompt?: string) => void;
  onUseAudio?: (url: string, label?: string, sig?: string | null) => void;
  focusSection?: { section: 'components' | 'audio'; nonce: number };
}

export interface StudioAudioTemplateGalleryProps {
  onUseTemplate: (prompt: string, durationSec?: number) => void;
}

export interface StudioSoundPickerProps {
  open: boolean;
  projectId: string;
  current: { label?: string; durationSec?: number };
  onClose: () => void;
  onChoose: (sound: { url: string; label: string }) => Promise<void>;
}

export interface StudioShell {
  CreditsCard?: ComponentType<{ need: number; balance: number }>;
  modelParams?: {
    qualityConfigFor(modelId: string): ShellQualityConfig | null;
    videoDurationOptions(modelId: string): string[];
    videoResolutionOptions(modelId: string): string[];
  };
  scenarioSkills?: readonly StudioScenarioSkillOption[];
  customScenarioSkills?: StudioCustomScenarioSkillManager;
  defaultScenarioSkillId?: string;
  curatedAssets?: {
    label?: string;
    Panel: ComponentType<StudioCuratedAssetsPanelProps>;
    AudioTemplateGallery?: ComponentType<StudioAudioTemplateGalleryProps>;
    SoundPicker?: ComponentType<StudioSoundPickerProps>;
    componentThumbnail?: (kind: 'kit' | 'template', id: string) => string | null;
  };
  migrateProjectPayload?: (document: EditorDocumentV2, composition: Composition) => {
    document: EditorDocumentV2;
    composition: Composition;
  };
}

const Ctx = createContext<StudioShell>({});

export const StudioShellProvider = Ctx.Provider;
export const useStudioShell = (): StudioShell => useContext(Ctx);
