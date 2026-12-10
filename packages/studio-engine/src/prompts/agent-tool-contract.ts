
export type StudioToolKind = 'badge' | 'card';

export interface StudioToolDef {
  id: string;
  kind: StudioToolKind;
  icon: string;
  label: string;
  busyText?: string;
}

export interface StudioToolResult {
  ok: boolean;
  summary?: string;
  error?: string;
  data?: unknown;
  image?: ToolFrameImage;
  images?: ToolFrameImage[];
}

export interface ToolFrameImage {
  mimeType: string;
  key?: string;
  data?: string;
  width?: number;
  height?: number;
}
