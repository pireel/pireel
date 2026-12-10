import type { Composition } from '@pireel/studio-engine/composition-core';
import { canonicalHash } from '@pireel/studio-engine/stable-json';

export interface CompositionRevision {
  projectVersion: number | null;
  compositionHash: string;
}

function revisionPayload(comp: Composition, sourceFingerprint?: string | null): unknown {
  return {
    sourceFingerprint: sourceFingerprint ?? null,
    composition: {
      ...comp,
      video: null,
      shots: (comp.shots ?? []).map((shot) => {
        const source = shot.srcSig ? `sig:${shot.srcSig}` : shot.src?.startsWith('blob:') ? 'blob:unresolved' : shot.src;
        return { ...shot, ...(source ? { src: source } : { src: undefined }) };
      }),
    },
  };
}

export function compositionRevision(
  comp: Composition,
  options: { projectVersion?: number | null; sourceFingerprint?: string | null } = {},
): CompositionRevision {
  return {
    projectVersion: options.projectVersion ?? null,
    compositionHash: canonicalHash(revisionPayload(comp, options.sourceFingerprint)),
  };
}
