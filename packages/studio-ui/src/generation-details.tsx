'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { editorRequest } from './host-request';
import { t } from './i18n';

export function generationJobOf(assetId: string | null | undefined): string | null {
  return /^gen_(.+)_\d+$/.exec(assetId ?? '')?.[1] ?? null;
}

export interface GenerationRecord {
  prompt: string;
  facts: string[];
  first?: string;
  last?: string;
  transparent?: true;
  gif?: { frames: number | null };
  references: { images: number; videos: number; audios: number };
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);

export function generationRecord(creation: unknown): GenerationRecord | null {
  const body = creation && typeof creation === 'object' ? (creation as { prompt?: unknown; params?: unknown }) : null;
  const params = body?.params && typeof body.params === 'object' ? (body.params as Record<string, unknown>) : {};
  const prompt = text(params.user_prompt) ?? text(body?.prompt);
  if (!prompt) return null;
  const seconds = Number(params.duration_sec);
  return {
    prompt,
    facts: [
      text(params.model_id),
      Number.isFinite(seconds) && seconds > 0 ? `${seconds}s` : null,
      text(params.aspect_ratio) ?? text(params.size),
      text(params.resolution) ?? text(params.quality),
    ].filter((fact): fact is string => !!fact),
    ...(text(params.first_frame_image) ? { first: text(params.first_frame_image)! } : {}),
    ...(text(params.last_frame_image) ? { last: text(params.last_frame_image)! } : {}),
    ...(params.output_format === 'gif'
      ? { gif: { frames: Number.isFinite(Number(params.frame_count)) && Number(params.frame_count) > 0 ? Number(params.frame_count) : null } }
      : params.background === 'transparent' ? { transparent: true as const } : {}),
    references: { images: count(params.reference_images), videos: count(params.reference_videos), audios: count(params.reference_audios) },
  };
}

function Frame({ label, src }: { label: string; src: string }) {
  const [gone, setGone] = useState(false);
  return (
    <span className="flex items-center gap-1.5">
      {gone ? null : <img src={src} alt="" onError={() => setGone(true)} className="h-9 w-auto rounded" />}
      {label}
    </span>
  );
}

export function GenerationDetails({ assetId }: { assetId: string | null | undefined }) {
  const job = generationJobOf(assetId);
  const [record, setRecord] = useState<GenerationRecord | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setRecord(null);
    if (!job) return;
    let live = true;
    void editorRequest(`/api/create/${encodeURIComponent(job)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => { if (live) setRecord(generationRecord(body)); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [job]);
  if (!record) return null;
  const refs = [
    record.references.images ? t('panels.genRefImages', { n: record.references.images }) : null,
    record.references.videos ? t('panels.genRefVideos', { n: record.references.videos }) : null,
    record.references.audios ? t('panels.genRefAudios', { n: record.references.audios }) : null,
  ].filter(Boolean);
  const facts = [
    ...record.facts,
    ...(record.gif ? [t('chatGen.detailsGif'), ...(record.gif.frames ? [t('chatGen.detailsGifFrames', { n: record.gif.frames })] : [])] : []),
    ...(record.transparent ? [t('chatGen.transparentBackground')] : []),
  ];
  return (
    <section className="mt-3 w-[min(720px,calc(100vw-8rem))] shrink-0 rounded-lg bg-white/10 p-3 text-[12px] leading-relaxed text-white/85" data-generation-details>
      <div className="mb-1 flex items-center gap-2">
        <h3 className="text-[11px] font-medium text-white/60">{t('panels.genPrompt')}</h3>
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(record.prompt).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined)}
          className="inline-flex items-center gap-1 rounded px-1 text-[11px] text-white/60 hover:text-white"
        >
          {copied ? <Check size={11} /> : <Copy size={11} />} {t(copied ? 'panels.genCopied' : 'panels.genCopy')}
        </button>
      </div>
      <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words" data-generation-prompt>{record.prompt}</p>
      {facts.length ? <p className="mt-2 text-white/60" data-generation-facts>{facts.join(' · ')}</p> : null}
      {record.first || record.last || refs.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-white/60" data-generation-inputs-used>
          {record.first ? <Frame label={t('chatGen.firstFrame')} src={record.first} /> : null}
          {record.last ? <Frame label={t('chatGen.lastFrame')} src={record.last} /> : null}
          {refs.length ? <span>{refs.join(' · ')}</span> : null}
        </div>
      ) : null}
    </section>
  );
}
