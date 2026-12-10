export interface NarrativeSourceRuntime {
  file: File;
  url: string;
  sig: string;
  durationSec: number;
}

export function registerNarrativeSourceRuntime(input: {
  source: NarrativeSourceRuntime;
  clipFiles: Map<string, File>;
}): 'clip' {
  input.clipFiles.set(input.source.url, input.source.file);
  return 'clip';
}
