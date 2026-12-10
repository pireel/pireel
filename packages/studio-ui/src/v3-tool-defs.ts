
import { V3_TOOLS } from '@pireel/studio-engine/agent-surface-v3/registry';
import type { StudioToolDef } from '@pireel/studio-engine/prompts';

const CARD_TOOLS = new Set([
  'get_transcript', 'inspect_media', 'inspect_timeline', 'import_media', 'rough_cut', 'remove_silence', 'denoise_audio',
  'compose_component', 'apply_component', 'place_graphics', 'generate_cover', 'generate_image', 'generate_video', 'generate_audio', 'generate_speech',
  'generate_foley', 'lip_sync', 'preview', 'plan_montage', 'manage_voices', 'wait_jobs',
]);

const ICONS: Record<string, string> = {
  get_state: '🗂️', get_transcript: '📝', search_media: '🔎', inspect_media: '🔍', inspect_timeline: '🎞️', get_beat_grid: '🥁',
  manage_project: '📁', search_assets: '🗃️', register_media: '📎', import_media: '📥', organize_media: '🗂️', prepare_local_asset: '📎',
  get_icons: '🔣', create_browser_handoff: '🌐',
  add_clips: '➕', plan_montage: '🎬', insert_clips: '➕', move_clips: '↔️', remove_clips: '🗑️', split_clips: '✂️',
  ripple_delete_ranges: '✂️', set_clip_properties: '🎚️', set_clip_color: '🎨', set_clip_effects: '✨', swap_clip_media: '🔁', set_clip_framing: '🖼️', apply_layout: '📐', set_keyframes: '⏱️',
  manage_tracks: '🛤️', manage_clip_links: '🔗', add_transition: '🌫️', set_canvas: '🖥️',
  rough_cut: '✂️', remove_silence: '🤫', remove_words: '✂️', mask_words: '🔇', denoise_audio: '🎧',
  compose_component: '📐', apply_component: '🧩', set_look: '🎨', place_graphics: '🧷', set_confirm_list: '📋', set_texts: '🔤', set_captions: '💬', manage_caption_templates: '🗂️', read_brand: '🏷️',
  list_models: '🧠', generate_cover: '🖼️', generate_image: '🖼️', generate_video: '🎥', generate_audio: '🎵', generate_speech: '🗣️', generate_foley: '🔊',
  lip_sync: '👄', manage_voices: '🎙️', wait_jobs: '⏳',
  list_skills: '📚', read_skill: '📖', preview: '▶️', undo: '↩️', ask_user: '❓',
};

const defs = new Map<string, StudioToolDef>();

export function studioToolDefFor(id: string): StudioToolDef {
  const cached = defs.get(id);
  if (cached) return cached;
  const known = V3_TOOLS.some((tool) => tool.id === id);
  const def: StudioToolDef = {
    id,
    kind: CARD_TOOLS.has(id) ? 'card' : 'badge',
    icon: ICONS[id] ?? '🛠️',
    label: known ? `tools.${id}.label` : id,
  };
  defs.set(id, def);
  return def;
}
