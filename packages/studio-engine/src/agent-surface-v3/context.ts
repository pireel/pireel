export type V3ClipKind = 'narrative' | 'media' | 'graphic' | 'audio' | 'text' | 'caption';

export interface V3ToolContext {
  fps: number;
  kindOf: (clipId: string) => V3ClipKind | undefined;
  placementAssets?: ReadonlyArray<Record<string, unknown>>;
  hasAsset?: (assetId: string) => boolean;
}
