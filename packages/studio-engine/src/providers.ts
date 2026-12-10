
import type { BlockEdit, ComposeContext, KitChoice } from '@pireel/studio-engine/compose';
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import type { ProjectSaveResult, ProjectSaveWire, StudioProjectDto } from '@pireel/studio-engine/project-dto';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { AssetSearchDocument } from '@pireel/studio-engine/asset-search';

export interface StudioOperationOptions {
  signal?: AbortSignal; onUsage?: (usage: import('@pireel/studio-engine/usage').WorkflowUsage) => void;
  highlightMode?: 'keywords' | 'numbers';
  projectId?: string;
}
export interface ComposeRequest {
  projectId?: string;
  block: BlockEdit;
  instruction: string;
  theme?: string;
  palette?: Record<string, string>;
  brandGraphics?: string | null;
  lang?: string;
  context?: ComposeContext;
  mode?: 'kit' | 'html';
  current?: KitChoice | null;
}

export interface BlockComposer {
  composeStream(req: ComposeRequest, onDelta?: (raw: string) => void, options?: StudioOperationOptions): Promise<string>;
}

export interface Transcriber {
  transcribe(file: File, opts?: { projectId?: string; onUsage?: (usage: import('@pireel/studio-engine/usage').WorkflowUsage) => void }): Promise<AsrSegment[]>;
}

export interface AccountMedia {
  previewUrl(sig: string, options: { cloudKey: string }): Promise<string | null>;
  fetch(sig: string, options: { cloudKey: string; label?: string }): Promise<File | null>;
}

export interface LocalByteProvider {
  resolve(contentSig: string): Promise<File | { url: string; name?: string } | null>;
  remember(file: File): void | Promise<void>;
  keep: KeptMedia;
}

export interface KeptMedia {
  link(file: File, sig: string): Promise<boolean>;
  open(meta: { sig: string; name: string; type: string; lastModified: number; expectedSize: number | null; origin?: 'library' | 'generated'; source?: string }): Promise<KeptMediaSink>;
  has(sig: string): Promise<boolean>;
  remove(sig: string): Promise<void>;
}

export interface KeptMediaSink {
  write(chunk: Uint8Array): Promise<void>;
  finish(): Promise<boolean>;
  abort(): Promise<void>;
}

export interface HostVideo {
  readonly width: number;
  readonly height: number;
  readonly duration: number;
  readonly startTime: number;
  readonly fps: number;
  readonly rotation: number;
  readonly hardware: boolean;
  readonly hasAudio: boolean;
  frameAt(time: number, options?: { near?: boolean }): Promise<HostFrame>;
  close(): void;
}

export interface HostSound {
  readonly sampleRate: number;
  readonly channels: number;
  readonly startTime: number;
  readonly duration: number;
  read(time: number, seconds: number): Promise<{ data: Float32Array; time: number; frames: number } | null>;
  close(): void;
}

export interface DetectedBeats {
  durationSec: number;
  analysedSec: number;
  bpm: number | null;
  beatsPerBar: number | null;
  beats: number[];
  downbeats: number[];
  tempo: { fromSec: number; toSec: number; bpm: number }[];
}

export interface PeopleSourceRef { sig: string; label: string; kind: 'video' | 'image'; assetId: string }

export interface PersonSeen { assetId: string; ranges: { from: number; to: number }[] }

export interface PeopleView {
  people: { id: string; name?: string; seconds: number; face: string | null; assets: number; appearances: PersonSeen[] }[];
  scanned: number;
  total: number;
  scanning: { done: number; total: number; progress: number } | null;
}

export interface PeopleProvider {
  list(projectId: string, sources: PeopleSourceRef[]): Promise<PeopleView | null>;
  scan(projectId: string, sources: PeopleSourceRef[]): Promise<PeopleView | null>;
  name(projectId: string, personId: string, name: string | null): Promise<boolean>;
  forget(projectId: string, sources: PeopleSourceRef[]): Promise<boolean>;
}

export interface HostFrame {
  frame: VideoFrame;
  time: number;
  duration: number;
}

export interface StudioCacheStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface ProjectStore {
  load(id: string): Promise<StudioProjectDto | null>;
  save(id: string, wire: ProjectSaveWire): Promise<ProjectSaveResult | 'need-full'>;
  remove(id: string): Promise<void>;
  saveCover?(id: string, cover: Blob | null): Promise<void>;
  checkpoints(id: string): Promise<EditorDocumentV2[]>;
}

export interface AssetUploader {
  upload(blob: Blob, opts: { contentType: string; filename?: string }): Promise<{ url: string; key: string }>;
}

export interface StoredElement {
  id: string;
  prompt: string;
  label: string;
  createdAt: number;
  element: { seedId: string; innerHtml: string; timelineBody: string; label: string };
}

export interface ElementStore {
  list(projectId: string): Promise<StoredElement[] | null>;
  save(projectId: string, e: StoredElement): Promise<void>;
  remove(projectId: string, id: string): Promise<void>;
}

export interface SavedCaptionTemplate {
  id: string;
  label: string;
  template: import('./caption-template').CaptionTemplate;
  props: import('./caption-template').CaptionTemplateProps;
  updatedAt: number;
}

export interface CaptionTemplateLibrary {
  list(): Promise<SavedCaptionTemplate[]>;
  save(entry: { id: string; label: string; template: import('./caption-template').CaptionTemplate; props: import('./caption-template').CaptionTemplateProps }): Promise<SavedCaptionTemplate>;
  remove(id: string): Promise<void>;
}

export interface SavedFont {
  id: string;
  label: string;
  family: string;
  subfamily: string;
  format: 'ttf' | 'otf' | 'woff' | 'woff2';
  scripts: import('./google-fonts').FontScript[];
  weights: number[];
  italic: boolean;
  byteSize: number;
  origin: 'upload' | 'computer';
  preview?: string;
  createdAt: number;
}

export interface FontUpload {
  bytes: Uint8Array;
  fileName: string;
  label?: string;
  scripts?: import('./google-fonts').FontScript[];
  preview?: string;
  origin?: 'upload' | 'computer';
}

export interface FontLibrary {
  list(): Promise<SavedFont[]>;
  upload(file: FontUpload): Promise<SavedFont>;
  remove(id: string): Promise<void>;
}

export interface ComputerFont {
  family: string;
  localizedFamily?: string;
  style: string;
  weight: number;
  italic: boolean;
  scripts: import('./google-fonts').FontScript[];
  token: string;
}

export interface ComputerFonts {
  list(): Promise<ComputerFont[]>;
  read(token: string): Promise<{ bytes: Uint8Array; fileName: string } | null>;
}

export interface CuratedAssetSemanticResult {
  query?: string;
  mode: 'semantic' | 'metadata';
  results: Array<{ assetId: string; kind?: string; score: number }>;
}

export type NativeVideoFormat = 'prores' | 'hevc' | 'h264';
export type NativeAudioFormat = 'wav' | 'm4a' | 'mp3';
export type NativeExportFormat = NativeVideoFormat | NativeAudioFormat;
export type ProresProfile = 'proxy' | 'lt' | 'standard' | 'hq' | '4444';

export interface NativeExportDone {
  path: string;
  size: number;
}

export interface NativeExportJob {
  readonly path: string;
  audio(samples: Float32Array, sampleRate: number, channels: number): Promise<void>;
  mix?(plan: import('@pireel/studio-ui/audio-mix-plan').ExportMixPlan, onProgress: (fraction: number) => void): Promise<boolean>;
  frame(rgba: Uint8Array): Promise<void>;
  canvasFrame?(canvas: HTMLCanvasElement): Promise<void>;
  finish(): Promise<NativeExportDone>;
  abort(): Promise<void>;
  parts?: NativeExportParts;
}

export interface NativeExportPartRange {
  startFrame: number;
  endFrame: number;
}

export interface NativeExportPartsRequest {
  projectId: string;
  document: import('@pireel/studio-engine/editor-document/types').EditorDocumentV2;
  render: { res: number; fps: number; format: NativeVideoFormat; cover?: boolean; prores?: ProresProfile; bitrateMbps?: number };
  parts: NativeExportPartRange[];
  workers?: number;
  cover?: Uint8Array;
}

export interface NativeExportParts {
  start(request: NativeExportPartsRequest, onProgress: (done: number, total: number) => void): Promise<boolean>;
  done(): Promise<void>;
}

export interface NativeExportSpec {
  suggestedName: string;
  format: NativeExportFormat;
  width: number;
  height: number;
  fps: number;
  prores?: ProresProfile;
  bitrate?: number;
}

export interface NativeExportWorkersHint {
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
  heavy?: boolean;
}

export interface NativeExportProvider {
  formats: readonly NativeVideoFormat[];
  audioFormats?: readonly NativeAudioFormat[];
  open(spec: NativeExportSpec): Promise<NativeExportJob | null>;
  workers?(hint?: NativeExportWorkersHint): Promise<number>;
  pooledParts?: boolean;
}

export type CutRenderRequest = { action: 'start'; sinkUrl: string } | { action: 'status' } | { action: 'cancel' };

export interface CutRenderState {
  status: 'idle' | 'running' | 'done' | 'failed' | 'busy';
  progress?: number;
  error?: string;
}

export interface AgentToolCaller {
  sessionId?: string;
}

export interface AgentToolEditor {
  run(name: string, args: Record<string, unknown>, caller?: AgentToolCaller): Promise<import('@pireel/studio-engine/prompts').StudioToolResult>;
  document(): EditorDocumentV2;
  media(assetId: string): { kind: 'video' | 'image' | 'audio'; label: string; contentSig?: string } | null;
  flush(): Promise<void>;
  renderCut(request: CutRenderRequest): CutRenderState;
  addLut?(fileName: string, text: string): Promise<{ ref: string; label: string; size: number; file?: string } | { error: string }>;
}

export interface CuratedAssetProvider {
  listSearchDocuments(): Promise<AssetSearchDocument[]>;
  semanticSearch(args: {
    query: string;
    kind: 'all' | 'image' | 'video' | 'audio' | 'element';
    limit: number;
    signal?: AbortSignal;
  }): Promise<CuratedAssetSemanticResult | null>;
}

export interface MediaGroupsView {
  groups: string[];
  assets: Record<string, string>;
  added?: import('./project-context').LocalAssetIndexEntry[];
}

export interface MediaGroupPlacement {
  assetId: string;
  sig: string;
  label: string;
  group: string;
}

export interface MediaGroupProvider {
  view(projectId: string): Promise<MediaGroupsView | null>;
  create(projectId: string, group: string): Promise<MediaGroupsView>;
  rename(projectId: string, from: string, to: string): Promise<MediaGroupsView>;
  remove(projectId: string, group: string): Promise<{ view: MediaGroupsView; removed: string[] }>;
  place(projectId: string, items: MediaGroupPlacement[]): Promise<MediaGroupsView>;
}

export interface ProjectFolderFile {
  path: string;
  name: string;
  folder: string;
  kind: 'video' | 'image' | 'audio' | 'lut' | 'doc' | 'file';
  source: 'link' | 'file' | 'copy' | 'generated' | 'library' | 'render' | null;
  assetId: string | null;
  sig: string | null;
  inIndex: boolean;
  offline: boolean;
  size: number;
  modifiedAt: number;
  url?: string;
}

export interface ProjectFolderView {
  folders: { path: string; count: number }[];
  files: ProjectFolderFile[];
  added?: import('./project-context').LocalAssetIndexEntry[];
  renamed?: Record<string, string>;
  removed?: string[];
  replaced?: { from: string; to: string }[];
  waiting?: boolean;
  root?: string;
}

export interface ProjectFolderProvider {
  view(projectId: string): Promise<ProjectFolderView | null>;
  watch(projectId: string, onChange: () => void): () => void;
  createFolder(projectId: string, group: string): Promise<void>;
  renameFolder(projectId: string, from: string, to: string): Promise<void>;
  removeFolder(projectId: string, group: string): Promise<string[]>;
  place(projectId: string, items: MediaGroupPlacement[]): Promise<void>;
  rename(projectId: string, path: string, name: string): Promise<{ assetId: string | null; path: string; label: string }>;
  move(projectId: string, paths: string[], folder: string): Promise<ProjectFolderView>;
  remove(projectId: string, paths: string[], inUse: string[]): Promise<{ view: ProjectFolderView; removed: string[] }>;
  trash(projectId: string, paths: string[]): Promise<{ view: ProjectFolderView; removed: string[] }>;
  relink(projectId: string, path: string): Promise<'relinked' | 'different' | 'not-linked' | null>;
  search(projectId: string, query: string): Promise<{ path: string; at: number; to?: number; text: string }[]>;
  reveal(projectId: string, path: string): Promise<boolean>;
  open(projectId: string, path: string): Promise<boolean>;
  add(projectId: string, files: File[], folder: string): Promise<{ view: ProjectFolderView; added: string[] } | null>;
  pick?(projectId: string, folder: string, folders?: boolean): Promise<{ files: File[]; linked: number } | null>;
  foldersApart?: boolean;
}

export interface ProjectDocument { path: string; text: string; version: string; readOnly: boolean }

export type ProjectDocumentWrite = { ok: true; version: string } | { ok: false; reason: 'changed'; current: ProjectDocument | null } | { ok: false; reason: 'failed' };

export interface ProjectDocumentEntry { path: string; title: string; updatedAt: number; size: number; review: boolean }

export type ProjectDocumentAuthor = 'you' | 'agent' | 'outside';

export interface ProjectDocumentVersion { id: string; at: number; by: ProjectDocumentAuthor; size: number }

export interface ProjectDocumentsProvider {
  tables?: boolean;
  list(projectId: string): Promise<ProjectDocumentEntry[]>;
  read(projectId: string, path: string): Promise<ProjectDocument | null>;
  write(projectId: string, path: string, text: string, base: string | null): Promise<ProjectDocumentWrite>;
  create(projectId: string, title?: string, kind?: 'doc' | 'table'): Promise<{ path: string } | null>;
  rename(projectId: string, path: string, title: string): Promise<{ path: string } | null>;
  remove(projectId: string, path: string): Promise<boolean>;
  review(projectId: string, path: string): Promise<{ base: string } | null>;
  setReview(projectId: string, path: string, base: string | null): Promise<void>;
  versions(projectId: string, path: string): Promise<ProjectDocumentVersion[]>;
  version(projectId: string, path: string, id: string): Promise<string | null>;
  watch(projectId: string, changed: (paths: string[]) => void): () => void;
}

export type VideoQualityMode = 'denoise' | 'upscale' | 'slow_motion' | 'frame_rate';

export interface StudioProviders {
  request?: typeof fetch;
  serveAgentTools?: (projectId: string, editor: AgentToolEditor) => () => void;
  nativeExport: NativeExportProvider;
  log: (scope: string, message: string) => void;
  personMatte?: (frame: ImageBitmap, options?: { still?: boolean; stream?: { id: string; t: number } }) => Promise<ImageBitmap | null>;
  subjectCutout: (image: ImageBitmap) => Promise<ImageBitmap | null>;
  objectMatte?: import('./object-matte').ObjectMatteProvider;
  portrait?: (rgba: Uint8Array, width: number, height: number, face: boolean) => Promise<import('./portrait').PortraitReading | null>;
  portraitTrack?: import('./portrait').PortraitTrackProvider;
  denoiseModel?: (erb: Float32Array, spec: Float32Array, frames: number) => Promise<{ mask: Float32Array; coefs: Float32Array } | null>;
  frameSearch?: boolean;
  frameSearchModel?: {
    state(): { status: 'ready' | 'missing' | 'downloading' | 'failed'; bytes: number; received: number };
    start(): void;
    subscribe(listener: () => void): () => void;
  };
  frameSearchText?: (tokens: Int32Array) => Promise<Float32Array | null>;
  frameSearchImage?: (pixels: Uint8Array, size: number) => Promise<Float32Array | null>;
  frameSearchIndex?: (contentSig: string, step: number, maxFrames?: number, signal?: AbortSignal) => Promise<{ times: Float32Array; vectors: Float32Array; dim: number } | null>;
  soundScan?: (contentSig: string, want: readonly ('peaks' | 'level' | 'loudness' | 'speech')[], signal?: AbortSignal) => Promise<{
    durationSec: number;
    peaks?: Float32Array;
    level?: number | null;
    loudness?: number | null;
    speech?: { durationSec: number; frames: { fromSec: number; toSec: number; voiceProbability: number; rms: number }[] };
  } | null>;
  measure: {
    cuts(contentSig: string, signal?: AbortSignal): Promise<number[] | null>;
    footage(contentSig: string, asset: { id: string; kind: 'video' | 'image'; durationSec: number }, perVideo: number, signal?: AbortSignal): Promise<{ id: string; assetId: string; start: number; end: number; frames: { base64: string; mime: string }[] }[] | null>;
    speech(contentSig: string, range?: { start: number; end: number }, signal?: AbortSignal): Promise<{ bytes: Uint8Array; offset: number; mime: string } | null>;
  };
  frameScans?: {
    mouths(contentSig: string, times: readonly number[], signal?: AbortSignal): Promise<import('./mouth-state').EditorialFaceObservation[] | null>;
    people(contentSig: string, times: readonly number[], signal?: AbortSignal): Promise<import('./geometry-math').FacesFrame[] | null>;
    geometry(contentSig: string, durationSec: number, signal?: AbortSignal): Promise<{ frames: import('./geometry-math').FrameGeom[]; quality: import('./visual-quality').FrameQualityObservation[] } | null>;
  };
  faceModels?: {
    detect(rgba: Uint8Array, width: number, height: number, detector: 'short' | 'full', minScore: number, minSuppression: number): Promise<{ rel: { x: number; y: number; w: number; h: number }; score: number }[] | null>;
    mesh(rgba: Uint8Array, width: number, height: number): Promise<{ landmarks: Float32Array; blendshapes: Float32Array } | null>;
    segment(rgba: Uint8Array, width: number, height: number): Promise<Float32Array | null>;
  };
  mediaProxyUrl?: (url: string) => string;
  brands?: { list: () => Promise<import('@pireel/studio-engine/project-brand-metadata').BrandPlaybook[]>; manage?: () => void };
  agentModels?: {
    get(): Promise<import('./agent-generation-models').AgentGenerationModels>;
    set(next: import('./agent-generation-models').AgentGenerationModelsChange): Promise<import('./agent-generation-models').AgentGenerationModels>;
  };
  dreamina?: import('./dreamina').DreaminaClient;
  localSpeech?: import('./local-speech').LocalSpeechClient;
  composer: BlockComposer;
  transcriber: Transcriber;
  accountMedia: AccountMedia;
  localBytes: LocalByteProvider;
  mediaGroups: MediaGroupProvider;
  projectFolder: ProjectFolderProvider;
  cleanVoice(
    request: { sig: string; strength: number; wetKey: string; mixKey: string },
    options: { onProgress?: (fraction: number) => void; signal?: AbortSignal },
  ): Promise<'done' | 'no-sound' | null>;
  separateVoice?(
    request: { sig: string; projectId: string; label: string },
    options: { onProgress?: (fraction: number) => void; signal?: AbortSignal },
  ): Promise<{ voice: { url: string; sig: string; name: string }; background: { url: string; sig: string; name: string } } | 'no-sound' | null>;
  separateStems?(
    request: { sig: string; projectId: string; label: string; keep: string[] },
    options: { onProgress?: (fraction: number) => void; signal?: AbortSignal },
  ): Promise<{ url: string; sig: string; name: string } | 'no-sound' | null>;
  improveVideo?: {
    modes: readonly VideoQualityMode[];
    run(
      request: { sig: string; projectId: string; label: string; mode: VideoQualityMode; from: number; to: number; size?: number; slowdown?: number; fps?: number },
      options: { onProgress?: (fraction: number) => void; signal?: AbortSignal },
    ): Promise<{ url: string; sig: string; name: string; width?: number; height?: number; durationSec: number; sound: boolean } | null>;
  };
  detectBeats?(sig: string): Promise<DetectedBeats | null>;
  people?: PeopleProvider;
  documents?: ProjectDocumentsProvider;
  hostVideo?: { open(source: string | File): Promise<HostVideo | null> };
  hostStill(file: File): Promise<File | null>;
  hostProbe?(contentSig: string): Promise<{ durationSec: number; width: number; height: number; hasVideo: boolean; hasAudio: boolean; fullRange?: boolean } | null>;
  hostSound?: { open(source: string | File): Promise<{ sound: HostSound | null } | null> };
  cacheStore: StudioCacheStore;
  projectLuts: { write(projectId: string, name: string, text: string): Promise<string | null>; read(projectId: string, file: string): Promise<string | null> };
  projects: ProjectStore;
  uploads: AssetUploader;
  elements?: ElementStore;
  captionTemplates?: CaptionTemplateLibrary;
  fonts?: FontLibrary;
  computerFonts: ComputerFonts;
  curatedAssets?: CuratedAssetProvider;
  translate?: (rows: { index: number; text: string }[], targetLanguage: string, options?: StudioOperationOptions) => Promise<{ index: number; text: string }[]>;
  autoHighlight?: (rows: { index: number; text: string }[], options?: StudioOperationOptions) => Promise<{ index: number; text: string }[]>;
  syncFill?: (
    items: { index: number; text: string }[],
    script: string,
    block?: { html: string; timeline: string; id: string },
  ) => Promise<{ items: { index: number; text: string; at?: number }[]; span?: { from: number; to: number }; timeline?: string; html?: string }>;
}

export function unavailableProviders(hint = 'no provider configured — connect an agent via MCP (BYO) or inject providers'): StudioProviders {
  const fail = (cap: string) => Promise.reject(new Error(`${cap} unavailable: ${hint}`));
  const none = <T extends object>(cap: string, members: readonly (keyof T)[]): T => Object.fromEntries(members.map((member) => [member, () => fail(`${cap} ${String(member)}`)])) as T;
  return {
    composer: { composeStream: () => fail('block composer') },
    transcriber: { transcribe: () => fail('transcriber') },
    accountMedia: { previewUrl: async () => null, fetch: async () => null },
    localBytes: { resolve: async () => null, remember: () => {}, keep: none<KeptMedia>('kept media', ['link', 'open', 'has', 'remove']) },
    projects: { load: async () => null, save: async () => 'skip', remove: async () => {}, checkpoints: async () => [] },
    uploads: { upload: () => fail('asset uploader') },
    nativeExport: { formats: [], audioFormats: [], open: () => fail('native export') },
    log: () => {},
    subjectCutout: () => fail('subject cutout'),
    cleanVoice: () => fail('voice cleaning'),
    hostStill: () => fail('photo conversion'),
    computerFonts: none<ComputerFonts>('computer fonts', ['list', 'read']),
    cacheStore: none<StudioCacheStore>('cache', ['get', 'set', 'delete', 'keys']),
    measure: none<StudioProviders['measure']>('measure', ['cuts', 'footage', 'speech']),
    projectLuts: none<StudioProviders['projectLuts']>('project LUTs', ['write', 'read']),
    mediaGroups: none<MediaGroupProvider>('media groups', ['view', 'create', 'rename', 'remove', 'place']),
    projectFolder: { ...none<ProjectFolderProvider>('project folder', ['view', 'createFolder', 'renameFolder', 'removeFolder', 'place', 'rename', 'move', 'remove', 'trash', 'relink', 'search', 'reveal', 'open', 'add']), watch: () => () => {} },
  };
}


let current: StudioProviders = unavailableProviders();

export const studioProviders = (): StudioProviders => current;

export function setStudioProviders(p: StudioProviders): void {
  current = p;

}
