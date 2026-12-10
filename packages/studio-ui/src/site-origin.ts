let hostSiteOrigin = '';

export function setSiteOrigin(origin: string): void {
  hostSiteOrigin = origin;
}

export function siteOrigin(): string {
  if (hostSiteOrigin) return hostSiteOrigin;
  return typeof location === 'undefined' ? '' : location.origin;
}

export function siteUrl(path: string): string {
  const origin = siteOrigin();
  return origin ? new URL(path, origin).href : path;
}
