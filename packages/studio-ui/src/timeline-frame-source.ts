export interface TimelineFramePicture {
  dataUrl: string;
  atSec: number;
}

type Source = (frame: number) => Promise<TimelineFramePicture | null>;

let source: Source | null = null;

export function setTimelineFrameSource(next: Source | null): () => void {
  source = next;
  return () => {
    if (source === next) source = null;
  };
}

export function timelineFramePicture(frame: number): Promise<TimelineFramePicture | null> {
  return source ? source(frame).catch(() => null) : Promise.resolve(null);
}
