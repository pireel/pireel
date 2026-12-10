import {
  type MediaRef,
  parseLocalImageLocator,
} from '@pireel/studio-engine/composition';

type LibraryAssetSource = Pick<MediaRef, 'type' | 'url'>;

export function localImageSigFromLibraryAsset(
  asset: LibraryAssetSource,
): string | null {
  return asset.type === 'image' ? parseLocalImageLocator(asset.url) : null;
}

export function isDeviceLocalLibraryAsset(
  asset: LibraryAssetSource,
): boolean {
  return /^(?:blob|data):/i.test(asset.url)
    || localImageSigFromLibraryAsset(asset) !== null;
}
