'use client';


import { useEffect, useState } from 'react';
import { FileQuestion, ImageIcon, Music2, Shapes, Video } from 'lucide-react';
import type { StudioToolResult } from '@pireel/studio-engine/prompts';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import { getTheme, themeVarsCss } from '@pireel/studio-engine/theme';
import { kitComponents, kitElement } from '@pireel/studio-engine/kit-templates';
import { AudioTile, ElementTile, TileThumb, type LibraryItem, useAudioPreview } from '@pireel/studio-ui/asset-card';
import { ELEMENT_TEMPLATES } from '@pireel/studio-ui/gen-templates';
import { ElementTemplatePreview } from '@pireel/studio-ui/gen-templates/element-card';
import { kitSampleProps } from '@pireel/studio-ui/kit-ui';
import { loadLocalAssetFile } from '@pireel/studio-ui/local-media';
import { resolveLocalAssetReference } from '@pireel/studio-ui/studio-tool-input-references';
import { t } from '@pireel/studio-ui/i18n';

type AssetKind = 'image' | 'video' | 'audio' | 'element';
type AssetScope = 'mine' | 'official' | 'stock';

export interface AssetSearchCardItem {
  assetId: string;
  label: string;
  kind: AssetKind;
  scope: AssetScope;
  origin?: string;
  locator?: { url?: string; thumbUrl?: string; component?: string; templateId?: string };
}

const kinds = new Set<AssetKind>(['image', 'video', 'audio', 'element']);
const scopes = new Set<AssetScope>(['mine', 'official', 'stock']);

export function assetSearchCardItems(output: unknown): AssetSearchCardItem[] {
  const data = (output as StudioToolResult | undefined)?.data as { results?: unknown; provider?: unknown } | undefined;
  if (!Array.isArray(data?.results)) return [];
  const stock = typeof data.provider === 'string';
  return data.results.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const row = value as Record<string, unknown>;
    const label = typeof row.label === 'string' ? row.label : stock && typeof row.title === 'string' ? row.title : null;
    const scope = row.scope ?? (stock ? 'stock' : undefined);
    if (typeof row.assetId !== 'string' || !label || !kinds.has(row.kind as AssetKind) || !scopes.has(scope as AssetScope)) return [];
    const rawLocator = row.locator && typeof row.locator === 'object' ? (row.locator as Record<string, unknown>) : stock ? row : null;
    const locator = rawLocator
      ? {
          ...(typeof rawLocator.url === 'string' ? { url: rawLocator.url } : {}),
          ...(typeof rawLocator.thumbUrl === 'string' ? { thumbUrl: rawLocator.thumbUrl } : {}),
          ...(typeof rawLocator.component === 'string' ? { component: rawLocator.component } : {}),
          ...(typeof rawLocator.templateId === 'string' ? { templateId: rawLocator.templateId } : {}),
        }
      : undefined;
    return [{
      assetId: row.assetId,
      label,
      kind: row.kind as AssetKind,
      scope: scope as AssetScope,
      ...(typeof row.origin === 'string' ? { origin: row.origin } : {}),
      ...(locator && Object.keys(locator).length ? { locator } : {}),
    }];
  });
}

function KindIcon({ kind, size = 18 }: { kind: AssetKind; size?: number }) {
  if (kind === 'image') return <ImageIcon size={size} />;
  if (kind === 'video') return <Video size={size} />;
  if (kind === 'audio') return <Music2 size={size} />;
  if (kind === 'element') return <Shapes size={size} />;
  return <FileQuestion size={size} />;
}

function FallbackPreview({ kind }: { kind: AssetKind }) {
  return (
    <div className="text-ink-4 grid aspect-video w-full place-items-center bg-gradient-to-br from-accent/10 to-panel">
      <KindIcon kind={kind} size={22} />
    </div>
  );
}

function ImagePreview({ item }: { item: AssetSearchCardItem }) {
  const [failed, setFailed] = useState(false);
  const preview = item.locator?.thumbUrl || item.locator?.url;
  if (preview && !failed) {
    return (
      <img
        src={preview}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="aspect-video w-full object-contain"
      />
    );
  }
  return <FallbackPreview kind="image" />;
}

function mediaLibraryItem(item: AssetSearchCardItem): LibraryItem {
  return {
    id: item.assetId,
    kind: item.kind,
    origin: item.scope === 'official' ? 'preset' : 'upload',
    insertUrl: item.locator?.url,
    thumbSrc: item.locator?.thumbUrl ?? null,
    label: item.label,
    createdAt: 0,
    deletable: false,
  };
}

function kitLibraryItem(item: AssetSearchCardItem): LibraryItem | null {
  const component = item.locator?.component;
  if (!component || !Object.prototype.hasOwnProperty.call(kitComponents, component)) return null;
  const seedId = `chatkit_${item.assetId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const rendered = kitElement(component, seedId, kitSampleProps(component), { w: 1920, h: 1080 });
  const vars = themeVarsCss(getTheme('general'));
  return {
    id: item.assetId,
    kind: 'element',
    origin: 'preset',
    thumbSrc: item.locator?.thumbUrl ?? null,
    label: item.label,
    prompt: item.label,
    createdAt: 0,
    deletable: false,
    kit: component,
    element: {
      seedId,
      innerHtml: `${rendered.innerHtml}\n<style data-hf-baked>#${seedId}{${vars}}</style>`,
      timelineBody: rendered.timelineBody,
      label: item.label,
      designW: 1920,
      designH: 1080,
    },
  };
}

function ElementPreview({ item }: { item: AssetSearchCardItem }) {
  if (item.locator?.thumbUrl) return <ImagePreview item={item} />;
  const templateId = item.locator?.templateId;
  if (templateId && ELEMENT_TEMPLATES.some((template) => template.id === templateId)) {
    return <ElementTemplatePreview id={templateId} />;
  }
  const kit = kitLibraryItem(item);
  if (kit) return <ElementTile item={kit} />;
  return <FallbackPreview kind="element" />;
}

function AssetPreview({ item, playing, onToggleAudio }: { item: AssetSearchCardItem; playing: boolean; onToggleAudio: (url: string) => void }) {
  if (item.kind === 'image') return <ImagePreview item={item} />;
  if (item.kind === 'video') {
    if (!item.locator?.url) return item.locator?.thumbUrl ? <ImagePreview item={item} /> : <FallbackPreview kind="video" />;
    return <TileThumb item={mediaLibraryItem(item)} />;
  }
  if (item.kind === 'audio') {
    const url = item.locator?.url;
    if (!url) return <FallbackPreview kind="audio" />;
    return (
      <button
        type="button"
        title={item.label}
        aria-label={playing ? t('panels.pauseAudio') : t('panels.playAudio')}
        onClick={() => onToggleAudio(url)}
        className="block w-full"
      >
        <AudioTile playing={playing} url={url} coverSrc={item.locator?.thumbUrl} />
      </button>
    );
  }
  return <ElementPreview item={item} />;
}

function useLocalAssetPreviews(
  items: AssetSearchCardItem[],
  localAssetIndex: readonly LocalAssetIndexEntry[] | undefined,
  projectId: string | undefined,
): Map<string, string> {
  const [urls, setUrls] = useState<Map<string, string>>(() => new Map());
  const wanted = items
    .filter((item) => (item.kind === 'image' || item.kind === 'video') && !item.locator?.url && !item.locator?.thumbUrl)
    .map((item) => item.assetId);
  const key = wanted.join('|');
  useEffect(() => {
    if (!wanted.length || !localAssetIndex?.length) {
      setUrls((prev) => (prev.size ? new Map() : prev));
      return;
    }
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      const next = new Map<string, string>();
      for (const assetId of wanted) {
        const entry = resolveLocalAssetReference(assetId, localAssetIndex);
        if (!entry) continue;
        const file = await loadLocalAssetFile(projectId, entry).catch(() => null);
        if (!file) continue;
        const url = URL.createObjectURL(file);
        created.push(url);
        next.set(assetId, url);
      }
      if (cancelled) {
        created.forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      setUrls(next);
    })();
    return () => {
      cancelled = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, localAssetIndex, projectId]);
  return urls;
}

export function AssetSearchResultsBody({ output, localAssetIndex, projectId }: { output: unknown; localAssetIndex?: readonly LocalAssetIndexEntry[]; projectId?: string }) {
  const items = assetSearchCardItems(output);
  const localPreviews = useLocalAssetPreviews(items, localAssetIndex, projectId);
  const { playingUrl, toggle } = useAudioPreview();
  if (!items.length) return null;
  const resolved = items.map((item) => {
    const localUrl = localPreviews.get(item.assetId);
    if (!localUrl || item.locator?.url || item.locator?.thumbUrl) return item;
    return { ...item, locator: { ...item.locator, url: localUrl, ...(item.kind === 'image' ? { thumbUrl: localUrl } : {}) } };
  });
  return (
    <div className="border-line/70 max-h-64 overflow-y-auto border-t p-2">
      <div className="grid grid-cols-2 gap-1.5">
        {resolved.map((item) => (
          <div key={item.assetId} className="border-line/70 bg-panel min-w-0 overflow-hidden rounded border">
            <div className="bg-panel-2 w-full overflow-hidden">
              <AssetPreview item={item} playing={item.kind === 'audio' && playingUrl === item.locator?.url} onToggleAudio={toggle} />
            </div>
            <div className="border-line/60 border-t px-1.5 py-1.5">
              <div title={item.label} className="text-ink-2 truncate text-[11px] font-medium">{item.label}</div>
              <div className="text-ink-4 mt-0.5 flex min-w-0 items-center gap-1 text-[10px]">
                <KindIcon kind={item.kind} size={10} />
                <span className="truncate">{t(`chatGen.assetScope.${item.scope}`)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
