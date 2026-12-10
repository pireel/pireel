
import {
  type Block,
  type FxWord,
  type NormBox,
  type Slots,
  blockId,
  getTemplate,
  span2,
} from './composition-core';
import { t } from './i18n';
import type { DisplayTextAnimationId, DisplayTextFontId, DisplayTextPresetId } from './display-text-presets';

export function newBlock(templateId: string, opts: { startSec: number; durationSec?: number }): Block {
  const tpl = getTemplate(templateId);
  const slots: Slots = {};
  for (const [key, spec] of Object.entries(tpl.slots)) {
    if (spec.type === 'text') slots[key] = t(spec.label);
    else if (spec.type === 'text[]') slots[key] = [t('presets.point1'), t('presets.point2'), t('presets.point3')];
    else if (spec.type === 'enum') slots[key] = spec.options?.[0] ?? '';
    else if (spec.type === 'words') slots[key] = [{ text: t('presets.sampleText'), start: opts.startSec, end: opts.startSec + 1.2 }];
  }
  return {
    id: blockId(templateId),
    templateId,
    slots,
    startSec: opts.startSec,
    durationSec: opts.durationSec ?? 2.5,
    trackIndex: tpl.defaultTrackIndex,
    label: t(tpl.name),
  };
}

export function mediaBlock(opts: {
  startSec: number;
  durationSec: number;
  box?: NormBox;
  trackIndex?: number;
  label?: string;
}): Block {
  return {
    id: blockId('media'),
    templateId: 'media',
    slots: {},
    startSec: opts.startSec,
    durationSec: opts.durationSec,
    trackIndex: opts.trackIndex ?? 2,
    ...(opts.box ? { box: opts.box } : {}),
    label: opts.label ?? t('common.media'),
  };
}

export function titleBlock(opts: {
  text: string;
  startSec: number;
  durationSec: number;
  trackIndex?: number;
  sub?: string;
  preset?: DisplayTextPresetId;
  animation?: DisplayTextAnimationId;
  color?: string;
  accentColor?: string;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: DisplayTextFontId;
  align?: 'left' | 'center' | 'right';
}): Block {
  return {
    id: blockId('title'),
    templateId: 'title',
    slots: {
      text: opts.text,
      ...(opts.sub ? { sub: opts.sub } : {}),
      ...(opts.preset ? { preset: opts.preset } : {}),
      ...(opts.animation ? { animation: opts.animation } : {}),
      ...(opts.color ? { color: opts.color } : {}),
      ...(opts.accentColor ? { accentColor: opts.accentColor } : {}),
      ...(opts.fontSize != null ? { fontSize: opts.fontSize } : {}),
      ...(opts.fontWeight != null ? { fontWeight: opts.fontWeight } : {}),
      ...(opts.fontFamily ? { fontFamily: opts.fontFamily } : {}),
      ...(opts.align ? { align: opts.align } : {}),
    },
    startSec: opts.startSec,
    durationSec: opts.durationSec,
    trackIndex: opts.trackIndex ?? 2,
    label: opts.text,
  };
}

export function captionBlock(opts: {
  id?: string;
  words: FxWord[];
  effect?: 'kinetic-slam';
  sub?: string;
  cue?: boolean;
  ref?: { src: string | null; seg: number; w0: number; w1: number };
  preset?: string;
  yPct?: number;
  label?: string;
  trackIndex?: number;
}): Block {
  const { start, dur } = span2(opts.words);
  return {
    id: opts.id ?? blockId('cap'),
    templateId: 'caption',
    slots: {
      words: opts.words,
      ...(opts.cue ? { cue: true } : {}),
      ...(opts.ref ? { ref: opts.ref } : {}),
      ...(opts.effect ? { effect: opts.effect } : {}),
      ...(opts.sub ? { sub: opts.sub } : {}),
      ...(opts.preset ? { preset: opts.preset } : {}),
      ...(opts.yPct != null ? { yPct: opts.yPct } : {}),
    },
    startSec: start,
    durationSec: dur,
    trackIndex: opts.trackIndex ?? 1,
    label: opts.label ?? opts.words.map((w) => w.text).join(''),
  };
}
