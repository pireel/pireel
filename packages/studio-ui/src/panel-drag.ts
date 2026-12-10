import type { PanelDragAsset } from './asset-card';

let dragged: PanelDragAsset | null = null;

export function setDraggedPanelAsset(asset: PanelDragAsset | null): void {
  dragged = asset;
}

export function draggedPanelAsset(): PanelDragAsset | null {
  return dragged;
}
