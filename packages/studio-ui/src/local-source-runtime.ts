interface SourceRuntimeIndex {
  has(sourceUrl: string): boolean;
}

export function sourceRuntimeIsLive(
  sourceUrl: string,
  options: {
    runtimeFileUrls: SourceRuntimeIndex;
  },
): boolean {
  return options.runtimeFileUrls.has(sourceUrl) || !sourceUrl.startsWith('blob:');
}

export function resolveSourceLocalSig(options: {
  sessionSig?: string | null;
  assetLocalSig?: string | null;
  loadedFileSig?: string | null;
}): string | null {
  return options.sessionSig ?? options.assetLocalSig ?? options.loadedFileSig ?? null;
}

export function shouldReconnectNarrativeSource(options: {
  candidateSig: string;
  explicitReconnect?: boolean;
  pendingVideoSig?: string | null;
  assetLocalSig?: string | null;
}): boolean {
  if (options.explicitReconnect) return true;
  return (
    options.pendingVideoSig === options.candidateSig ||
    options.assetLocalSig === options.candidateSig
  );
}
