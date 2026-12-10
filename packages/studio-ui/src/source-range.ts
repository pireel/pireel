import { studioProviders } from '@pireel/studio-engine/providers';

const known = new WeakMap<Blob, Promise<boolean>>();

async function probe(file: File): Promise<boolean> {
  const host = studioProviders().hostProbe;
  if (host) {
    const { durableFileSig } = await import('./media');
    const sig = await durableFileSig(file).catch(() => null);
    const probed = sig ? await host(sig).catch(() => null) : null;
    if (probed) return probed.fullRange === true;
  }
  const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    return (await track?.getColorSpace())?.fullRange === true;
  } finally {
    await input.dispose();
  }
}

export function sourceFullRange(file: File): Promise<boolean> {
  let hit = known.get(file);
  if (!hit) {
    hit = probe(file).catch(() => false);
    known.set(file, hit);
  }
  return hit;
}
