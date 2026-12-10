
export type V3ToolGroup =
  | 'state'
  | 'assets'
  | 'clips'
  | 'speech'
  | 'components'
  | 'generation'
  | 'session';

export interface V3ToolSpec {
  id: string;
  group: V3ToolGroup;
  answeredBy?: 'site' | 'both';
  charges?: boolean;
  upFront?: boolean;
}

export const V3_TOOLS: readonly V3ToolSpec[] = [
  { id: 'get_state', group: 'state', upFront: true },
  { id: 'get_transcript', group: 'state', charges: true, upFront: true },
  { id: 'search_media', group: 'state' },
  { id: 'inspect_media', group: 'state' },
  { id: 'inspect_timeline', group: 'state', upFront: true },
  { id: 'get_beat_grid', group: 'state' },
  { id: 'manage_project', group: 'state', answeredBy: 'both' },
  { id: 'search_assets', group: 'assets', answeredBy: 'both' },
  { id: 'register_media', group: 'assets', answeredBy: 'both' },
  { id: 'import_media', group: 'assets', answeredBy: 'both' },
  { id: 'organize_media', group: 'assets' },
  { id: 'prepare_local_asset', group: 'assets' },
  { id: 'get_icons', group: 'assets', answeredBy: 'both' },
  { id: 'add_clips', group: 'clips' },
  { id: 'plan_montage', group: 'clips' },
  { id: 'insert_clips', group: 'clips' },
  { id: 'move_clips', group: 'clips' },
  { id: 'remove_clips', group: 'clips' },
  { id: 'split_clips', group: 'clips' },
  { id: 'ripple_delete_ranges', group: 'clips' },
  { id: 'set_clip_properties', group: 'clips' },
  { id: 'set_clip_color', group: 'clips' },
  { id: 'set_clip_effects', group: 'clips' },
  { id: 'select_objects', group: 'clips' },
  { id: 'swap_clip_media', group: 'clips' },
  { id: 'set_clip_framing', group: 'clips' },
  { id: 'apply_layout', group: 'clips' },
  { id: 'set_keyframes', group: 'clips' },
  { id: 'manage_tracks', group: 'clips' },
  { id: 'manage_clip_links', group: 'clips' },
  { id: 'add_transition', group: 'clips' },
  { id: 'set_canvas', group: 'clips' },
  { id: 'rough_cut', group: 'speech', charges: true },
  { id: 'remove_silence', group: 'speech' },
  { id: 'remove_words', group: 'speech', upFront: true },
  { id: 'mask_words', group: 'speech' },
  { id: 'denoise_audio', group: 'speech' },
  { id: 'compose_component', group: 'components' },
  { id: 'set_look', group: 'components' },
  { id: 'place_graphics', group: 'components' },
  { id: 'set_confirm_list', group: 'session' },
  { id: 'apply_component', group: 'components' },
  { id: 'set_texts', group: 'components' },
  { id: 'set_captions', group: 'components' },
  { id: 'manage_caption_templates', group: 'components' },
  { id: 'read_brand', group: 'components' },
  { id: 'list_models', group: 'generation', answeredBy: 'site' },
  { id: 'generate_image', group: 'generation', answeredBy: 'both', charges: true },
  { id: 'generate_video', group: 'generation', answeredBy: 'both', charges: true },
  { id: 'generate_audio', group: 'generation', answeredBy: 'both', charges: true },
  { id: 'generate_speech', group: 'generation', answeredBy: 'both', charges: true },
  { id: 'generate_foley', group: 'generation', charges: true },
  { id: 'lip_sync', group: 'generation', answeredBy: 'both', charges: true },
  { id: 'manage_voices', group: 'generation', answeredBy: 'both', charges: true },
  { id: 'wait_jobs', group: 'generation', answeredBy: 'both' },
  { id: 'list_skills', group: 'session' },
  { id: 'read_skill', group: 'session' },
  { id: 'save_user_skill', group: 'session', answeredBy: 'site' },
  { id: 'preview', group: 'session' },
  { id: 'undo', group: 'session' },
  { id: 'ask_user', group: 'session', upFront: true },
  { id: 'save_edit_plan', group: 'session' },
  { id: 'finish_edit', group: 'session' },
];


export const V3_TOOL_LIMIT = 72;

export const V3_TOOL_IDS: ReadonlySet<string> = new Set(V3_TOOLS.map((tool) => tool.id));
export const V3_STUDIO_TOOL_IDS: ReadonlySet<string> = V3_TOOL_IDS;
export const V3_SITE_TOOL_IDS: ReadonlySet<string> = new Set(V3_TOOLS.filter((tool) => tool.answeredBy).map((tool) => tool.id));
export const V3_EDITOR_TOOL_IDS: ReadonlySet<string> = new Set(V3_TOOLS.filter((tool) => tool.answeredBy !== 'site').map((tool) => tool.id));
export const UP_FRONT_META: Readonly<Record<string, unknown>> = { 'anthropic/alwaysLoad': true };

export function upFrontMeta(id: string): { _meta?: Readonly<Record<string, unknown>> } {
  return V3_TOOLS.find((tool) => tool.id === id)?.upFront ? { _meta: UP_FRONT_META } : {};
}


const V3_READ_ONLY = new Set(['get_state', 'get_transcript', 'search_media', 'inspect_media', 'inspect_timeline', 'get_beat_grid', 'search_assets', 'get_icons', 'prepare_local_asset', 'list_models', 'wait_jobs', 'list_skills', 'read_skill', 'read_brand', 'preview', 'ask_user', 'compose_component', 'save_edit_plan', 'finish_edit']);

export function v3ToolCanMutate(id: string): boolean {
  return V3_TOOL_IDS.has(id) && !V3_READ_ONLY.has(id);
}
