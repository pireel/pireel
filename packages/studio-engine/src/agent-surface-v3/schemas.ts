import { EDIT_MODES } from '@pireel/studio-engine/edit-mode';
import { CAPTION_ANIMATIONS, CAPTION_ANIMATION_IDS } from '@pireel/studio-engine/caption-animations';
import { DEFAULT_TRANSITION_SEC } from '@pireel/studio-engine/editor-document/transitions';
import { COMPONENT_PROPERTY_MAX_ROWS, COMPONENT_PROPERTY_MAX_FIELDS, COMPONENT_PROPERTY_MAX_TEXT, COMPONENT_ROW_FIELDS } from '@pireel/studio-engine/component-property-input';

import { CAPTION_LOOK_HINTS, CAPTION_PRESETS } from '@pireel/studio-engine/caption-presets';
import { CUT_TRANSITION_EFFECTS, DIRECTIONAL_TRANSITIONS, MAX_TRANSITION_SEC, PLACE_ANCHORS } from '@pireel/studio-engine/composition-core';
import { CAMERA_MOVES, CAMERA_MOVE_SCALE_MAX, CAMERA_MOVE_SCALE_MIN } from '@pireel/studio-engine/camera-move';
import { DISPLAY_TEXT_ANIMATION_IDS, DISPLAY_TEXT_PRESETS } from '@pireel/studio-engine/display-text-presets';
import { MG_BAKE_ROUTE, MG_RUNTIME_CAPABILITIES } from '@pireel/studio-engine/prompts/block-system';
import { CLIP_PROPERTIES, CLIP_PROPERTY_REDIRECTS, clipPropertySummary, type ClipPropertyKey } from '@pireel/studio-engine/agent-surface-v3/clip-properties';
import { DUBBING_LANGUAGES } from '@pireel/studio-engine/scene-languages';
import { JOB_WAIT_DEFAULT_SEC, JOB_WAIT_MAX_IDS, JOB_WAIT_MAX_SEC } from '@pireel/studio-engine/agent-jobs';
import { CAMERA_LUT_REFS, LOOK_LUT_REFS } from '@pireel/studio-engine/agent-surface-v3/clip-color';
import { SCOPE_KINDS } from '@pireel/studio-engine/color-measure';
import { MAX_PICTURE_EFFECT_REGIONS, MIN_PICTURE_EFFECT_REGION, PICTURE_EFFECT_IDS } from '@pireel/studio-engine/picture-effects';

export const CHARGE_MARKER = "[CHARGES the user's Pireel account.]";

type Schema = Record<string, unknown>;

const obj = (properties: Record<string, unknown>, required: string[] = [], description?: string): Schema => ({
  type: 'object', additionalProperties: false, properties, required, ...(description ? { description } : {}),
});
const str = (description?: string): Schema => (description ? { type: 'string', description } : { type: 'string' });
const num = (description?: string, bounds: { min?: number; max?: number } = {}): Schema => ({
  type: 'number', ...(description ? { description } : {}), ...(bounds.min !== undefined ? { minimum: bounds.min } : {}), ...(bounds.max !== undefined ? { maximum: bounds.max } : {}),
});
const int = (description: string, min = 0): Schema => ({ type: 'integer', minimum: min, description });
const bool = (description?: string): Schema => (description ? { type: 'boolean', description } : { type: 'boolean' });
const enumOf = (values: readonly string[], description?: string): Schema => ({ type: 'string', enum: [...values], ...(description ? { description } : {}) });
const currentOf = (values: readonly string[], current: readonly string[], description?: string): Schema => ({ ...enumOf(current, description), legacyEnum: values.filter((value) => !current.includes(value)) });
const arr = (items: Schema, extra: Record<string, unknown> = {}): Schema => ({ type: 'array', items, ...extra });
const ids = (description: string): Schema => arr(str(), { minItems: 1, description });
const JOB_RUNS = 'It runs on its own and lands in the project media; keep working, and wait_jobs on its id before you depend on it. Repeating the call returns the same job, charged once.';
const IDEMPOTENCY_KEY = str('Optional. The same key returns the same job; a new key makes a deliberate second take.');

export const TRANSITION_EFFECT_IDS = [...CUT_TRANSITION_EFFECTS.map((entry) => entry.id), 'none'];
export const ZOOM_PRESET_IDS = [...CAMERA_MOVES.map((entry) => entry.id), 'none'];
export const CAPTION_PRESET_IDS = CAPTION_PRESETS.map((preset) => preset.id);
const CAPTION_CURRENT_PRESET_IDS = CAPTION_PRESET_IDS.filter((id) => id in CAPTION_LOOK_HINTS);
const CAPTION_LOOKS = Object.entries(CAPTION_LOOK_HINTS).map(([id, hint]) => `${id} (${hint})`).join(', ');
const CAPTION_MOTIONS = CAPTION_ANIMATIONS.map((animation) => `${animation.id} (${animation.hint})`).join(', ');
export const TEXT_PRESET_IDS = DISPLAY_TEXT_PRESETS.map((preset) => preset.id);
export const TEXT_ANIMATION_IDS = [...DISPLAY_TEXT_ANIMATION_IDS];
export const CLIP_ROLES = ['primary', 'broll', 'narration', 'music', 'sfx'] as const;
export const TRACK_TYPES = ['visual', 'graphics', 'audio', 'caption'] as const;
export const TRACK_ROLES = ['broll', 'graphics', 'narration', 'music', 'sfx', 'managedCaptions'] as const;
export const VOICE_LANGUAGES = ['zh', 'yue', 'en', 'pt', 'ko', 'es', 'ja', 'id', 'ru', 'fr', 'it', 'de', 'nl', 'ar', 'tr', 'uk', 'vi'] as const;

const FRAME = (what: string) => int(`${what}, timeline frame.`);
const FRAMES_RANGE = arr({ type: 'integer', minimum: 0 }, { minItems: 2, maxItems: 2, description: 'Half-open [startFrame, endFrame) in timeline frames.' });
const MONTAGE_WANTS = ['front', 'side', 'back', 'none', 'any'] as const;
const SOURCE_RANGE = arr({ type: 'number', minimum: 0 }, { minItems: 2, maxItems: 2, description: 'Source seconds [inSec, outSec].' });
const WORD_SPAN = arr(str(), { minItems: 1, maxItems: 2, description: '[firstWordId, lastWordId] from get_transcript words: the clip plays exactly the source span those words cover; assetId is inferred from the ids.' });
const BOX = obj({
  x: num('Left edge in canvas units (0–1; may go outside for off-canvas).'),
  y: num('Top edge in canvas units.'),
  w: num('Width in canvas units, > 0.'),
  h: num('Height in canvas units, > 0.'),
}, ['x', 'y', 'w', 'h']);
const PROPERTY_SCALAR: Schema = { anyOf: [{ type: 'string', maxLength: COMPONENT_PROPERTY_MAX_TEXT }, { type: 'number' }, { type: 'boolean' }] };
const PROPERTY_VALUE: Schema = {
  anyOf: [...(PROPERTY_SCALAR.anyOf as Schema[]), { type: 'array', maxItems: COMPONENT_PROPERTY_MAX_ROWS, items: { ...obj(Object.fromEntries(COMPONENT_ROW_FIELDS.map(field => [field, PROPERTY_SCALAR]))), maxProperties: COMPONENT_PROPERTY_MAX_FIELDS } }],
  description: 'Scalar color, number, boolean, select or text; kit rows use an array of flat row objects matching the declared component schema.',
};
const SOURCE_RECT = obj({
  x: num('Left edge, 0–1 of the source picture.', { min: 0, max: 1 }),
  y: num('Top edge, 0–1 of the source picture.', { min: 0, max: 1 }),
  w: num('Width, 0–1 of the source picture, > 0.', { min: 0, max: 1 }),
  h: num('Height, 0–1 of the source picture, > 0.', { min: 0, max: 1 }),
}, ['x', 'y', 'w', 'h']);
const FRAMING_PRESET = obj({
  kind: enumOf(['full', 'zoom', 'corner', 'half']),
  scale: num('zoom: how far the picture is pushed in, 1–4.', { min: 1, max: 4 }),
  anchorX: num('zoom: the point of the source (0–1) that stays put.', { min: 0, max: 1 }),
  anchorY: num('zoom: the point of the source (0–1) that stays put.', { min: 0, max: 1 }),
  position: enumOf(['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'corner: which corner.'),
  width: num('corner: window width as a fraction of the canvas width (default 0.35).', { min: 0.05, max: 0.9 }),
  side: enumOf(['left', 'right', 'top', 'bottom'], 'half: which part of the canvas.'),
  size: num('half: share of the canvas, 0.3–0.7 (default 0.5).', { min: 0.3, max: 0.7 }),
  focus: num('half: which part of the source shows, 0–1; 0 keeps the edge nearest the canvas edge (default 0.5).', { min: 0, max: 1 }),
}, ['kind']);
const PIP = obj({
  layout: enumOf(['inset', 'presenter', 'split', 'split-bottom', 'dim', 'backdrop', 'none']),
  position: enumOf(['bottom-right', 'bottom-left', 'top-right', 'top-left'], 'Corner of the window (inset, presenter).'),
  size: enumOf(['small', 'medium', 'large'], 'Window size (inset, presenter).'),
}, ['layout']);
const FADES = obj({ in: int('Audio fade-in length in frames.'), out: int('Audio fade-out length in frames.') });
const JOB_PLACE = obj({
  role: enumOf(CLIP_ROLES), startFrame: FRAME('Start'), durationFrames: int('Default: the whole result.', 1), trackId: str(),
}, ['startFrame'], 'Desktop Studio: placed like one add_clips clip when the job finishes; omit to only land it in the project media.');
const EDGE_FRAME = (edge: string) => obj({
  frame: int('Timeline frame: the composed picture there, as the viewer shows it. Captions and graphics on screen at that frame are in it.'),
  assetId: str('With sourceSec: the clean picture of a project video at that source second. Alone: an image asset.'),
  sourceSec: num('Source seconds in assetId.', { min: 0 }),
  image: str('An image URL, or in the desktop app a file path.'),
}, [], `${edge} Give exactly one of frame, assetId (+sourceSec) or image.`);
const COLOR_TRIPLE: Schema = { anyOf: [{ type: 'number' }, arr({ type: 'number' }, { minItems: 3, maxItems: 3 })] };
const PLACEMENT_PCT = obj({ xPct: num(), yPct: num(), widthPct: num(), heightPct: num() }, ['xPct', 'yPct', 'widthPct', 'heightPct']);

export interface V3ToolSchema {
  description: string;
  inputSchema: Schema;
  redirects?: Readonly<Record<string, string>>;
}

const CLIP_PROPERTY_FIELD_SCHEMAS: Record<ClipPropertyKey, Schema> = {
  source: SOURCE_RANGE,
  durationFrames: int('New duration in frames.', 1),
  speed: num('', { min: 0.25, max: 4 }),
  ripple: bool('speed on the spine: shift later material (default true); false keeps the clip\'s slot and plays less (slower) or more (faster) of its source.'),
  volumeDb: num('', { min: -60, max: 20 }),
  mute: bool(),
  fades: FADES,
  filter: obj({ brightness: num(), contrast: num(), saturate: num() }),
  opacity: num('', { min: 0, max: 1 }),
  cutout: bool('Video clips, the spine too: true keeps only the people (objects chosen with select_objects stay), false shows the whole picture again and drops the chosen objects.'),
  portrait: obj({
    blur: num('Background blur by depth: 0.3 soft, 0.6 portrait mode, 1 strong. The people stay sharp.', { min: 0, max: 1 }),
    smooth: num('Skin smoothing of faces, neck and hands; keeps pores and shading. 0.3–0.5 natural, 1 pronounced.', { min: 0, max: 1 }),
    blemish: num('Lightens small dark spots on the skin (blemishes, spots, moles); also lightens stubble.', { min: 0, max: 1 }),
  }, [], 'Video clips with people, the spine too, desktop app: each 0–1; 0 turns one off; fields left out keep their value.'),
  enabled: bool(),
  box: BOX,
  props: arr(obj({ key: str('Property key from component.props.'), value: PROPERTY_VALUE }, ['key', 'value']), { minItems: 1, maxItems: 8, description: 'Graphic clips only: editable properties to set.' }),
  motion: obj({ speed: num('Animation speed; 1 = as generated.', { min: 0.25, max: 4 }), delaySec: num('Seconds before the animation starts.', { min: 0, max: 30 }), off: bool('true shows the graphic settled for its whole length, with no entrance or exit; false animates it again.') }),
  texts: arr(obj({ key: str('Text key from component.texts.'), value: str('The new wording, plain text.') }, ['key', 'value']), { minItems: 1, maxItems: 24, description: 'Graphic clips only: on-screen wording to replace, no regeneration.' }),
};
const CLIP_PROPERTY_ITEM: Schema = obj({
  clipId: str(),
  ...Object.fromEntries(CLIP_PROPERTIES.map((spec) => [spec.key, CLIP_PROPERTY_FIELD_SCHEMAS[spec.key]])),
}, ['clipId']);

export const V3_TOOL_SCHEMAS: Record<string, V3ToolSchema> = {
  get_state: {
    description:
      'Read the active output: canvas (width, height, fps), durationFrames, playhead, account (plan, canGenerate, imageGeneration, videoGeneration — credits and an enabled model per kind; check before a paid call), lateReceipts (outcomes of calls that timed out and finished since), every track with its role, order (larger is drawn on top; underTalk marks a lane drawn under the talk) and clips, the asset inventory, and the outputs list. Clips carry frames:[start,end), source seconds, non-default properties only; linked audio is folded into its visual clip as audio:{clipId,…}; caption tracks appear as one captions object, never as cue clips; a B-roll picture arranged with the speaker shows layout (inset, presenter, split, split-bottom, dim, backdrop), read from where it and the talk sit. Call once per session, then patch your model from mutation deltas; re-read only when a receipt note or an error says the state is stale. window narrows to tracks and a frame range and adds totalClips per truncated track.',
    inputSchema: obj({
      window: obj({
        tracks: arr(str(), { description: 'Track ids to include; omit for all.' }),
        fromFrame: FRAME('Window start'),
        toFrame: FRAME('Window end (exclusive)'),
      }),
    }),
  },
  get_transcript: {
    description:
      `${CHARGE_MARKER} only when a source must be transcribed first; reading an existing transcript is free. Read spoken words for any speech-bearing asset, clip or track. granularity=segments (default) returns sentence rows with source-second timing — enough for meaning and for remove_words ranges. granularity=words returns stable wordIds and startFrame/endFrame (where each word plays on the timeline now) for exact word cuts and placements — no source seconds; a word a cut runs through is marked clipped, with frames for the part that plays; with segmentIndexes it also lists the rows' cut words, marked cut and without frames, whose ids restore them (insert_clips words, or widen the clip's source for a clipped word); narrow it with clipId, fromFrame/toFrame (the words playing in that timeline window, in timeline order) or segmentIndexes and page with offset/limit instead of scanning a whole transcript. Transcript positions are source seconds and never move when the timeline is cut. Word ids shift after remove_words — re-read before the next word cut.`,
    inputSchema: obj({
      granularity: enumOf(['segments', 'words'], 'segments (default) for meaning; words for exact wordIds.'),
      assetId: str('Speech-bearing asset; omit for the source the captions follow (the audible source with the most words — the narration over muted footage).'),
      clipId: str('Narrow to the source behind this clip.'),
      trackId: str('Narrow to one track; for words, its speech clip with the most words picks the source.'),
      segmentIndexes: arr({ type: 'integer', minimum: 0 }, { description: 'Sentence rows by number: with segments, only these rows are returned (read the rest once, then come back for the rows you need); with words, the rows to expand.' }),
      fromFrame: FRAME('words only: window start'),
      toFrame: FRAME('words only: window end (exclusive)'),
      offset: int('words only: paging offset.'),
      limit: int('words only: max words per page.', 1),
    }),
  },
  search_media: {
    description:
      'Find a spoken or visual moment inside the current project when it is not already in your context: a phrase, topic, object or scene. Returns source-clock segments (assetId + seconds) you can pass to add_clips source or remove_words ranges. This searches project media only; use search_assets for reusable library or stock assets, and reason directly over a get_transcript you already hold instead of searching for it.',
    inputSchema: obj({
      query: str('Phrase, object, scene or spoken topic (≤200 characters). Where the project\'s pictures are indexed (coverage pictureFrames > 0), the query is also matched against the frames themselves: for something on screen, describe it in English ("a red car on a city street", "an orange title card").'),
      scope: enumOf(['all', 'narrative'], 'all project media (default) or narrative-lane sources only.'),
      clipId: str('Narrow to the source behind this clip.'),
      limit: int('Max distinct segments (default 8, max 20).', 1),
    }, ['query']),
  },
  inspect_media: {
    description:
      `Look at media and components by mode. metadata (default): registered assets or clips — dimensions, duration, transcript coverage, placements, generationStatus for pending generations. component: one graphic clip's markup and animation. generation: this project's recent generation history (wait on jobs you started with wait_jobs). geometry: free and measured on this computer — scene cuts, subject tracks and safe regions, one source per step. brief then labels: your own visual analysis — the editor returns sample frames, you label them, submit with labels. What a source or a picture shows you look at yourself: read_footage for footage, the image file for a still. For the composed timeline use inspect_timeline instead.`,
    inputSchema: obj({
      mode: enumOf(['metadata', 'component', 'generation', 'geometry', 'brief', 'labels']),
      ids: arr(str(), { description: 'Asset ids (or one graphic clip id in component mode).' }),
      clipIds: arr(str(), { description: 'metadata: clips whose source to inspect.' }),
      clipId: str('geometry: analyse the source behind this clip.'),
      maxCandidates: int('geometry: cap on returned ranges.', 1),
      assessAudio: bool('geometry: also assess audio quality.'),
      labels: arr(obj({
        index: int('Frame index from the brief result.'),
        content: enumOf(['talkinghead', 'screen', 'broll', 'slide', 'other']),
        person: enumOf(['left', 'center', 'right', 'none']),
        safe: enumOf(['left', 'right', 'top', 'bottom', 'full', 'none']),
        has_text: bool(),
        desc: str('Short English sentence.'),
      }, ['index', 'content', 'person', 'safe']), { description: 'labels mode: one entry per frame.' }),
    }),
  },
  inspect_timeline: {
    description:
      'See the composited output — footage with framing, overlays, text, captions — at exact frames[] (1–12) or sampled evenly across [fromFrame, toFrame) with maxFrames. Each image carries its frame number, and the receipt lists the clip ids visible on screen, so what you see maps back to what you can edit. With no frames the whole output is reviewed as a sequence (every visible clip, or each planned scene of a legacy plan; sceneIds narrows that). The frames arrive as images in the message right after the receipt. measure adds the colour of each composed frame as exported (per channel and luma: mean and 5th/50th/95th percentiles, luma range, clipped highlights and shadows, the cast of near-grey midtones, the average colour of each region, and for the frame and each region its mean luminance and up to 4 dominant colours with their shares, exact numbers for a palette) and, with scopes, a waveform, RGB parade, vectorscope or histogram image after each frame: use it to check exposure, white balance, skin and that the clips of one scene match, before and after a grade. Nothing here hears audio: read levels from get_state.',
    inputSchema: obj({
      frames: arr({ type: 'integer', minimum: 0 }, { minItems: 1, maxItems: 12, description: 'Exact timeline frames to render.' }),
      fromFrame: FRAME('Sampling window start'),
      toFrame: FRAME('Sampling window end (exclusive)'),
      maxFrames: int('Frames to sample in the window, 1–12 (default 6).', 1),
      sceneIds: arr(str(), { description: 'Legacy planned scenes to review.' }),
      outline: arr(str(), { maxItems: 4, description: 'Cut-out clips (select_objects, cutout) whose kept area is tinted magenta on each frame, with the share of the frame it covers in the receipt.' }),
      measure: {
        anyOf: [
          bool(),
          obj({
            scopes: arr(enumOf(SCOPE_KINDS), { maxItems: 4 }),
            regions: arr(obj({ x: num(), y: num(), w: num(), h: num(), label: str() }, ['x', 'y', 'w', 'h']), { maxItems: 8, description: 'Boxes in 0–1 frame units to average, such as a face or a grey card.' }),
          }),
        ],
        description: 'true, or {scopes, regions}. Without frames or a window, six frames across the timeline are measured.',
      },
    }),
  },
  get_beat_grid: {
    description:
      'Beat times of a music asset (source seconds) or a placed clip (mapped to timeline frames), to cut on beats or downbeats with split_clips and move_clips. With a BPM (passed, or set with organize_media) it is a fixed grid from offsetSec. Without one, the beats are detected from the sound itself (tempo changes and all; source "detected"), each marked with downbeat and beatInBar.',
    inputSchema: obj({
      assetId: str('Music asset; times in source seconds.'),
      clipId: str('Placed music clip; times mapped to timeline frames.'),
      bpm: num('Fixed tempo; leave out to use the asset\'s own (set or detected).', { min: 30, max: 300 }),
      offsetSec: num('With bpm: source-second position of beat zero.'),
      startSec: num('Range start: source seconds for assetId, timeline seconds for clipId.'),
      endSec: num('Range end, same clock as startSec.'),
      subdivision: { type: 'number', enum: [1, 2, 4], description: '1 = beats, 2 = eighths, 4 = sixteenths.' },
      downbeatsOnly: bool('Only the first beat of each bar (detected beats).'),
    }),
  },
  manage_project: {
    description:
      'Choose what you are editing. scope=project: list or rename projects; this session always edits its own project, so there is no switching or creating one here. scope=output (default): list, create an empty deliverable, duplicate one (the versioning primitive: copy, then edit the copy), switch, rename or delete inside the active project. Switching returns the new get_state; clip and track ids are output-local, so never carry ids across a switch.',
    inputSchema: obj({
      scope: enumOf(['project', 'output']),
      action: enumOf(['list', 'create', 'duplicate', 'switch', 'rename', 'delete']),
      id: str('Project or output id.'),
      position: int('Output position (1-based) as an alternative to id.', 1),
      title: str('create / rename / duplicate title.'),
    }, ['action']),
  },

  search_assets: {
    description:
      'Find reusable assets in one explicit scope: mine (this project\'s library — the files the user added to this project; get_state already lists them), official (music, and a short-video sound effects pack whose results say when each sound fits), all (mine and official together, only for a cross-library request), or stock (online media with author and licence: Wikimedia Commons always, Pexels/Pixabay when the server has their keys; the receipt names the provider). Omit query to list a scope. Results carry ids you can pass straight to add_clips / insert_clips (they are registered on placement); stock results carry an opaque import payload for register_media. Prefer an existing timing-compatible sound or image here before generating one. Device-local bytes are never readable from the server; use import_media for those.',
    inputSchema: obj({
      scope: enumOf(['mine', 'official', 'all', 'stock']),
      query: str('Name, category, mood or use case (≤200 characters); stock needs a concrete visual query.'),
      kind: enumOf(['all', 'image', 'video', 'audio', 'element', 'sticker', 'font'], 'sticker is stock only: cut-out graphics on a transparent background. font searches every font instead (scope is still required; any value): the creator\'s own (mine), built-in (library), this computer\'s (computer) and Google Fonts, matched on family name or Chinese label, optionally narrowed by script/category; each hit has its id, scripts and weights.'),
      script: enumOf(['latin', 'zh-Hans', 'zh-Hant', 'ja', 'ko'], 'kind font only: faces that carry this writing system.'),
      category: enumOf(['sans', 'serif', 'display', 'handwriting', 'mono'], 'kind font only: Google category.'),
      intent: enumOf(['entity'], 'stock only: search Wikimedia Commons for the exact named person/company/product/event, bypassing generic lifestyle stock.'),
      page: int('stock only: result page.', 1),
      limit: int('Max results.', 1),
    }, ['scope']),
  },
  register_media: {
    description:
      'Register media identities in the active output without placing them: assets[] from generation receipts or remote urls (pass returned fields unchanged), or stock = one exact import payload from search_assets scope:stock (durably copied to the cloud library, then registered). Registration returns asset ids for add_clips / insert_clips. Never construct a locator by hand.',
    inputSchema: obj({
      assets: arr(obj({
        id: str(), kind: enumOf(['video', 'image', 'audio']), url: str(), cloudKey: str(), localSig: str(),
        label: str(), durationSec: num(), estimatedDurationSec: num(), width: num(), height: num(), hasAudio: bool(),
        description: str(), tags: arr(str()), collection: str(),
        bpm: num('Known tempo for beat grids.'), beatOffsetSec: num('Source-second position of beat zero.'),
        transcriptText: str('Exact known script (e.g. generate_speech input).'),
        transcript: arr(obj({ start: num(), end: num(), text: str() }, ['start', 'end', 'text'])),
      }, ['id']), { description: 'Identities to register.' }),
      stock: obj({ intent: enumOf(['entity']), query: str(), kind: enumOf(['image', 'video', 'sticker']), page: int('', 1), limit: int('', 1), assetId: str() }, ['query', 'kind', 'page', 'limit', 'assetId']),
    }),
  },
  import_media: {
    description:
      'Bring LOCAL files into the project. Call with no arguments to receive a short-lived import token and the exact base_url, then run the bundled import helper with them and the file paths; it uploads each file to the user’s Pireel cloud media library (instant when the same bytes are already there) and registers it in the project. The helper returns registrations — place them with add_clips. Never upload the files any other way. The sig/filename fields are the helper’s registration call, not yours.',
    inputSchema: obj({
      sig: str('Helper only: content signature of already-staged bytes.'),
      filename: str('Helper only.'),
      duration_sec: num(), width: num(), height: num(),
      transcript_segments: arr(obj({ start: num(), end: num(), text: str() }, ['start', 'end', 'text'])),
    }),
  },
  organize_media: {
    description:
      'Batch-update asset metadata: label, description, search tags, collection, and known tempo (bpm, beatOffsetSec) so later search_assets and get_beat_grid calls find and use them. It never touches bytes or placements. In a project folder on the Pireel desktop app, label also renames the file and collection is its folder in media/ (moved there, as in Finder); the result lists each file\'s new path.',
    inputSchema: obj({
      items: arr(obj({
        assetId: str(), label: str(), description: str(), tags: arr(str()), collection: str(), bpm: num(), beatOffsetSec: num(),
      }, ['assetId']), { minItems: 1 }),
    }, ['items']),
  },
  prepare_local_asset: {
    description:
      'Prepare one exact selected local or registered remote image for component markup. treatment:person-cutout removes the background around a real person; treatment:subject-cutout lifts out the main subjects of the photo whatever they are (a product, an object, an animal; on a Mac). Both run on this device, trim transparent margins and cache a PNG; use returned url and treatment in a component. Failure returns the original photo with fallback:true and a reason. Identity pixels are preserved. Preparation stays device-local. Restore inaccessible local bytes rather than substituting another image.',
    inputSchema: obj({ assetId: str('Exact local or registered remote image asset id.'), treatment: enumOf(['person-cutout', 'subject-cutout'], 'Optional: a transparent real-person image, or the main subjects of any photo; no image generation.') }, ['assetId']),
  },
  get_icons: {
    description:
      'Fetch inline SVG icons for component markup by name: kind=icon (Lucide, kebab-case) or kind=brand (Simple Icons). Unknown names return the closest matches — pick one or design without an icon; never draw semantic icons by hand or use emoji.',
    inputSchema: obj({ names: arr(str(), { minItems: 1 }), kind: enumOf(['icon', 'brand']) }, ['names']),
  },

  add_clips: {
    description:
      'Place registered assets on the timeline without opening time (existing material is untouched); one call, many clips, one undo step. role picks the lane (omit trackId to reuse or create it): primary is the full-frame story spine, broll the B-roll lane, narration/music/sfx the audio lanes. Refused, and nothing placed: speech already on the spine placed so it plays twice (a cut passage comes back with insert_clips words); the spine\'s recording as B-roll over itself (reframe the spine clip instead); a full-frame B-roll video overlapping another (fix the frames or remove the old clip; only an explicit trackId overwrites that lane). Boxed (PiP) clips and images may sit over other B-roll. A B-roll picture laid over the speaker keeps the speaker in sight: by default the talk is boxed into a corner window and the picture goes to a lane under the talk (pip presenter, laid out as set_clip_framing pip does); pip picks another layout, pip layout none keeps the picture full frame over the speaker, and a box places the picture yourself; get_state shows the result as layout on the picture. Layering is the order of the lanes: a picture on a lane under the talk shows only where the talk is boxed. Timing is startFrame + durationFrames (default: the source remainder) with optional source [inSec,outSec]; for a spoken passage pass words [firstWordId, lastWordId] from get_transcript instead, and never compute the seconds. duplicate[] copies existing graphic clips to a new start.',
    inputSchema: obj({
      clips: arr(obj({
        id: str('Optional new clip id.'), assetId: str('Omit when words is given.'), trackId: str(), role: enumOf(CLIP_ROLES),
        startFrame: FRAME('Start'), durationFrames: int('Initial duration in frames.', 1), source: SOURCE_RANGE, words: WORD_SPAN,
        fit: enumOf(['contain', 'cover'], 'cover (default) fills box with the picture, cut around anchorX/anchorY; contain shows the whole picture, its box shrunk to the picture inside box.'), box: BOX,
        anchorX: num('The point of the source 0–1 kept in view (cover) or where the picture sits inside box (contain).', { min: 0, max: 1 }), anchorY: num('The point of the source 0–1 kept in view (cover) or where the picture sits inside box (contain).', { min: 0, max: 1 }),
        opacity: num('0–1.', { min: 0, max: 1 }), enabled: bool(), linkGroupId: str(),
        volumeDb: num('Initial level; omit for the role default.', { min: -60, max: 20 }), fades: FADES, speed: num('0.25–4.', { min: 0.25, max: 4 }), mute: bool('Video placed as B-roll is silent unless false; the spine and audio clips follow their own level.'),
        pip: PIP,
      })),
      duplicate: arr(obj({ clipId: str('Graphic clip to copy.'), startFrame: FRAME('New start') }, ['clipId'])),
      atFrame: FRAME('Default start for clips that omit startFrame'),
      includeLinked: bool('Default true: linked partners move together.'),
      targetDurationFrames: FRAME('Picture target length when no narration defines it (a silent montage cut to a user spec); ignored while narration is on the timeline'),
    }),
  },
  plan_montage: {
    description:
      'Build the primary picture of a montage by plan: laid to the voice-over on the timeline, or, with none, cut to targetSec. action "outline" returns the beats (the clauses of the narration with timeline seconds; without narration, even slots of about 2.5 s whose cuts may move) and the opening hook for the mode you pass. action "apply" takes picks that cover every beat in order, each {beats [first, last], assetId of a video in the project, source [inSec, outSec] you watched and chose for what it shows, longer than its beats, want}; it measures each range locally, takes its cleanest window, settles every cut in the pause between clauses, and writes the whole primary track at natural speed, ending with the narration (or at targetSec), in one undo step; the current primary picture is replaced. A beat its range cannot hold is reported by index: give it a longer range or other material. Nothing is slowed, stretched or looped to fill time.',
    inputSchema: obj({
      action: enumOf(['outline', 'apply']),
      mode: enumOf(EDIT_MODES, 'The way to cut: what the user asked for, else what the footage you watched calls for.'),
      targetSec: num('Picture length in seconds for a montage with no voice-over; ignored while narration is on the timeline.', { min: 1 }),
      picks: arr(obj({
        beats: arr(int('Beat index from outline.', 0), { minItems: 2, maxItems: 2, description: '[first, last] beat this footage covers.' }),
        assetId: str(),
        source: SOURCE_RANGE,
        want: enumOf(MONTAGE_WANTS, 'What the window should show: a face toward the camera, a profile, a back, nobody, or anything.'),
      }, ['beats', 'assetId', 'source']), { minItems: 1 }),
    }, ['action']),
  },
  insert_clips: {
    description:
      'Insert registered assets and push later material on sync-locked lanes to make room (ripple). Same clip shape as add_clips, including words [firstWordId, lastWordId] to insert a spoken passage by its transcript (it goes on the story spine, captioned, unless role or trackId names another lane). Use add_clips when nothing should shift.',
    inputSchema: obj({
      clips: arr(obj({
        id: str(), assetId: str('Omit when words is given.'), trackId: str(), role: enumOf(CLIP_ROLES),
        startFrame: FRAME('Start'), durationFrames: int('Initial duration in frames.', 1), source: SOURCE_RANGE, words: WORD_SPAN,
        fit: enumOf(['contain', 'cover']), box: BOX, anchorX: num('As add_clips.', { min: 0, max: 1 }), anchorY: num('As add_clips.', { min: 0, max: 1 }),
        opacity: num('', { min: 0, max: 1 }), enabled: bool(), linkGroupId: str(), volumeDb: num('', { min: -60, max: 20 }), fades: FADES, speed: num('', { min: 0.25, max: 4 }), mute: bool('Video placed as B-roll is silent unless false; the spine and audio clips follow their own level.'), pip: PIP,
      }), { minItems: 1 }),
      atFrame: FRAME('Insertion point for clips that omit startFrame'),
      includeLinked: bool(),
    }, ['clips']),
  },
  move_clips: {
    description:
      'Move clips to new start frames and between lanes: trackId names a compatible lane, above / below name a lane to sit next to (a free lane right there is reused, else one is made; startFrame may be left out). What is on top is decided by the order of the lanes: a picture on a lane under the talk shows only where the talk is boxed, and a clip on a lane below a cut-out copy of the talk shows behind its people, so a background goes above the talk, the far half of something circling the speaker below the lane of the cut-out copy, the near half over it. On the story spine a move reorders: the clip lands before the first spine clip starting at or after startFrame and the spine closes up behind it, never leaving a gap or covering another clip; speech, captions and graphics keep their positions. Linked partners move by the same delta unless includeLinked=false. Anchored graphics keep following their anchor; move the anchor clip instead of the graphic when the footage moves.',
    inputSchema: obj({
      items: arr(obj({ clipId: str(), startFrame: FRAME('New start'), trackId: str('Destination track.'), above: str('Lane to sit directly above (picture and graphic clips).'), below: str('Lane to sit directly below (picture and graphic clips).') }, ['clipId']), { minItems: 1 }),
      includeLinked: bool(),
    }, ['items']),
  },
  remove_clips: {
    description:
      'Remove clips of any kind, with their linked partners unless includeLinked=false. Removing a story-spine clip closes the spine — later footage plays earlier — while speech, captions and graphics keep their positions; on other lanes the clip simply disappears and leaves its time in place. To take a span of time out of every lane (speech included) use ripple_delete_ranges; to change what a clip shows without touching its slot use swap_clip_media. To turn captions off use set_captions {on:false}.',
    inputSchema: obj({
      clipIds: ids('Clips to remove.'),
      includeLinked: bool(),
    }, ['clipIds']),
  },
  split_clips: {
    description:
      'Insert cut points without removing or moving anything. Give clipId + atFrame per item; omit clipId to split the story spine at that frame. purpose=framing marks splits made only to change framing so stable-subject guards apply. Batch every point into one call.',
    inputSchema: obj({
      items: arr(obj({ clipId: str(), atFrame: FRAME('Cut point') }, ['atFrame']), { minItems: 1 }),
      purpose: enumOf(['editing', 'framing']),
      includeLinked: bool(),
    }, ['items']),
  },
  ripple_delete_ranges: {
    description:
      'Cut timeline ranges [fromFrame, toFrame) out of the output and close the gaps: later material shifts earlier on sync-locked lanes, overlays and captions re-lay. Ranges may span clips; they must not overlap each other. For spoken passages prefer remove_words (it addresses the transcript, not frames).',
    inputSchema: obj({ ranges: arr(FRAMES_RANGE, { minItems: 1 }) }, ['ranges']),
  },
  set_clip_properties: {
    description:
      `Patch properties on clips in one undo step: source [inSec,outSec] retrims a media clip (its length follows the span), durationFrames resizes graphic and text clips only, speed (0.25–4; the spine ripples by default, other lanes do not), volumeDb (−60…+20, 0 = source level), mute, fades {in,out} in frames, opacity, filter {brightness,contrast,saturate} (1 = untouched; the full grade, LUTs included, is set_clip_color), portrait {blur, smooth, blemish} (desktop app, rendered on this computer; never set unless asked), cutout (only the people of a video clip stay, over whatever lies under it; any other object is select_objects; on a spine clip it makes a cut-out copy on a lane over the talk, an ordinary clip, and what lies on the lanes between the two shows behind the people: a new background there is set_clip_framing pip backdrop), enabled and box (a graphic's box is a deliberate placement: the program then neither moves nor scales it, as place_graphics fit:false). props sets a graphic clip’s declared editable properties as [{key,value}] pairs — the keys, types and current values are listed under component.props in get_state; no regeneration. What each kind takes: ${clipPropertySummary()} A field a kind does not take is refused with the tool that does. Replacing a clip’s media is swap_clip_media; layout and framing are set_clip_framing; timing moves are move_clips.`,
    inputSchema: obj({
      items: arr(CLIP_PROPERTY_ITEM, { minItems: 1 }),
    }, ['items']),
    redirects: CLIP_PROPERTY_REDIRECTS,
  },
  select_objects: {
    description:
      'Cut out chosen things of a video clip, not only people: a product, a cup, a microphone, a pet, a person with what they hold. Pick each by a box or points on the clip\'s own picture (the source frame, before framing) at one timeline frame; the app follows it through the clip on this device, free (about 0.1 s of work per frame per object: a 20 s clip takes about 1 min). Without objects it returns that picture with a 10% grid to read 0–1 coordinates from. objects: one entry per thing, {box} and/or {points} (keep:false marks a spot that is not it). people:true also keeps every person (omitted: unchanged). mode add keeps the earlier choices. A cut-out B-roll clip shows what it keeps over what lies under it; a cut-out spine stands over black in front of every B-roll lane. Returns each object\'s share and box at that frame, lostFrames where the app lost it, and the picture tinted; still tracking when it returns, it gives a jobId to wait on with wait_jobs; the done part already shows and inspect_timeline waits. Verify with inspect_timeline outline; clear with set_clip_properties cutout:false.',
    inputSchema: obj({
      clipId: str('A video clip, spine or B-roll.'),
      frame: FRAME('Inside the clip; default its first frame'),
      objects: arr(obj({
        box: obj({ x: num('', { min: 0, max: 1 }), y: num('', { min: 0, max: 1 }), w: num('', { min: 0, max: 1 }), h: num('', { min: 0, max: 1 }) }, ['x', 'y', 'w', 'h']),
        points: arr(obj({ x: num('', { min: 0, max: 1 }), y: num('', { min: 0, max: 1 }), keep: bool() }, ['x', 'y']), { maxItems: 16 }),
      })),
      people: bool(),
      mode: enumOf(['replace', 'add']),
    }, ['clipId']),
  },
  set_clip_color: {
    description:
      `Grade video and image clips in one undo step; the fields you pass change, the rest of each clip's grade stays. Order on every frame: input (a camera LUT: log footage to Rec.709) → exposure (stops), temperature (+ warmer, − cooler) and tint (+ magenta, − green) in linear light → brightness, contrast, saturate (1 = untouched) → lift, gamma, gain (one number or [r,g,b]; lift 0, gamma 1, gain 1 = untouched) → lut (a look) mixed by lutMix 0–1. Ranges: exposure −4…4, temperature and tint −100…100, brightness and contrast 0.2–3, saturate 0–3, lift −0.5…0.5, gamma 0.25–4, gain 0–2. Camera LUTs: ${CAMERA_LUT_REFS.join(', ')}. Looks: ${LOOK_LUT_REFS.join(', ')}. The project's own LUTs are lut:<id>, listed under luts in get_state (on desktop, import_media adds a .cube file and returns its id). "none" clears input or lut; copyFrom copies another clip's whole grade first; reset clears the grade. matchTo matches this clip to another clip as it looks now (exposure, white balance, contrast, saturation, measured from both pictures; it keeps this clip's camera LUT and takes the other's look) and writes an ordinary grade you can adjust; fields passed with it override the match. Measure before and after with inspect_timeline measure.`,
    inputSchema: obj({
      items: arr(obj({
        clipId: str(),
        copyFrom: str('Clip whose grade this clip takes first.'),
        matchTo: str('Reference clip to match.'),
        reset: bool('Clear the grade first.'),
        exposure: num('Stops.', { min: -4, max: 4 }),
        temperature: num('', { min: -100, max: 100 }),
        tint: num('', { min: -100, max: 100 }),
        brightness: num('', { min: 0.2, max: 3 }),
        contrast: num('', { min: 0.2, max: 3 }),
        saturate: num('', { min: 0, max: 3 }),
        lift: COLOR_TRIPLE,
        gamma: COLOR_TRIPLE,
        gain: COLOR_TRIPLE,
        input: str('Camera LUT ref, or "none".'),
        lut: str('Look LUT ref, or "none".'),
        lutMix: num('', { min: 0, max: 1 }),
      }, ['clipId']), { minItems: 1 }),
    }, ['items']),
  },
  set_clip_effects: {
    description:
      `Set the picture effects of video and image clips in one undo step: each item's effects replace that clip's list ([] clears it). They hold their look over the whole clip, drawn in order after its portrait effects and grade, in the preview, inspect_timeline and the export: bw black and white, vhs VHS tape, crt CRT screen, glitch digital glitch, rgbsplit colour fringes, grain film grain, lightleak drifting light leak, glow on highlights, dreamy soft dreamy look, blur, sharpen, pixelate mosaic, shake handheld camera shake, letterbox 2.39:1 bars inside the picture, vignette. strength 0–1, each effect has its own default; each effect can appear once per clip. On an image clip a moving effect (vhs, crt, glitch, grain, lightleak, shake) holds one still frame. regions, 1–${MAX_PICTURE_EFFECT_REGIONS} boxes {x, y, w, h} (0–1 of the clip's own picture, before framing), limit an effect to those parts with a soft edge, e.g. pixelate over two faces and a number plate; shake and letterbox take none. For part of the footage, split_clips first; an effect at a moment or across a cut is add_transition.`,
    inputSchema: obj({
      items: arr(obj({
        clipId: str(),
        effects: arr(obj({
          id: enumOf(PICTURE_EFFECT_IDS),
          strength: num('', { min: 0, max: 1 }),
          regions: arr(obj({
            x: num('', { min: 0, max: 1 }), y: num('', { min: 0, max: 1 }),
            w: num('', { min: MIN_PICTURE_EFFECT_REGION, max: 1 }), h: num('', { min: MIN_PICTURE_EFFECT_REGION, max: 1 }),
          }, ['x', 'y', 'w', 'h']), { minItems: 1, maxItems: MAX_PICTURE_EFFECT_REGIONS }),
        }, ['id'])),
      }, ['clipId', 'effects']), { minItems: 1 }),
    }, ['items']),
  },
  swap_clip_media: {
    description:
      'Replace what a clip shows or plays without touching its slot: the clip keeps its frames, source range, framing, level, fades, keyframes and links, only the asset behind it changes. Use it to fix a bad take, an upside-down or obstructed picture, or a placeholder — the edit around it stays intact. The replacement must be a registered asset of a compatible kind (video for story-spine clips, video or image for B-roll and graphics, audio for audio clips) that covers the current source range. Removing and re-adding a clip is never needed to change its picture.',
    inputSchema: obj({
      clipId: str('The clip whose media changes.'),
      assetId: str('Replacement asset id from get_state or search_assets.'),
    }, ['clipId', 'assetId']),
  },
  set_clip_framing: {
    description:
      `A video or image clip is a box on the canvas (canvas units 0–1, inside the canvas; omitted = the whole canvas) showing a crop of its source (0–1 of the source; omitted = cut to the box's shape, centred), with corner radius (fraction of the canvas height), always filling its box. Set it with one of: preset (full; zoom pushed in around a point; corner window; half of the canvas), fit cover or contain inside box (default the current one) with anchorX/anchorY, or exactly with box (keeps the crop), crop (null resets it) and radius. With atFrame (timeline) preset, fit, box or crop set the placement key there (set_keyframes), not the whole clip. Graphic and text clips: box {x,y,w,h} in canvas units, a 3×3 anchor, or scale. zoom writes the placement keys of a push-in: punch (eases in fast, holds), instant (cuts in), slow-push (eases across the span), in-out (returns by the end), none removes the keys; atFrame (timeline; default the clip start), durationFrames (default to its end), scale, and anchorX/anchorY (the point that stays still). pip lays a B-roll picture out with the speaker: inset (picture in a corner window), presenter (speaker in a corner window, picture full frame under the talk), split / split-bottom (picture in the top/left or bottom/right half, speaker in the other), dim (picture over the darkened speaker), backdrop (picture as a new background, the speaker cut out in front), none (full frame); position and size place the window. inset, split, split-bottom and dim give the picture its own window, dropping keys that move its box. A layout splits the spine at the picture's edges and frames that piece. Layering is the lanes' order: a picture under the talk shows only where the talk is boxed. Several graphic clips in one arrangement: apply_layout.`,
    inputSchema: obj({
      items: arr(obj({
        clipId: str(),
        preset: FRAMING_PRESET,
        fit: enumOf(['cover', 'contain'], 'Fill the box (cover) or show the whole source in it (contain).'),
        anchorX: num('With fit: the point of the source (0–1) kept in view.', { min: 0, max: 1 }), anchorY: num('With fit: the point of the source (0–1) kept in view.', { min: 0, max: 1 }),
        box: BOX, crop: { anyOf: [SOURCE_RECT, { type: 'null' }], description: 'The part of the source shown in the box; null shows the whole source cut to the box.' },
        radius: { anyOf: [num('Corner rounding as a fraction of the canvas height (0 = square).', { min: 0, max: 0.5 }), { type: 'null' }] },
        atFrame: FRAME('With preset, fit, box or crop: the placement key at this frame of the clip'),
        scale: num('Graphics: multiply box size.'), anchor: enumOf(PLACE_ANCHORS),
        pip: PIP,
        zoom: obj({
          preset: enumOf(ZOOM_PRESET_IDS), atFrame: FRAME('Timeline frame inside the clip where the move starts'),
          durationFrames: int('How long the move runs or holds; omit to reach the clip end.', 1),
          scale: num('Magnification on top of the framing.', { min: CAMERA_MOVE_SCALE_MIN, max: CAMERA_MOVE_SCALE_MAX }),
          anchorX: num('Layer point 0–1 that stays still.', { min: 0, max: 1 }), anchorY: num('Layer point 0–1 that stays still.', { min: 0, max: 1 }),
        }, ['preset']),
      }, ['clipId']), { minItems: 1 }),
    }, ['items']),
  },
  apply_layout: {
    description:
      'Arrange 1–4 graphic clips with the footage into one named layout — picture-in-picture, split-left-right, split-top-bottom or grid — in one step; the engine computes every box. videoPosition says where the footage sits in a split. Use it instead of hand-placing boxes and screenshot-checking alignment.',
    inputSchema: obj({
      layout: enumOf(['picture-in-picture', 'split-left-right', 'split-top-bottom', 'grid']),
      blockIds: ids('Graphic clips to arrange.'),
      shotId: str('Footage clip to compose with; default the clip under the first graphic.'),
      videoPosition: enumOf(['left', 'right', 'top', 'bottom']),
    }, ['layout', 'blockIds']),
  },
  set_keyframes: {
    description:
      'Replace or clear one keyframe track of a video or image clip (an empty list clears it). placement (story spine and B-roll): keys at a clip-relative frame (or atSec), each with box {x,y,w,h} in canvas units, crop {x,y,w,h} of the source (0–1), or both, and ease (linear default, in, out, in-out, hold) for the way to the next key. Before the first key and after the last the picture holds that key; box and crop each move between the keys that carry them, what no key carries stays as set_clip_framing set it. A zoom (set_clip_framing zoom) is written as placement keys. opacity (B-roll): keys {frame or atSec, value 0–1}. follow ties the box to a moving point of the footage: it keeps the clip\'s size and moves its box so its centre (plus offset) sits on the point wherever that footage plays under it; it is written by the desktop app\'s read_body follow; property follow without follow removes it. Graphic components, titles, captions and audio clips are animated through their component.',
    inputSchema: obj({
      clipId: str(), property: enumOf(['placement', 'opacity', 'follow']),
      keyframes: arr(obj({
        frame: num('Clip-relative frame.', { min: 0 }), atSec: num('Clip-relative seconds (instead of frame).', { min: 0 }),
        box: BOX, crop: SOURCE_RECT, ease: enumOf(['linear', 'in', 'out', 'in-out', 'hold']),
        value: num('Opacity 0–1.', { min: 0, max: 1 }),
      })),
      follow: obj({
        assetId: str('The footage asset the point is in.'), point: str('What is followed, e.g. right_index_tip.'),
        track: arr(num(), { description: 'Flat [sourceSec, x, y, …] rows in time order, x and y 0–1 of the footage picture.' }),
        offset: obj({ x: num(), y: num() }, ['x', 'y']),
      }, ['assetId', 'track']),
    }, ['clipId', 'property']),
  },
  manage_tracks: {
    description:
      `Create, update, reorder or remove one typed track. type is one of ${TRACK_TYPES.join(' / ')}; role (${TRACK_ROLES.join(' / ')}) decides which lane add_clips uses and how the mix treats it; order is the stacking order (larger renders above), the talk's own lane included: a lane with a smaller order than the talk is drawn under it and shows only where the talk is boxed. Captions always stay on top. syncLocked=true makes ripple edits move this track. Removing a track removes its clips. Prefer add_clips with a role: it creates the lane together with real content. Never pre-create an empty music lane for a proposal, pending generation or an unselected track; remove abandoned empty lanes before finishing.`,
    inputSchema: obj({
      action: enumOf(['create', 'update', 'move', 'remove']),
      trackId: str(), toIndex: int('move: destination index; this orders sound lanes, picture lanes are layered by order.'),
      type: enumOf(TRACK_TYPES), role: enumOf(TRACK_ROLES), name: str(),
      muted: bool(), hidden: bool(), locked: bool(), syncLocked: bool(), order: num('Stacking order.'),
    }, ['action']),
  },
  manage_clip_links: {
    description:
      'link joins clips into one editing group so moves, trims and removals apply together; unlink separates them; sync aligns clips to a reference by matching clip-local marker times (a clap, a word) and links the result unless link=false. Use sync for camera + external audio.',
    inputSchema: obj({
      action: enumOf(['link', 'unlink', 'sync']),
      clipIds: arr(str(), { description: 'link / unlink.' }), groupId: str(),
      referenceClipId: str('sync: the reference clip.'), referenceMarkerSec: num('sync: clip-local marker in the reference (default 0).'),
      targets: arr(obj({ clipId: str(), markerSec: num('Clip-local marker time.') }, ['clipId', 'markerSec']), { description: 'sync: clips to align.' }),
      link: bool('sync: link the aligned group (default true).'),
    }, ['action']),
  },
  add_transition: {
    description:
      `Place, restyle or remove a transition on the transition lane. Transitions are placed by time and need no cut: one that spans a story-spine cut hands the footage over there; elsewhere the effect plays on the running picture. atFrame adds one there (queued right after any transition already at that frame; ${DEFAULT_TRANSITION_SEC}s by default, at most ${MAX_TRANSITION_SEC}s, shortened to the room before the next one). id (from get_state transitions) changes that transition — effect, direction, atFrame to move it, durationFrames — and effect none removes it. effect is one of ${TRANSITION_EFFECT_IDS.join(' / ')}; direction applies to ${[...DIRECTIONAL_TRANSITIONS].join(' / ')}. Transitions never overlap.`,
    inputSchema: obj({
      atFrame: FRAME('Where to add it, or where to move the one named by id'),
      id: str('A transition from get_state transitions, to change or remove.'),
      effect: enumOf(TRANSITION_EFFECT_IDS),
      direction: enumOf(['up', 'down', 'left', 'right']),
      durationFrames: int('Transition length in frames.', 1),
    }),
  },
  set_canvas: {
    description:
      'Change the output canvas. preset source matches the first placed video (the default), or choose portrait 9:16, landscape 16:9, square 1:1, or exact width×height (240–7680). Normalized boxes are preserved; after a ratio change one look at a busy frame is enough.',
    inputSchema: obj({
      preset: currentOf(['source', 'auto', 'follow-source', 'portrait', 'vertical', '9:16', 'landscape', 'horizontal', '16:9', 'square', '1:1'], ['source', 'portrait', 'landscape', 'square']),
      width: num('', { min: 240, max: 7680 }), height: num('', { min: 240, max: 7680 }),
    }),
  },

  rough_cut: {
    description:
      `${CHARGE_MARKER} for transcription and the repeat check. A first pass over a raw talking-head recording in one call: transcribe; trim pauses at the brand's pacing; clean up the speech (cut repeated takes, false starts and filler sounds; mask sensitive words with a beep and ** in captions); captions in the brand's caption style; voice denoise; the brand's logo and loudness. Without steps it runs what the project's editing skills and brand switch on; steps runs exactly those (["cleanup"] cleans the speech again; ["loudness"] brings the mix to the brand's level, or -16 LUFS without a brand). The receipt gives each step's result, the repeats left in because they were unclear, and the steps that failed or were stopped: call again with the pending steps to finish them. Each step can also be done with the other tools (remove_words, remove_silence, set_captions, denoise_audio).`,
    inputSchema: obj({
      steps: arr(enumOf(['transcribe', 'pauses', 'cleanup', 'captions', 'denoise', 'logo', 'loudness']), { description: 'Run only these steps.' }),
      pauses: enumOf(['tight', 'moderate', 'natural'], "Pause trimming: tight keeps ~0.1s of air, moderate ~0.15s, natural cuts only long pauses. Default: the brand's habit, else moderate."),
    }),
  },
  save_edit_plan: {
    description: 'Save the direction of a video you are directing and its source-anchored passages without editing the timeline; the receipt returns where each passage plays on the timeline now. Optional when you direct a whole video: save a plan when a direction should survive a long edit or an interruption, revise it when the direction changes.',
    inputSchema: obj({
      direction: str('Concise, content-specific whole-video direction in the creator’s language: opening, progression, pace and ending.'),
      brandTreatment: str('For a branded project, describe how its style drives this video’s editorial and visual decisions. Adapt to the footage, do not merely repeat the brand name.'),
      beats: arr(obj({ id: str('Stable beat id; preserve when revising.'), assetId: str('Actual speech source asset from get_transcript.'), sourceInSec: num('Source start, not timeline time.', { min: 0 }), sourceOutSec: num('Source end.', { min: 0 }), quote: str('One unbroken excerpt of this passage (rows may be joined), as transcribed or as it plays now.'), direction: str('Concrete treatment in natural language: everything viewers see and hear in this passage, each on the words it lands on, with when it leaves; how each picture is treated; what to preserve or change, and any assets to source/generate. Quiet speaker-led passages are valid.') }, ['id', 'assetId', 'sourceInSec', 'sourceOutSec', 'quote', 'direction']), { minItems: 1, maxItems: 80 }),
    }),
  },
  finish_edit: {
    description: 'Check a whole-video edit and record its outcome on the creator\'s task card, without modifying the video. The editor looks for faults a viewer would see (speech playing twice, the recording laid over itself, a graphic doubled or unstyled, an empty music lane, a rough cut left with pending steps) and refuses while any remain, naming them all. With a cover enabled and none made yet it makes the cover first. What each switched-on capability and each planned passage got is read from the timeline: send features only for a capability you left out or could not complete, with the reason (blocked keeps the edit unfinished for the creator to continue). When your turn ends without this call, the editor runs the same check itself.',
    inputSchema: obj({
      cover: { ...obj({ status: enumOf(['generated', 'blocked', 'skipped']), reason: str('Actual cover outcome in the creator’s language. skipped only when the user explicitly excludes covers.'), jobId: str('Not used after generate_cover.'), assetId: str('Not used after generate_cover.') }, ['status', 'reason']), description: 'Usually omit: completion reads the cover scene. Give it only to report skipped (the user explicitly excluded a cover) or blocked (with the reason it cannot run).' },
      beats: arr(obj({ beatId: str('Saved plan beat id.'), status: enumOf(['applied', 'kept', 'changed', 'blocked'], 'applied: something was added, reframed, restored, cut or given caption emphasis at the passage; kept: the passage stays as it was, on purpose; changed: the decision changed (say to what); blocked: it could not be done.'), result: str('What viewers now see; explain adaptations or blockers. Use the creator’s language.') }, ['beatId', 'status', 'result'])),
      brandApplication: str('Optional: the concrete typography, visual treatment and pacing choices that carry the brand into this video.'),
      features: arr(obj({ feature: enumOf(['graphics', 'b-roll', 'sound', 'zoom', 'transitions']), status: enumOf(['applied', 'not_needed', 'blocked'], 'not_needed: left out on purpose; blocked: could not be completed.'), reason: str('Why, in the creator’s language.') }, ['feature', 'status', 'reason'])),
    }),
  },
  remove_silence: {
    description:
      'Remove dead air from the narration by analysing the actual audio — no transcript needed, so run it first when tightening pacing. rough_cut already trims pauses: after it, run this only for tighter pacing than it left. minimumPauseSec (0.25–3, default 0.4) is the shortest pause treated as dead air; speechPaddingSec (0–0.5, default 0.15) stays on each edge next to speech. The quiet at a clip edge you chose inside the recording stays (it is that cut’s breath); to tighten it, retrim the clip. Overlays, captions and later material re-lay.',
    inputSchema: obj({
      minimumPauseSec: num('', { min: 0.25, max: 3 }),
      speechPaddingSec: num('', { min: 0, max: 0.5 }),
      assetId: str('Which narration video on the story track; default: the first.'),
    }),
  },
  remove_words: {
    description:
      'Cut spoken content by the transcript, in one call for all cuts. ranges are source-second spans from get_transcript segments (whole ideas, retakes, dead passages); wordIds are stable ids from get_transcript words for exact words. keepGapSec leaves that much breathing room at each seam (default 0.35). The tool converts to the timeline, cuts the footage, re-lays overlays and captions. Word ids and positions shift afterwards — re-read get_transcript before another cut. Never place spoken content by frames; this is the editing surface for speech.',
    inputSchema: obj({
      ranges: arr(SOURCE_RANGE, { description: 'Source-second spans to remove.' }),
      assetId: str('Transcript the ranges belong to. Default: the story spine, else the lane that speaks most (narration audio). wordIds carry their own asset.'),
      wordIds: arr(str(), { description: 'Exact words to remove.' }),
      keepGapSec: num('Breathing room kept at each seam.', { min: 0, max: 2 }),
    }),
  },
  mask_words: {
    description:
      "Mask exact spoken words without cutting them. wordIds are stable ids from get_transcript words. audio replaces the words' sound with a censor beep (default — what 消音 / bleep means here) or silence (only when asked for silence); caption swaps their caption text (default '**') while the transcript and timing stay the spoken words. 'original' restores either side. For words the user wants bleeped or starred out — the platform keeps no word list, the user (or you, when asked) decides which words. Use remove_words to cut words out instead.",
    inputSchema: obj({
      wordIds: ids('Exact words to mask.'),
      audio: enumOf(['beep', 'mute', 'original'], "Replace the sound with a beep tone (default) or silence; 'original' restores it."),
      caption: str("Caption text shown instead of the words, or 'original' to show the spoken words again."),
    }, ['wordIds']),
  },
  denoise_audio: {
    description:
      'Bake a speech-denoise pass on the story spine\'s own recording (on-device model; runs in the background): one pass for the whole output, not per clip, and not for a narration on an audio lane (generated speech or imported audio). It keeps speech and also thins music and ambience in that recording. strength is the dry/wet blend 0–1 (default 0.6); lower it if the voice sounds thin. off=true removes the pass. Re-tuning is fast — the inference is cached per source.',
    inputSchema: obj({ strength: num('', { min: 0, max: 1 }), off: bool() }),
  },

  compose_component: {
    description:
      'Get the generation contract {system, prompt, target} for one Motion Graphic component, assembled from the live output: the real box, the backdrop under it, the creator\'s brand graphics (when they have a brand) and the spoken beats in its window. Decide atFrame, durationFrames, placement and backdrop first; pass clipId to rewrite an existing component (its timing and box are supplied). Generate the response yourself with your own model, then submit it with apply_component. No credits are charged here. ' + MG_RUNTIME_CAPABILITIES,
    inputSchema: obj({
      instruction: str('What the component must communicate, in one concrete sentence.'),
      clipId: str('Existing graphic clip to rewrite.'),
      atFrame: FRAME('New component start'), durationFrames: int('New component duration in frames.', 1),
      placement: PLACEMENT_PCT, backdrop: str('What sits under the box and which zones must stay clear.'),
      format: enumOf(['html', 'kit'], 'kit = a registered library component with JSON props — prefer it when one fits and the creator has no brand graphics; html = bespoke markup (no fitting component, or the brand\'s graphics should shape the look).'),
      fontFamily: str('Optional display face for the component: any id from search_assets kind font (user:, web:, google:, local:). The brief then defines var(--font-display); copy the same value to apply_component.'),
    }, ['instruction']),
  },
  set_look: {
    description:
      'Write this output\'s look: its visual system and the few parametric pieces every graphic of the video is an instance of; instances keep their props and re-render. css is a plain stylesheet applied inside pieces only (:root means the look). A piece source is a function expression `function (props, ctx) { return { html, animate(tl, el, ctx) { … } }; }`: html is the markup, animate builds GSAP motion on the paused timeline tl (0 = instance start), el is the piece host, ctx = { width, height (px of the box), duration, words }. Every frame depends on time only: no timers, clock or randomness; no network, storage, scripts, iframes, video or canvas; no external stylesheets or @font-face. fonts define var(--font-display) and var(--font-body) inside pieces (body is the default type) and ship with the export; never write a font-family name literally. propsSchema declares what can be edited without regenerating. Every word a graphic shows comes from its props: a text prop always appears in the markup, an empty one renders nothing (a default applies only when absent), and this video\'s wording is never written into the source. Each piece is test-rendered before the look is accepted; placed instances whose text the change leaves cut off at the edge of their box are listed (textCutOff). Once a look exists, a call updates it: sent pieces replace those ids, the others stay, css, fonts and notes keep their values unless sent, removePieces drops pieces. A rejection lists exact issues; send only the pieces (or css) that fix them.',
    inputSchema: obj({
      look: obj({
        css: str('The whole stylesheet. Required for the first look; later calls send it only to change it, and then complete: css replaces the previous stylesheet (pieces merge by id, css does not), so a partial one is refused when it drops rules the pieces use.'),
        pieces: arr(obj({
          id: str('Lowercase words joined by hyphens, e.g. item-card.'),
          label: str('Name shown to people.'),
          source: str('The piece function expression.'),
          propsSchema: str('JSON object string: JSON Schema properties of its props — what the creator edits in the inspector without regenerating. Per property: type (string, number, integer, boolean), enum, format (color, font), minimum and maximum (a slider), title (the label, in the creator\'s language), default. A list is an array of objects whose scalar fields are among ' + COMPONENT_ROW_FIELDS.join(', ') + '.'),
        }, ['id', 'source']), { minItems: 1, maxItems: 12 }),
        notes: str('Your statement of the system: what colours mean, where graphics live, how things move.'),
        fonts: obj({
          display: str('Headline face: any id from search_assets kind font.'),
          body: str('Face for the rest of the type, same ids.'),
        }),
        removePieces: arr(str('A piece id.'), { description: 'Pieces of the current look to drop.' }),
      }, []),
    }, ['look']),
  },
  place_graphics: {
    description:
      'Place instances of the look\'s pieces on the graphics tracks: each item is a piece, its props, a box in canvas units (0–1; omit for the full frame) and the spoken words it lands on. on names those words as set_captions highlights does (index = the get_transcript row, text = the exact word(s) copied from it); the program finds where they play now: the instance starts on the first, lasts through the last plus a short hold (or durationFrames), stays tied to them, and the piece gets their times as ctx.words. Transcript rows are source seconds, not timeline frames once the recording is cut: never turn them into startFrame. startFrame with durationFrames is only for a moment nobody speaks (a title before the first word, a card over music). Each instance is then measured as rendered and fitted unless fit is false: text under the readable size is enlarged, an instance over the speaker\'s face or the captions moves to the nearest free area (shrinking a little only when nothing else fits), a box its content spills out of is widened. The receipt lists each instance (placed: clipId, frames, on), what fitting changed or could not fix (fitted), text a viewer would see cut off at the edge of its box (textCutOff), text under 4.5:1 contrast with what is behind it (lowContrast), and a still of each at its settled moment on the real picture. Change words, place or time later with set_clip_properties (props, box) and move_clips; no regeneration.',
    inputSchema: obj({
      items: arr(obj({
        pieceId: str('A piece of the current look.'),
        props: arr(obj({ key: str('Prop name from the piece\'s propsSchema.'), value: PROPERTY_VALUE }, ['key', 'value']), { description: 'The piece\'s props.' }),
        box: obj({ x: num('Left, 0–1.'), y: num('Top, 0–1.'), w: num('Width, 0–1.'), h: num('Height, 0–1.') }),
        on: obj({ index: int('Transcript row from get_transcript.', 0), text: str('The exact word(s) copied from that row.'), assetId: str('Transcribed source; default the narration.') }, ['index', 'text']),
        startFrame: FRAME('Instance start, only without on'),
        durationFrames: int('Length in frames. With on it may be left out: through the last word plus a hold.', 1),
        anchor: obj({ assetId: str('Transcribed source.'), segmentIndex: int('Transcript row.', 0), wordIndex: int('Word in the row.', 0), offsetFrames: int('Frames after the word.') }),
        words: arr(obj({ text: str(), start: num('Seconds from the instance start.'), end: num('Seconds from the instance start.') }), { description: 'Spoken words the piece lands on; filled from on when left out.' }),
        label: str('Name shown on the timeline.'),
        id: str('Optional id to mint.'),
        fit: bool('false keeps this instance exactly where and as large as you placed it, for a deliberate layout such as a full-width panel: the program then neither enlarges its text nor moves or shrinks it off the face or the captions, now or when the look changes. Default true.'),
      }, ['pieceId']), { minItems: 1 }),
    }, ['items']),
  },
  set_confirm_list: {
    description:
      'Hand the creator what they must confirm before publishing: facts you could not verify (unclear speech, names you inferred, claims, sources — kind fact), and any music or voice you propose (kind music / voice; the creator confirms or swaps them before they are used). Never design choices. Replaces the list; items the creator already answered keep their answer. An empty list clears it.',
    inputSchema: obj({
      items: arr(obj({
        kind: enumOf(['fact', 'music', 'voice']),
        text: str('What to confirm, in the creator\'s language.'),
        ref: str('Where it comes from: a clip id, a transcript row, a source.'),
        id: str('Stable id, to keep an answer across rewrites.'),
      }, ['text'])),
    }, ['items']),
  },
  apply_component: {
    description:
      `Validate and place the component you generated from compose_component: pass raw (your full generated text) with the target clipId, atFrame, durationFrames and placement copied unchanged. Lint rejections list exact issues — fix only those and re-apply with the same clipId. A placed component comes back with one image of its settled frame (receipt settledFrame) on the real picture. A rejection for <script>, an external library, canvas/WebGL, an iframe or embedded video is not fixable by retrying — the runtime is closed (see compose_component); rebuild that visual in markup, CSS and SVG. ${MG_BAKE_ROUTE} Here that means import_media, then add_clips with role broll and the component's box.`,
    inputSchema: obj({
      raw: str('Your full generated text in the contract compose_component returned.'),
      clipId: str('Target from compose_component, or the graphic clip to edit.'),
      atFrame: FRAME('Start'), durationFrames: int('Duration in frames.', 1),
      placement: PLACEMENT_PCT, label: str('Short timeline label.'),
      fontFamily: str('The fontFamily passed to compose_component, copied unchanged; it binds var(--font-display) on the placed component.'),
    }),
  },
  set_texts: {
    description:
      `Add or update native display-text components in one call: items without id are added (text + startFrame required), items with id update that clip. preset (${TEXT_PRESET_IDS.join(' / ')}) chooses the typography, animation (${TEXT_ANIMATION_IDS.join(' / ')}) the entrance; omit both for the preset default. placement is a percent box; color/accentColor/fontSize (24–180)/fontWeight/fontFamily/align are optional overrides. Simple hooks, labels and CTAs belong here, not in a bespoke component.`,
    inputSchema: obj({
      items: arr(obj({
        id: str('Text clip to update; an unknown id with text and startFrame creates the text under that id.'), text: str(),
        startFrame: FRAME('Start'), durationFrames: int('Duration in frames.', 1), trackId: str(),
        preset: enumOf(TEXT_PRESET_IDS), animation: enumOf(TEXT_ANIMATION_IDS),
        color: str('#RGB / #RRGGBB'), accentColor: str('#RGB / #RRGGBB'), fontSize: num('', { min: 24, max: 180 }), fontWeight: num('', { min: 300, max: 950 }),
        fontFamily: str('preset (the preset’s own face) | sans | serif | mono | web:<library id from get_state.fonts> | google:<Family> | user:<id> | local:<installed family>, ids from search_assets kind font.'), align: enumOf(['left', 'center', 'right']),
        placement: PLACEMENT_PCT,
      }), { minItems: 1 }),
    }, ['items']),
  },
  set_captions: {
    description:
      `Drive the managed subtitle layer as one object; get_state captions.style reads it back. Cues re-derive after every cut — never edit them individually. preset (the look) and animation (the motion) are independent. Highlights color the words named (a brand's caption emphasis may set its own) and stay colored while their caption shows. relayout regenerates cue boundaries after a canvas change (a size, font or look change re-lays them itself). template replaces the preset with a caption template you write, run for every cue the way a look piece is: \`function (props, ctx) { return { html, animate(tl, el, ctx), frame(t, el, ctx) }; }\`. ctx = { words: [{ text, start, end, line, space, emphasis, color }] (seconds from the cue start; emphasis marks highlighted words), text, lines, sub (the translation line), duration, index and count (the cue's place in the captions), fontSize (px; 1em is the size the creator sets with scale), width, height (px of the caption box), canvas }. animate builds GSAP motion on the paused timeline (0 = cue start); frame runs on every rendered time t with ctx.active = the word being spoken (-1 before the first). The closed runtime of set_look: every frame depends on time only, no timers, clock, randomness, network, scripts or canvas. Every word comes from ctx: this video's wording never goes into the source. Cues still re-derive after every cut and the template redraws them. The template is test-rendered before it is accepted. A call with the current template's id revises it (fields sent replace, the rest stay); preset goes back to the presets; manage_caption_templates keeps a template for the creator's other projects.`,
    inputSchema: obj({
      on: bool('Turn the layer on or off.'),
      template: obj({
        id: str('Lowercase words joined by hyphens, e.g. pop-box.'),
        label: str('Name shown to the creator.'),
        source: str('The template function expression.'),
        css: str('Plain stylesheet scoped to the template (:root means the template host); complete when sent.'),
        propsSchema: str('JSON object string: JSON Schema properties the creator edits in the inspector, scalars only (string, number, integer, boolean), with enum, format (color, font), minimum/maximum (a slider), title (in the creator\'s language) and default.'),
        fonts: obj({ display: str('Any id from search_assets kind font.'), body: str('Same ids; default the caption font.') }),
        layout: enumOf(['anchor', 'frame'], 'anchor (default): el is the caption box at the caption position, bottom-centred, as wide as the caption width; frame: el covers the whole picture.'),
      }),
      templateProps: arr(obj({ key: str('A prop the template declares.'), value: PROPERTY_SCALAR }, ['key', 'value']), { minItems: 1, description: 'Values for the template\'s props, as the creator would set them in the inspector.' }),
      preset: currentOf(CAPTION_PRESET_IDS, CAPTION_CURRENT_PRESET_IDS, `Look: ${CAPTION_LOOKS}.`), animation: enumOf(CAPTION_ANIMATION_IDS, `Motion: ${CAPTION_MOTIONS}.`), highlightColor: str('#RRGGBB for the words the animation emphasizes (karaoke, marker, underline, pulse, bounce, glow); "animation" restores its own color.'), yPct: num('Baseline % from the top.', { min: 0, max: 100 }), scale: num('', { min: 0.5, max: 2 }),
      font: str('sans | serif | mono | web:<library id from get_state.fonts> or its display name (web:lxgw-wenkai or 霞鹜文楷) | google:<Family> | user:<id> (the creator\'s own) | local:<family>, ids from search_assets kind font; "preset" restores the preset\'s own font.'),
      highlights: obj({ items: arr(obj({ index: num('Transcript row.', { min: 0 }), text: str('Exact word(s) copied from that row.') }, ['index', 'text'])), color: str('"style" (default) follows highlightColor | #RRGGBB fixes it | "off" clears those words.'), clear: bool('Clear every highlight; with items, replace them.'), assetId: str('Transcript owner; default the caption source.') }),
      script: str('The caption copy, one line per caption, for picture without spoken transcript. Over a voice-over lane the lines follow the narration: timed by the speech timing it already has (generated speech carries it), else by character share across the clip. Without one they are timed across the placed picture by character share and become the transcript truth of those clips.'),
      source: obj({ trackId: str(), clipId: str(), assetId: str('A placed, transcribed asset; resolved to the clip or track that plays it.') }, [], 'Transcript the captions follow; omit for auto.'),
      clipId: str('corrections / translations: an inserted clip’s transcript instead of the main narration.'),
      corrections: arr(obj({ index: int('Transcript row.'), text: str('Complete corrected sentence.') }, ['index', 'text']), { description: 'Fix caption wording by row; the spoken audio is untouched.' }),
      translations: obj({
        lang: str('Target language name; also selects the second caption line’s language.'),
        assetId: str('Transcribed source to write. Default: the story spine, or the inserted clip named by clipId.'),
        items: arr(obj({
          index: int('Transcript row.'),
          text: str('Translation; empty removes.'),
          w0: int('With w1: first word of one cue, for a per-cue line that overrides the row’s translation.'),
          w1: int('With w0: last word of that cue.'),
        }, ['index', 'text'])),
        clear: bool('Remove every translation and the second line.'),
      }, [], 'A second line per row.'),
      relayout: bool(),
    }),
  },
  manage_caption_templates: {
    description:
      'The creator\'s library of caption templates, shared by all their projects. list: the saved templates (id, label, props) and the one this project uses. save: keep this project\'s caption template, with its current prop values as the saved defaults (label names it; saving again under the same id updates it). apply: use a saved template for this project\'s captions; set_captions then revises or tweaks it like one you wrote. delete: remove one from the library; projects using it keep their copy.',
    inputSchema: obj({
      action: enumOf(['list', 'save', 'apply', 'delete']),
      id: str('apply, delete: a saved template id from list.'),
      label: str('save: the name the creator sees.'),
    }, ['action']),
  },
  read_brand: {
    description:
      'The brand snapshot explicitly selected for this project, with its reusable style guidance, editing preferences, fixed caption and logo settings. Read it once before building or reworking a whole video; apply it where the current request leaves a choice open. Enabled capabilities are optional when useful, not quotas. The latest explicit user instruction wins. Returns no_brand when this project has no brand; it never adopts an account default',
    inputSchema: obj({}, []),
  },

  list_models: {
    description:
      'What each generator accepts and costs: the enabled image and video models (stable ids, the default, sizes, qualities, durations, resolutions, reference limits) and, for kind audio, music, Foley, each speech model, custom voices and speech recognition, each with its price in credits. Read it before quoting a generation or passing a non-default modelId; omit modelId to use the default.',
    inputSchema: obj({ kind: enumOf(['image', 'video', 'audio', 'all']) }),
  },
  generate_image: {
    description:
      `${CHARGE_MARKER} Start one image generation and return its job id. ${JOB_RUNS} place (Studio) also puts it on the timeline then. prompt is a production-ready visual brief (subject, action, environment, camera, light, composition, exclusions); referenceImages carry identity or product constraints. sourceFrame captures a clean image from a project video for identity/reference, in a Studio project. Cover outputs stay in generation history and the project library, separate from the video timeline.`,
    inputSchema: obj({
      purpose: enumOf(['cover', 'illustration'], 'cover creates a separate brand-cover delivery; do not place it as B-roll.'),
      sourceFrame: obj({ assetId: str('Actual project video source; preserves this video’s speaker, never the reference creator.'), sourceSec: num('Source seconds of the chosen expressive frame. Decoded and uploaded without a model call.', { min: 0 }) }, ['assetId', 'sourceSec']),
      prompt: str(), modelId: str('From list_models; omit for the default.'),
      size: str('A size or aspect ratio list_models gives for the model, e.g. 1440x2560 or 9:16.'), quality: str('Model-specific tier.'),
      transparentBackground: bool('A PNG with a see-through background, for stickers, logos and graphics laid over the video; only models whose list_models entry has transparentBackground.'),
      animation: obj({
        frames: num('8, 16, 24 or 32 (default 8); another count is rounded up. The price rises with every 8 frames.', { min: 2, max: 64 }),
        frameMs: num('How long each frame shows, in milliseconds (default 200).', { min: 20, max: 2000 }),
      }, [], 'Makes a looping animated GIF instead of a still; GPT Image 2.6 (modelId gpt-image-2-6) only. Describe the motion and how it loops in the prompt. size is the shape of each frame: 1:1, 16:9 or 9:16. Cannot be combined with transparentBackground.'),
      referenceImages: arr(str('An asset id from get_state, a URL, or in the desktop app a file path. Pass it straight through — generation resolves it; no inspect_media first.'), { maxItems: 16 }),
      place: JOB_PLACE, idempotencyKey: IDEMPOTENCY_KEY,
    }, ['prompt']),
  },
  generate_video: {
    description:
      `${CHARGE_MARKER} Start one video generation (a few seconds long, minutes to make; list_models gives each model’s lengths, shapes and what it takes) and return its job id. ${JOB_RUNS} place (Studio) also puts it on the timeline then. prompt names camera movement, subject action and sound; aspectRatio and resolution are explicit user overrides only (default: follow the canvas). Reference images/videos/audios carry consistency. firstFrame and lastFrame are the pictures the take opens and closes on: take them from the timeline around the spot it will sit in and it joins the footage on both sides. lastFrame needs firstFrame, and frames do not go with references. video with task edit or extend changes or continues an existing video instead (models whose list_models entry has edit or extend; no frames or reference videos then); the result is a new asset and the original stays. The take is as long as the model makes it (list_models durations), not as long as what it stands in for: after it lands, insert it or trim it to the spot.`,
    inputSchema: obj({
      prompt: str(), modelId: str(), durationSec: num('Within the model’s own range from list_models; the nearest length it makes is used.', { min: 2, max: 45 }),
      aspectRatio: enumOf(['9:16', '16:9', '1:1', '4:3', '3:4', '21:9'], 'One the model lists in list_models.'), resolution: enumOf(['480p', '720p', '1080p']),
      sound: bool('Whether the clip has its own sound. Only for a model whose list_models entry says sound is optional; leave it out for the model’s default.'),
      referenceImages: arr(str('An asset id from get_state, a URL, or in the desktop app a file path. Pass it straight through — generation resolves it; no inspect_media first.'), { maxItems: 9 }), referenceVideos: arr(str(), { maxItems: 3 }), referenceAudios: arr(str(), { maxItems: 3 }),
      firstFrame: EDGE_FRAME('The picture the take opens on.'), lastFrame: EDGE_FRAME('The picture the take closes on.'),
      video: obj({
        assetId: str('A video of this project.'), range: arr(num('Source seconds.', { min: 0 }), { minItems: 2, maxItems: 2, description: '[inSec, outSec] of the asset; omit for all of it.' }),
        clipId: str('A clip on the timeline: the span of its source that plays there.'), url: str('A video URL.'),
      }, [], 'The existing video to change or extend (task). Only that span is sent and billed; it must fit the model\'s list_models edit/extend sourceSec.'),
      task: enumOf(['edit', 'extend'], 'With video: edit changes the video as the prompt says (same shape and length, the original stays as it is); extend makes new footage that continues it.'),
      extend: enumOf(['after', 'before', 'both'], 'extend: after its end, before its start, or both. after/before give only the new footage (durationSec is its length): place it next to the original. both gives the whole video, the original span included (durationSec is the whole length).'),
      place: JOB_PLACE, idempotencyKey: IDEMPOTENCY_KEY,
    }, ['prompt']),
  },
  generate_audio: {
    description:
      `${CHARGE_MARKER} Generate one music track from text and return it registered-ready: an instrumental bed, 30–300 s, prompt = genre/instrumentation + energy + role under the picture + constraints. Then register_media and add_clips with role music. Search official assets first; an agent that can generate audio itself does so and imports the file instead. Sound effects are not generated here: take one from the official sound library (search_assets), or make it with code. Picture-synchronous sound timed to a clip's own motion is generate_foley.`,
    inputSchema: obj({
      kind: enumOf(['music'], 'Optional; music is the only kind.'),
      prompt: str(),
      durationSec: num('30–300; a shorter length is made 30 s long.', { min: 1, max: 300 }),
    }, ['prompt']),
  },
  generate_speech: {
    description:
      `${CHARGE_MARKER} Synthesize narration from exact clean text with an explicit voiceId from manage_voices list. Returns an audio asset with transcriptText and measured durationSec — not placed: register_media then add_clips role narration. Keep the text verbatim; put delivery direction in instruction (required when emotion, pauseStyle or pauses are set). Reuse an existing generated narration asset instead of regenerating the same script. lines speaks many separate lines in one call (a dub, one line per sentence): the top-level fields apply to every line unless the line sets its own, the price is the set's total, each line comes back as its own asset with its measured durationSec (in Studio already registered), and a line spoken before with the same words, voice and speed is reused, not charged again. A long set may return some lines as pending: call again with the same lines.`,
    inputSchema: obj({
      text: str('1–5000 characters; omit with lines.'), voiceId: str('From manage_voices list. elevenlabs:<voice_id> also takes any public ElevenLabs Voice Library voice; ElevenLabs voices speak only with ElevenLabs models, other voices only with MiniMax ones.'),
      modelId: str('A speech model id from list_models; omit for the default. A cloned or designed voice always speaks with the model it was made with.'),
      language: enumOf(DUBBING_LANGUAGES.map((language) => language.code), 'The language spoken; helps short lines.'),
      speed: num('', { min: 0.5, max: 2 }), instruction: str('User-visible delivery direction.'),
      emotion: enumOf(['auto', 'calm', 'happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised']),
      pauseStyle: enumOf(['natural', 'tight', 'spacious', 'dramatic']),
      pauses: arr(obj({ afterText: str(), durationSec: num('', { min: 0.1, max: 2 }), occurrence: int('1-based occurrence.', 1) }, ['afterText', 'durationSec']), { maxItems: 24 }),
      name: str('Library label.'),
      lines: arr(obj({
        text: str('1–1000 characters.'), voiceId: str('This line\'s voice, e.g. another speaker.'), speed: num('', { min: 0.5, max: 2 }),
        instruction: str(), emotion: enumOf(['auto', 'calm', 'happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised']), name: str(),
      }, ['text']), { minItems: 1, maxItems: 100, description: 'Separate lines, each spoken as its own asset; returned by n, their 0-based place here.' }),
    }, ['voiceId']),
  },
  generate_foley: {
    description:
      `${CHARGE_MARKER} Generate picture-synchronous Foley for up to 8 exact source spans (1–30 s each, generated in whole seconds rounded up: a 1.5 s span yields a 2 s asset — trim on add_clips) of video assets: it uploads only those spans, generates, and saves each result to the reusable audio library with eventType/material/reusePolicy. The creator sees the event list and cost on Pireel's card before it starts. Prompts name only audible events grounded in the picture. Then register_media and place all results in one add_clips call with role sfx and no trackId.`,
    inputSchema: obj({
      items: arr(obj({
        sourceAssetId: str(), sourceUrl: str(), sourceInSec: num(), sourceOutSec: num(),
        prompt: str('Audible events in the span.'), negativePrompt: str(), name: str(), eventType: str(), material: str(),
        reusePolicy: enumOf(['generic', 'timing-compatible', 'exact-shot-only']),
      }, ['sourceInSec', 'sourceOutSec', 'prompt']), { minItems: 1, maxItems: 8 }),
    }, ['items']),
  },
  lip_sync: {
    description:
      `${CHARGE_MARKER} Start one lip-sync video (4–15 s) from an audio url plus exactly one portrait image or one source video and return its job id. ${JOB_RUNS} place (Studio) also puts it on the timeline then. aspectRatio / resolution are explicit user overrides only.`,
    inputSchema: obj({
      audioUrl: str(), sourceImageUrl: str(), sourceVideoUrl: str(),
      durationSec: num('4–15.', { min: 4, max: 15 }), aspectRatio: enumOf(['9:16', '16:9', '1:1']), resolution: enumOf(['480p', '720p', '1080p']),
      modelId: str(), name: str(), place: JOB_PLACE, idempotencyKey: IDEMPOTENCY_KEY,
    }, ['audioUrl']),
  },
  manage_voices: {
    description:
      `Voices for generate_speech. list returns candidates with stable voiceIds (filter by language or query) and the account’s clone/design prices. clone (${CHARGE_MARKER}) creates a voice from an owned audio asset and requires consentConfirmed=true after the user explicitly confirmed ownership; design (${CHARGE_MARKER}) creates one from a text description; delete removes a user voice.`,
    inputSchema: obj({
      action: enumOf(['list', 'clone', 'design', 'delete']),
      language: enumOf(VOICE_LANGUAGES), query: str(), limit: int('list: max results.', 1),
      modelId: str('list: only the voices this speech model speaks. ElevenLabs models speak only ElevenLabs voices (elevenlabs:<id>, any language); MiniMax models speak MiniMax, cloned and designed voices.'),
      audioAssetId: str('clone: owned audio asset.'), name: str(), consentConfirmed: bool('clone: explicit user consent.'), preprocess: bool('clone: denoise a noisy sample.'),
      prompt: str('design: 1–200 characters.'),
      voiceId: str('delete.'),
    }, ['action']),
  },
  wait_jobs: {
    description:
      `Wait for jobs you started (generate_image, generate_video, lip_sync; in the desktop app also separate_voice, separate_stems, clean_voice, stretch_audio and select_objects): it holds up to waitSec and returns as soon as one of them finishes, with each job's status, stage and outputs (assetIds for add_clips, or the files' paths). Finished outputs are already in the project media, whether or not anyone waits. While any is running, call it again with the same ids; never start a job again to check on it. A failed job was refunded.`,
    inputSchema: obj({
      ids: arr(str(), { minItems: 1, maxItems: JOB_WAIT_MAX_IDS, description: 'Job ids your start calls returned.' }),
      waitSec: num(`Longest wait in seconds (default ${JOB_WAIT_DEFAULT_SEC}, 0 reads the status at once).`, { min: 0, max: JOB_WAIT_MAX_SEC }),
    }, ['ids']),
  },

  list_skills: {
    description:
      'List Studio Skills — metadata only: Pireel’s official ones (editing craft for directing, speech, captions, visuals, sound and montage) and the account’s private and community skills. Themes, the look of a video, are read with read_theme.',
    inputSchema: obj({ query: str('Title / summary filter.'), limit: int('Max results.', 1) }),
  },
  read_skill: {
    description:
      'Read one Studio Skill as Markdown by exact id from list_skills. An official skill that has reference files lists their topics (references); pass one as reference to read it.',
    inputSchema: obj({ id: str('Exact skill id.'), reference: str('A reference topic the skill lists, e.g. "continuity".') }, ['id']),
  },
  save_user_skill: {
    description:
      'Save a private Skill made from this session\'s finished edit, so the next video can be made in the same style, or, with skillId, change one of the user\'s own Skills in place. read_skill create-skill-from-conversation first and follow it; call this once, only after the user explicitly approved the draft. A refusal names what to fix (a taken name, instance data, a tool that no longer exists); fix exactly that and call again.',
    inputSchema: obj({
      skillId: { type: 'string', description: "To change a Skill of the user's own instead of saving a new one: its id from list_skills. Send the whole Skill as read_skill returned it, changed only where the user asked; it replaces the saved one." },
      title: { type: 'string', maxLength: 80, description: "Name in the user's language; it must differ from their other Skills." },
      summary: { type: 'string', maxLength: 300, description: "One short line in the user's language." },
      description: { type: 'string', maxLength: 500, description: "What it makes and when to use it, in the user's language." },
      defaultPrompt: { type: 'string', maxLength: 500, description: "Optional first message filled into Chat when the Skill is picked, in the user's language; never sent by itself." },
      body: { type: 'string', maxLength: 32000, description: 'The Skill in Markdown, written freely.' },
    }, ['title', 'description', 'body']),
  },
  preview: {
    description:
      'Steer what the creator sees in the editor: focus selects an element and moves the playhead to it (do this after creating or changing something visible); seek moves the playhead to a frame; play runs the preview from frame (to toFrame); pause stops it. Needs an open tab.',
    inputSchema: obj({
      action: enumOf(['focus', 'seek', 'play', 'pause']),
      id: str('focus: clip id.'), frame: FRAME('seek / play start'), toFrame: FRAME('play end (exclusive)'),
    }, ['action']),
  },
  undo: {
    description:
      'Revert the latest change — one step per call — ONLY when the user explicitly asks to undo. Never undo on your own: when a result is wrong or the user wants something different, make the forward edit instead (set the value again, move the clip, or re-insert a removed source span from the delta’s removedSource). The history is shared with the user’s own edits, so an unrequested undo can erase their work. Re-read get_state afterwards: the state is restored, not patched, and ids may differ.',
    inputSchema: obj({}),
  },
  ask_user: {
    description:
      'kind=question renders a small set of clickable options for a decision only the user can make — a creative fork with no reasonable default, which of several plausible sources to use; kind=approval pauses for consent before a paid or irreversible proposal (title + content). Never use it to confirm a plan, an observation or a verified fact you could simply carry out: state it once and proceed. Ask one thing at a time and end your turn after asking: the creator answers on a card in Pireel, and the answer arrives as their next message.',
    inputSchema: obj({
      kind: enumOf(['question', 'approval']),
      question: str(), options: arr(str(), { maxItems: 6 }), multiSelect: bool(),
      title: str('approval'), content: str('approval: what will happen and what it costs.'),
    }),
  },
};

function published(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(published);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'legacyEnum' || (key === 'additionalProperties' && value === false) || (key === 'description' && value === '')) continue;
    if (key === 'required' && Array.isArray(value) && !value.length) continue;
    out[key] = key === 'properties' && value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).map(([name, child]) => [name, published(child)]))
      : published(value);
  }
  return out;
}

const PUBLISHED = new Map<string, { description: string; inputSchema: Schema }>();

export function publishedToolSchema(id: string): { description: string; inputSchema: Schema } | undefined {
  const spec = V3_TOOL_SCHEMAS[id];
  if (!spec) return undefined;
  let entry = PUBLISHED.get(id);
  if (!entry) {
    entry = { description: spec.description, inputSchema: published(spec.inputSchema) as Schema };
    PUBLISHED.set(id, entry);
  }
  return entry;
}

