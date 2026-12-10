'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, UserRound } from 'lucide-react';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import { studioProviders, type PeopleSourceRef, type PeopleView } from '@pireel/studio-engine/providers';
import { toast } from '@pireel/ui/toast';
import { t } from './i18n';

const POLL_MS = 1500;
const SHOW_AFTER_MS = 800;
const JOIN_GAP_SEC = 1;

export type Person = PeopleView['people'][number];

export function peopleSources(entries: readonly LocalAssetIndexEntry[] | undefined): PeopleSourceRef[] {
  return (entries ?? []).flatMap((entry) => {
    const kind = entry.kind ?? 'video';
    return (kind === 'video' || kind === 'image') && entry.contentSig ? [{ sig: entry.contentSig, label: entry.label, kind, assetId: entry.assetId }] : [];
  });
}

export function personPieces(person: Person): { assetId: string; from: number; to: number }[] {
  return person.appearances.flatMap((seen) => {
    const out: { assetId: string; from: number; to: number }[] = [];
    for (const range of [...seen.ranges].sort((a, b) => a.from - b.from)) {
      const last = out[out.length - 1];
      if (last && range.from <= last.to + JOIN_GAP_SEC) last.to = Math.max(last.to, range.to);
      else out.push({ assetId: seen.assetId, from: range.from, to: range.to });
    }
    return out;
  });
}

export function useProjectPeople(projectId: string, entries: readonly LocalAssetIndexEntry[], ready: boolean) {
  const provider = studioProviders().people;
  const sources = useMemo(() => peopleSources(entries), [entries]);
  const key = sources.map((source) => source.sig).join('|');
  const latest = useRef({ sources, key });
  latest.current = { sources, key };
  const [view, setView] = useState<PeopleView | null>(null);
  const [looking, setLooking] = useState(false);
  const live = useRef(true);
  const running = useRef(false);
  const tried = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    if (!provider) return;
    const next = await provider.list(projectId, latest.current.sources).catch(() => null);
    if (live.current && next) setView(next);
  }, [provider, projectId]);

  const look = useCallback(async () => {
    if (!provider || running.current) return;
    running.current = true;
    const slow = setTimeout(() => { if (live.current) setLooking(true); }, SHOW_AFTER_MS);
    try {
      for (;;) {
        const { sources: wanted, key: asked } = latest.current;
        if (!wanted.length || tried.current.has(asked)) {
          const listed = await provider.list(projectId, wanted).catch(() => null);
          if (live.current && listed) setView(listed);
          return;
        }
        tried.current.add(asked);
        const next = await provider.scan(projectId, wanted).catch(() => null);
        if (!live.current) return;
        if (next) setView(next);
        if (latest.current.key === asked) return;
      }
    } finally {
      clearTimeout(slow);
      running.current = false;
      if (live.current) setLooking(false);
    }
  }, [provider, projectId]);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  useEffect(() => {
    if (ready) void look();
  }, [look, key, ready]);

  useEffect(() => {
    if (!looking) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [looking, refresh]);

  const rename = useCallback(async (personId: string, name: string): Promise<string | null> => {
    if (!provider) return null;
    const wanted = name.trim();
    const ok = await provider.name(projectId, personId, wanted || null).catch(() => false);
    if (!ok) toast.error(t('panels.personRenameFailed'));
    const next = await provider.list(projectId, latest.current.sources).catch(() => null);
    if (!live.current || !next) return personId;
    setView(next);
    if (next.people.some((person) => person.id === personId)) return personId;
    return next.people.find((person) => person.name?.toLocaleLowerCase() === wanted.toLocaleLowerCase())?.id ?? null;
  }, [provider, projectId]);

  const progress = view?.scanning ?? null;
  const people = useMemo(() => (view?.people ?? []).filter((person) => Array.isArray(person.appearances)), [view]);
  return {
    people,
    looking: looking ? Math.round((progress?.progress ?? 0) * 100) : null,
    rename,
  };
}

export const personLabel = (person: Person) => person.name || t('panels.personNumbered', { n: person.id.replace(/\D/g, '') || '1' });

function Face({ person, size }: { person: Person; size: number }) {
  return person.face
    ? <img src={person.face} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    : <span className="bg-panel-2 text-ink-4 flex shrink-0 items-center justify-center rounded-full" style={{ width: size, height: size }}><UserRound size={Math.round(size * 0.6)} /></span>;
}

export function PeopleStrip({ people, onPick }: { people: readonly Person[]; onPick: (personId: string) => void }) {
  if (!people.length) return null;
  return (
    <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto px-2.5 [scrollbar-width:none]" data-media-people>
      {people.map((person) => (
        <button
          key={person.id}
          type="button"
          title={`${personLabel(person)}\n${t('panels.peopleSeconds', { sec: Math.round(person.seconds) })}`}
          aria-label={personLabel(person)}
          onClick={() => onPick(person.id)}
          className="hover:bg-panel-2/50 text-ink-2 flex h-6 shrink-0 items-center gap-1 rounded-full pl-0.5 pr-2 text-[11px] transition"
          data-media-person={person.id}
        >
          <Face person={person} size={20} />
          <span className={`max-w-20 truncate ${person.name ? '' : 'text-ink-3'}`}>{personLabel(person)}</span>
        </button>
      ))}
    </div>
  );
}

export function PersonBar({ person, count, onBack, onRename }: {
  person: Person;
  count: number;
  onBack: () => void;
  onRename: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== (person.name ?? '')) onRename(draft);
    setDraft(null);
  };
  return (
    <div className="flex h-8 shrink-0 items-center gap-1.5 px-2 text-[11px]" data-media-person-bar={person.id}>
      <button type="button" onClick={onBack} title={t('panels.back')} aria-label={t('panels.back')} className="text-ink-3 hover:text-ink flex size-5 shrink-0 items-center justify-center rounded">
        <ArrowLeft size={13} />
      </button>
      <Face person={person} size={20} />
      <input
        value={draft ?? person.name ?? ''}
        placeholder={personLabel(person)}
        aria-label={t('panels.personName')}
        maxLength={80}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') { setDraft(null); event.currentTarget.blur(); }
        }}
        className="text-ink placeholder:text-ink-2 hover:bg-panel-2/40 focus:bg-panel-2/40 h-6 min-w-0 flex-1 rounded bg-transparent px-1 text-[11.5px] font-medium outline-none"
      />
      <span className="text-ink-4 shrink-0 tabular-nums" data-media-count>{t(count === 1 ? 'panels.pieceCountOne' : 'panels.pieceCount', { n: count })}</span>
    </div>
  );
}

export function PersonChips({ people, onPick }: { people: readonly Person[]; onPick: (personId: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1 pb-1">
      {people.map((person) => (
        <button key={person.id} type="button" onClick={() => onPick(person.id)} className="bg-panel ring-line hover:ring-line-2 text-ink-2 flex h-7 items-center gap-1.5 rounded-full pl-1 pr-2.5 text-[11px] ring-1 transition-shadow" data-media-person={person.id}>
          <Face person={person} size={20} />
          <span className="max-w-28 truncate">{personLabel(person)}</span>
        </button>
      ))}
    </div>
  );
}
