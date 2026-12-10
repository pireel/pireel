export interface MouthStateSignals {
  jawOpenScore: number | null;
  lipApertureRatio: number | null;
}

export interface EditorialFaceObservation extends MouthStateSignals {
  timeSec: number;
  faceDetected: boolean;
  mouthReadable: boolean;
  visiblyOpen: boolean;
  prominentFaceCount: number;
  backgroundFaceCount: number;
  faceHeight?: number;
  yaw?: number | null;
}

const finiteOrNull = (value: number | null) => value != null && Number.isFinite(value) ? value : null;

export function isMouthVisiblyOpen(signals: MouthStateSignals): boolean {
  const jaw = finiteOrNull(signals.jawOpenScore);
  const aperture = finiteOrNull(signals.lipApertureRatio);
  if (jaw != null && jaw >= 0.3) return true;
  if (aperture != null && aperture >= 0.13) return true;
  return jaw != null && aperture != null && jaw >= 0.12 && aperture >= 0.065;
}
