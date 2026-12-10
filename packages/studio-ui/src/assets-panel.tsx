'use client';


import { useState } from 'react';
import type { Composition, MediaRef } from '@pireel/studio-engine/composition';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import type { GenElementResult } from '@pireel/studio-ui/element-history';
import type { PanelDragAsset, PanelMediaAsset } from '@pireel/studio-ui/asset-card';
import { MyAssetsPanel } from '@pireel/studio-ui/my-assets-panel';
import { CloudAssetsPanel } from '@pireel/studio-ui/cloud-assets-panel';
import { t } from '@pireel/studio-ui/i18n';
import { useStudioShell } from '@pireel/studio-ui/shell-context';
import { ProjectMediaPanel, useProjectFolder, type ProjectMediaElsewhere } from './project-media-panel';

export type { PanelDragAsset } from '@pireel/studio-ui/asset-card';
export type GenType = 'image' | 'video' | 'element' | 'audio';

type Scope = 'mine' | 'official' | 'cloud';

export function AssetsPanel({
  comp,
  projectId,
  localAssetIndex,
  localAssetIndexSyncReady,
  onLocalAssetIndexChange,
  onLocalAssetAvailable,
  videoSig,
  mainSourceUrl,
  hasMainSource,
  onDeleteAsset,
  isSrcLive,
  loadingSigs,
  onReconnectSource,
  onInsert,
  onInsertClip,
  onInsertElement,
  onInsertKit,
  onDragAsset,
  onOpenGeneration,
  onUseAudio,
  onUseAsReference,
  onMediaReplaced,
  genRefreshTick = 0,
}: {
  onMediaReplaced?: (swaps: ReadonlyArray<{ from: string; to: string }>) => void;

  onUseAsReference?: (entry: LocalAssetIndexEntry) => void;
  comp: Composition;
  projectId: string;
  localAssetIndex?: LocalAssetIndexEntry[];
  localAssetIndexSyncReady?: boolean;
  onLocalAssetIndexChange?: (entries: LocalAssetIndexEntry[]) => void;
  onLocalAssetAvailable?: (asset: { sig: string; kind: 'video' | 'image' | 'audio'; file: File }) => void;
  videoSig?: string | null;
  mainSourceUrl?: string | null;
  hasMainSource?: boolean;
  onDeleteAsset?: (src: string | null) => void;
  isSrcLive?: (url: string) => boolean;
  loadingSigs?: ReadonlySet<string>;
  onReconnectSource?: (src: string | null, sig?: string | null) => void;
  onInsert: (asset: MediaRef, label?: string, dims?: { w: number; h: number }) => void;
  onInsertClip?: (asset: PanelMediaAsset) => void;
  onInsertElement: (el: GenElementResult, prompt: string) => void;
  onInsertKit?: (component: string, props?: Record<string, unknown>) => void;
  onDragAsset?: (asset: PanelDragAsset | null) => void;
  onOpenGeneration?: (type?: GenType, prompt?: string) => void;
  onUseAudio?: (url: string, label?: string, sig?: string | null) => void;
  genRefreshTick?: number;
}) {
  const shell = useStudioShell();
  const CuratedAssetsPanel = shell.curatedAssets?.Panel;
  const [scope, setScope] = useState<Scope>('mine');
  const [officialMounted, setOfficialMounted] = useState(scope === 'official');
  const [cloudMounted, setCloudMounted] = useState(scope === 'cloud');
  const pick = (s: Scope) => {
    setScope(s);
    if (s === 'official') setOfficialMounted(true);
    if (s === 'cloud') setCloudMounted(true);
  };
  const folder = useProjectFolder(projectId);

  if (folder.view !== null) {
    const elsewhere: ProjectMediaElsewhere[] = [
      ...(CuratedAssetsPanel ? [{
        id: 'official',
        label: shell.curatedAssets?.label ?? t('panels.officialAssets'),
        render: () => (
          <CuratedAssetsPanel
            comp={comp}
            onInsert={onInsert}
            onInsertClip={onInsertClip}
            onInsertKit={onInsertKit}
            onInsertElement={onInsertElement}
            onDragAsset={onDragAsset}
            onOpenGeneration={onOpenGeneration}
            onUseAudio={onUseAudio}
          />
        ),
      }] : []),
    ];
    return (
      <div className="bg-canvas flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <ProjectMediaPanel
          comp={comp}
          projectId={projectId}
          folder={folder}
          onMediaReplaced={onMediaReplaced}
          localAssetIndex={localAssetIndex}
          localAssetIndexSyncReady={localAssetIndexSyncReady}
          onLocalAssetIndexChange={onLocalAssetIndexChange}
          onLocalAssetAvailable={onLocalAssetAvailable}
          onInsert={onInsert}
          onInsertClip={onInsertClip}
          onUseAudio={onUseAudio}
          onDragAsset={onDragAsset}
          onUseAsReference={onUseAsReference}
          elsewhere={elsewhere}
        />
      </div>
    );
  }

  return (
    <div className="bg-canvas flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <div className="bg-panel flex h-8 shrink-0 items-center px-2.5">
        <div className="border-line bg-bg flex w-full gap-0.5 rounded-md border p-0.5">
          {([
            { v: 'mine' as const, label: t('panels.myAssets') },
            ...(CuratedAssetsPanel ? [{ v: 'official' as const, label: shell.curatedAssets?.label ?? t('panels.officialAssets') }] : []),
            { v: 'cloud' as const, label: t('panels.cloudAssets') },
          ]).map((s) => (
            <button
              key={s.v}
              type="button"
              onClick={() => pick(s.v)}
              className={`h-6 flex-1 rounded px-2 text-[11.5px] transition ${
                scope === s.v ? 'bg-panel dark:bg-panel-2 text-ink font-medium shadow-xs' : 'text-ink-4 hover:text-ink-2'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className={scope === 'mine' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <MyAssetsPanel
          comp={comp}
          projectId={projectId}
          cloudRegistry={localAssetIndex}
          registrySyncReady={localAssetIndexSyncReady}
          onRegistryChange={onLocalAssetIndexChange}
          onLocalAssetAvailable={onLocalAssetAvailable}
          videoSig={videoSig}
          mainSourceUrl={mainSourceUrl}
          hasMainSource={hasMainSource}
          onDeleteAsset={onDeleteAsset}
          isSrcLive={isSrcLive}
          loadingSigs={loadingSigs}
          onReconnectSource={onReconnectSource}
          onInsert={onInsert}
          onInsertClip={onInsertClip}
          onUseAudio={onUseAudio}
          onDragAsset={onDragAsset}
          onUseAsReference={onUseAsReference}
        />
      </div>
      {officialMounted && CuratedAssetsPanel && (
        <div className={scope === 'official' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          <CuratedAssetsPanel
            comp={comp}
            onInsert={onInsert}
            onInsertClip={onInsertClip}
            onInsertKit={onInsertKit}
            onInsertElement={onInsertElement}
            onDragAsset={onDragAsset}
            onOpenGeneration={onOpenGeneration}
            onUseAudio={onUseAudio}
          />
        </div>
      )}
      {cloudMounted && (
        <div className={scope === 'cloud' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          <CloudAssetsPanel
            comp={comp}
            projectId={projectId}
            onInsert={onInsert}
            onInsertClip={onInsertClip}
            onInsertElement={onInsertElement}
            onDragAsset={onDragAsset}
            onUseAudio={onUseAudio}
            genRefreshTick={genRefreshTick}
          />
        </div>
      )}
    </div>
  );
}
