
export type ClipMeta = {
  width: number;
  height: number;
  duration: number;
  hasAudio: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
};

export type SceneCut = {
  timestamp: number;
  score: number;
};

export type SceneSegment = {
  start: number;
  end: number;
};

export type Thumbnail = {
  timestamp: number;
  url: string;
  blob: Blob;
};
