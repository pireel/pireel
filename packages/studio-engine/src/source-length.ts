export const MAX_SOURCE_DURATION_SEC = 2 * 60 * 60;

export const sourceTooLong = (durationSec: number | null | undefined): boolean =>
  typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > MAX_SOURCE_DURATION_SEC;
