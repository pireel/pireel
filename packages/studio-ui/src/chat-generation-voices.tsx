'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Crown, Film, Mic, Music, Sparkles, Trash2, Upload } from 'lucide-react';
import { Button } from '@pireel/ui/button';
import { cn } from '@pireel/ui/cn';
import { confirm } from '@pireel/ui/confirm';
import { Input } from '@pireel/ui/input';
import { Spinner } from '@pireel/ui/spinner';
import { toast } from '@pireel/ui/toast';
import { SceneSelect, SceneSwitch } from '@pireel/studio-ui/scene-form-controls';
import type { StudioElementRef } from '@pireel/studio-ui/chat-local-asset-mention';
import type { SoundSettings } from '@pireel/studio-ui/chat-generation-params';
import { t } from '@pireel/studio-ui/i18n';
import {
  acceptsSampleFile,
  clearVoiceError,
  cloneVoice,
  defaultVoiceLanguage,
  deleteVoice,
  designVoice,
  loadVoiceLibrary,
  useVoiceLibrary,
  voiceLanguageOptions,
  type VoiceAsset,
  type VoiceLibrary,
  type VoiceSample,
} from '@pireel/studio-ui/voice-library';
import { clearLocalCloneError, cloneLocalVoice, deleteLocalVoice, useLocalVoices } from '@pireel/studio-ui/local-speech-store';

type Voice = NonNullable<SoundSettings['voice']>;

const ROW = 'hover:bg-panel-2 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px]';
const HEADING = 'text-ink-4 px-2 pb-0.5 pt-1.5 text-[10.5px]';
const FIELD = 'h-7 rounded-md px-2 text-[12px] md:text-[12px]';

export function VoiceRow({ id, name, on, onPick, disabled, note }: { id: string; name: string; on: boolean; onPick: () => void; disabled?: boolean; note?: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} data-voice-option={id} disabled={disabled} onClick={onPick}
      className={cn(ROW, 'disabled:pointer-events-none', on ? 'text-ink' : disabled ? 'text-ink-4' : 'text-ink-2')}>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {note}
      {on ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
    </button>
  );
}

const credits = (n: number | null) => (n == null ? null : <span className="text-ink-4 text-[10.5px] tabular-nums" title={t('chatGen.estimatedCredits', { n })}>✦ {n}</span>);

export function PireelVoicePanel({ voice, textMax, elements, close }: { voice: Voice; textMax?: number; elements: readonly StudioElementRef[]; close: () => void }) {
  const library = useVoiceLibrary(true);
  const [view, setView] = useState<'list' | 'clone' | 'design'>('list');
  const deploying = !!library.voices?.some((item) => item.status === 'deploying');
  useEffect(() => {
    if (!deploying) return;
    const timer = window.setInterval(() => void loadVoiceLibrary(true), 5_000);
    return () => window.clearInterval(timer);
  }, [deploying]);
  const created = (made: VoiceAsset | null) => {
    if (made?.status === 'ready') voice.pick(made.id);
  };
  if (view === 'clone') return <CloneForm library={library} elements={elements} onBack={() => setView('list')} onStart={(input) => { setView('list'); void cloneVoice(input).then(created); }} />;
  if (view === 'design') return <DesignForm library={library} onBack={() => setView('list')} onStart={(input) => { setView('list'); void designVoice(input).then(created); }} />;
  return <VoiceShelf voice={voice} textMax={textMax} library={library} close={close} onOpen={(next) => { clearVoiceError(); setView(next); }} />;
}

function VoiceShelf({ voice, textMax, library, close, onOpen }: { voice: Voice; textMax?: number; library: VoiceLibrary; close: () => void; onOpen: (view: 'clone' | 'design') => void }) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const family = voice.family ?? 'minimax';
  const custom = family === 'minimax';
  const listed = library.voices?.filter((item) => item.family === family && (!needle || item.label.toLocaleLowerCase().includes(needle)));
  const mine = listed?.filter((item) => item.source !== 'system') ?? [];
  const official = listed?.filter((item) => item.source === 'system') ?? [];
  const pick = (id: string) => { voice.pick(id); close(); };
  const remove = async (item: VoiceAsset) => {
    close();
    if (!(await confirm({ title: t('chatGen.voice.deleteConfirm', { name: item.label }), tone: 'danger', confirmLabel: t('chatGen.voice.delete') }))) return;
    await deleteVoice(item.id);
  };
  const allowed = !!library.voices && library.access.allowed;
  const busy = !!library.creating;
  return (
    <>
      <Input autoFocus data-voice-search="" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t('chatGen.voice.search')} placeholder={t('chatGen.voice.search')} className={FIELD} />
      <div role="group" aria-label={t('chatGen.paramVoice')} className="mt-1 max-h-72 overflow-y-auto">
        {!listed ? <div className="text-ink-4 px-2 py-1.5 text-[11.5px]">{t('chatGen.voice.loading')}</div> : (
          <>
            {custom && (mine.length || library.creating) ? (
              <section data-voice-section="mine" aria-label={t('chatGen.voice.mine')}>
                <div className={HEADING}>{t('chatGen.voice.mine')}</div>
                {library.creating ? (
                  <div data-voice-creating={library.creating.kind} className="text-ink-3 flex items-center gap-2 px-2 py-1.5 text-[12px]">
                    <Spinner className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate">{t(library.creating.kind === 'clone' ? 'chatGen.voice.cloning' : 'chatGen.voice.designing', { name: library.creating.name })}</span>
                  </div>
                ) : null}
                {mine.map((item) => (
                  <div key={item.id} className="group flex items-center">
                    <VoiceRow id={item.id} name={item.label} on={item.id === voice.chosen?.id} disabled={item.status !== 'ready'} onPick={() => pick(item.id)}
                      note={item.status === 'deploying'
                        ? <span className="text-ink-4 inline-flex shrink-0 items-center gap-1 text-[10.5px]"><Spinner className="size-3" />{t('chatGen.voice.preparing')}</span>
                        : item.status === 'failed' ? <span className="text-ink-4 shrink-0 text-[10.5px]">{t('chatGen.voice.unusable')}</span> : null} />
                    <button type="button" data-voice-delete={item.id} aria-label={t('chatGen.voice.deleteNamed', { name: item.label })} title={t('chatGen.voice.delete')} onClick={() => void remove(item)}
                      className="text-ink-4 hover:text-ink inline-flex size-6 shrink-0 items-center justify-center rounded-md opacity-0 focus-visible:opacity-100 group-hover:opacity-100">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </section>
            ) : null}
            {official.length ? (
              <section data-voice-section="official" aria-label={t('chatGen.voice.official')}>
                <div className={HEADING}>{t('chatGen.voice.official')}</div>
                {official.map((item) => <VoiceRow key={item.id} id={item.id} name={item.label} on={item.id === voice.chosen?.id} onPick={() => pick(item.id)} />)}
              </section>
            ) : null}
            {!(custom && mine.length) && !official.length && !library.creating ? <div className="text-ink-4 px-2 py-1.5 text-[11.5px]">{t('chatGen.voice.noMatch')}</div> : null}
          </>
        )}
      </div>
      {library.error ? <p role="alert" data-voice-error="" className="text-destructive px-2 pt-1 text-[11px] leading-snug">{library.error}</p> : null}
      {textMax ? <div data-voice-text-max="" className="text-ink-4 border-line mt-1.5 border-t px-2 pt-1.5 text-[10.5px]">{t('chatGen.voice.textMax', { max: textMax })}</div> : null}
      {custom ? <div className="border-line mt-1.5 flex items-center gap-1 border-t pt-1.5">
        <Button variant="ghost" size="sm" data-voice-clone="" disabled={!allowed || busy} onClick={() => onOpen('clone')} className="h-7 flex-1 px-2 text-[12px]">
          <Mic className="size-3.5" />{t('chatGen.voice.clone')}{allowed ? credits(library.access.cloneCredits) : null}
        </Button>
        <Button variant="ghost" size="sm" data-voice-design="" disabled={!allowed || busy} onClick={() => onOpen('design')} className="h-7 flex-1 px-2 text-[12px]">
          <Sparkles className="size-3.5" />{t('chatGen.voice.design')}{allowed ? credits(library.access.designCredits) : null}
        </Button>
        {library.voices && !library.access.allowed ? (
          <span data-voice-members="" role="img" aria-label={t('chatGen.voice.membersOnly')} title={t('chatGen.voice.membersOnly')} className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-amber-500/10 text-amber-600">
            <Crown className="size-3.5" />
          </span>
        ) : null}
      </div> : null}
    </>
  );
}

function FormHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="mb-1.5 flex items-center gap-1">
      <button type="button" data-voice-back="" onClick={onBack} aria-label={t('chatGen.voice.back')} title={t('chatGen.voice.back')} className="text-ink-3 hover:text-ink hover:bg-panel-2 inline-flex size-6 items-center justify-center rounded-md">
        <ArrowLeft className="size-3.5" />
      </button>
      <span className="text-ink text-[12.5px] font-medium">{title}</span>
    </div>
  );
}

function FormFooter({ price, label, ready, onStart, attr }: { price: number | null; label: string; ready: boolean; onStart: () => void; attr: string }) {
  return (
    <div className="mt-2 flex items-center justify-end gap-2">
      {credits(price)}
      <Button variant="primary" size="sm" {...{ [attr]: '' }} disabled={!ready} onClick={onStart} className="h-7 px-3 text-[12px]">{label}</Button>
    </div>
  );
}

function LanguageChoice({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <SceneSelect label={t('chatGen.voice.language')} value={value} options={voiceLanguageOptions()} onChange={onChange} portalOwner="voice-language" />;
}

const sampleName = (label: string) => label.replace(/\.[^.]+$/, '').trim().slice(0, 60);

type CloneInput = Parameters<typeof cloneVoice>[0];

function CloneForm({ library, elements, onBack, onStart }: { library: VoiceLibrary; elements: readonly StudioElementRef[]; onBack: () => void; onStart: (input: CloneInput) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sample, setSample] = useState<VoiceSample | null>(null);
  const [name, setName] = useState('');
  const [language, setLanguage] = useState(defaultVoiceLanguage);
  const [preprocess, setPreprocess] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const choose = (next: VoiceSample) => {
    setError('');
    setSample(next);
    setName((current) => (!current.trim() || (sample && current === sampleName(sample.label)) ? sampleName(next.label) : current));
  };
  const chosenSig = sample?.from === 'project' ? sample.contentSig : null;
  const ready = !!sample && !!name.trim() && consent && library.access.allowed && !library.creating;
  return (
    <div data-voice-form="clone">
      <FormHeader title={t('chatGen.voice.clone')} onBack={onBack} />
      <div className={HEADING}>{t('chatGen.voice.sample')}</div>
      <div role="group" aria-label={t('chatGen.voice.sample')} className="max-h-36 overflow-y-auto">
        <ProjectSamples elements={elements} chosen={chosenSig} onChoose={choose} />
        {sample?.from === 'computer' ? (
          <div data-voice-sample="computer" className={cn(ROW, 'text-ink hover:bg-transparent')}>
            <Upload className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{sample.label}</span>
            <Check className="h-3.5 w-3.5 shrink-0" />
          </div>
        ) : null}
      </div>
      <button type="button" data-voice-upload="" onClick={() => fileRef.current?.click()} className={cn(ROW, 'text-ink-3 hover:text-ink')}>
        <Upload className="size-3.5 shrink-0" />{t('chatGen.reference.upload')}
      </button>
      <input ref={fileRef} type="file" className="hidden" accept="audio/mpeg,audio/mp4,audio/wav,.mp3,.m4a,.wav" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        if (!acceptsSampleFile(file)) { setError(t('chatGen.voice.sampleType')); return; }
        choose({ from: 'computer', file, label: file.name });
      }} />
      <div className="mt-2 space-y-2">
        <Input data-voice-name="" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} aria-label={t('chatGen.voice.name')} placeholder={t('chatGen.voice.name')} className={FIELD} />
        <LanguageChoice value={language} onChange={setLanguage} />
        <SceneSwitch label={t('chatGen.voice.denoise')} checked={preprocess} onChange={setPreprocess} />
        <Consent checked={consent} onChange={setConsent} />
      </div>
      {error ? <p role="alert" data-voice-error="" className="text-destructive pt-1.5 text-[11px] leading-snug">{error}</p> : null}
      <FormFooter attr="data-voice-create" price={library.access.cloneCredits} label={t('chatGen.voice.startClone')} ready={ready}
        onStart={() => sample && onStart({ sample, name: name.trim(), language, preprocess, consent })} />
    </div>
  );
}

type ProjectSample = Extract<VoiceSample, { from: 'project' }>;

function ProjectSamples({ elements, chosen, onChoose }: { elements: readonly StudioElementRef[]; chosen: string | null; onChoose: (sample: ProjectSample) => void }) {
  const seen = new Set<string>();
  const media = elements.flatMap((element) => {
    const local = element.localAsset;
    if (!local || (local.kind !== 'audio' && local.kind !== 'video') || seen.has(local.assetId)) return [];
    seen.add(local.assetId);
    return [{ element, local: { ...local, kind: local.kind } }];
  });
  return (
    <>
      {media.map(({ element, local }) => {
        const Icon = local.kind === 'audio' ? Music : Film;
        const on = chosen === local.contentSig;
        return (
          <button key={local.assetId} type="button" aria-pressed={on} data-voice-sample={local.assetId} onClick={() => onChoose({ from: 'project', contentSig: local.contentSig, kind: local.kind, label: element.label })}
            className={cn(ROW, on ? 'text-ink' : 'text-ink-2')}>
            <Icon className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{element.label}</span>
            {on ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
          </button>
        );
      })}
      {!media.length ? <div className="text-ink-4 px-2 py-1.5 text-[11.5px]">{t('chatGen.voice.noSampleMedia')}</div> : null}
    </>
  );
}

function Consent({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="text-ink-2 flex cursor-pointer items-start gap-1.5 text-[11px] leading-snug">
      <input type="checkbox" data-voice-consent="" checked={checked} onChange={(event) => onChange(event.target.checked)} className="accent-ink mt-0.5" />
      {t('chatGen.voice.consent')}
    </label>
  );
}

const LOCAL_CLONE_ERRORS = { 'too-short': 'chatGen.local.clone.tooShort', 'no-sound': 'chatGen.voice.sampleNoSound', 'not-found': 'chatGen.local.clone.notFound', failed: 'chatGen.voice.cloneFailed' } as const;

export function LocalVoicePanel({ voice, elements, close }: { voice: Voice; elements: readonly StudioElementRef[]; close: () => void }) {
  const [view, setView] = useState<'list' | 'clone'>('list');
  const { cloning, cloneError } = useLocalVoices(true);
  if (view === 'clone') {
    return <LocalCloneForm elements={elements} busy={!!cloning} onBack={() => setView('list')} onStart={(input) => {
      setView('list');
      void cloneLocalVoice(input).then((made) => { if (made) voice.pick(made.id); });
    }} />;
  }
  return <LocalVoiceShelf voice={voice} cloning={cloning} error={cloneError ? t(LOCAL_CLONE_ERRORS[cloneError]) : null} close={close} onClone={() => { clearLocalCloneError(); setView('clone'); }} />;
}

function LocalVoiceShelf({ voice, cloning, error, close, onClone }: { voice: Voice; cloning: string | null; error: string | null; close: () => void; onClone: () => void }) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const listed = voice.voices?.filter((item) => !needle || item.name.toLocaleLowerCase().includes(needle));
  const mine = listed?.filter((item) => item.mine) ?? [];
  const builtIn = listed?.filter((item) => !item.mine) ?? [];
  const pick = (id: string) => { voice.pick(id); close(); };
  const remove = async (item: { id: string; name: string }) => {
    close();
    if (!(await confirm({ title: t('chatGen.voice.deleteConfirm', { name: item.name }), tone: 'danger', confirmLabel: t('chatGen.voice.delete') }))) return;
    if (!(await deleteLocalVoice(item.id))) toast.error(t('chatGen.voice.deleteFailed'));
  };
  return (
    <>
      <Input autoFocus data-voice-search="" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t('chatGen.voice.search')} placeholder={t('chatGen.voice.search')} className={FIELD} />
      <div role="group" aria-label={t('chatGen.paramVoice')} className="mt-1 max-h-72 overflow-y-auto">
        {!listed ? <div className="text-ink-4 px-2 py-1.5 text-[11.5px]">{t('chatGen.voice.loading')}</div> : (
          <>
            {mine.length || cloning ? (
              <section data-voice-section="mine" aria-label={t('chatGen.voice.mine')}>
                <div className={HEADING}>{t('chatGen.voice.mine')}</div>
                {cloning ? (
                  <div data-voice-creating="clone" className="text-ink-3 flex items-center gap-2 px-2 py-1.5 text-[12px]">
                    <Spinner className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate">{t('chatGen.voice.cloning', { name: cloning })}</span>
                  </div>
                ) : null}
                {mine.map((item) => (
                  <div key={item.id} className="group flex items-center">
                    <VoiceRow id={item.id} name={item.name} on={item.id === voice.chosen?.id} onPick={() => pick(item.id)} />
                    <button type="button" data-voice-delete={item.id} aria-label={t('chatGen.voice.deleteNamed', { name: item.name })} title={t('chatGen.voice.delete')} onClick={() => void remove(item)}
                      className="text-ink-4 hover:text-ink inline-flex size-6 shrink-0 items-center justify-center rounded-md opacity-0 focus-visible:opacity-100 group-hover:opacity-100">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </section>
            ) : null}
            {builtIn.length ? (
              <section data-voice-section="built-in" aria-label={t('chatGen.local.voices')}>
                <div className={HEADING}>{t('chatGen.local.voices')}</div>
                {builtIn.map((item) => <VoiceRow key={item.id} id={item.id} name={item.name} on={item.id === voice.chosen?.id} onPick={() => pick(item.id)} note={item.detail ? <span className="text-ink-4 shrink-0 text-[10.5px]">{item.detail}</span> : null} />)}
              </section>
            ) : null}
            {!mine.length && !builtIn.length && !cloning ? <div className="text-ink-4 px-2 py-1.5 text-[11.5px]">{t('chatGen.voice.noMatch')}</div> : null}
          </>
        )}
      </div>
      {error ? <p role="alert" data-voice-error="" className="text-destructive px-2 pt-1 text-[11px] leading-snug">{error}</p> : null}
      <div className="border-line mt-1.5 flex items-center gap-1 border-t pt-1.5">
        <Button variant="ghost" size="sm" data-voice-clone="" disabled={!!cloning} onClick={onClone} className="h-7 flex-1 px-2 text-[12px]">
          <Mic className="size-3.5" />{t('chatGen.voice.clone')}
        </Button>
      </div>
    </>
  );
}

function LocalCloneForm({ elements, busy, onBack, onStart }: { elements: readonly StudioElementRef[]; busy: boolean; onBack: () => void; onStart: (input: { contentSig: string; name: string }) => void }) {
  const [sample, setSample] = useState<ProjectSample | null>(null);
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const choose = (next: ProjectSample) => {
    setSample(next);
    setName((current) => (!current.trim() || (sample && current === sampleName(sample.label)) ? sampleName(next.label) : current));
  };
  const ready = !!sample && !!name.trim() && consent && !busy;
  return (
    <div data-voice-form="local-clone">
      <FormHeader title={t('chatGen.voice.clone')} onBack={onBack} />
      <div className={HEADING}>{t('chatGen.voice.sample')}</div>
      <div role="group" aria-label={t('chatGen.voice.sample')} className="max-h-36 overflow-y-auto">
        <ProjectSamples elements={elements} chosen={sample?.contentSig ?? null} onChoose={choose} />
      </div>
      <div className="mt-2 space-y-2">
        <Input data-voice-name="" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} aria-label={t('chatGen.voice.name')} placeholder={t('chatGen.voice.name')} className={FIELD} />
        <Consent checked={consent} onChange={setConsent} />
      </div>
      <FormFooter attr="data-voice-create" price={null} label={t('chatGen.voice.startClone')} ready={ready} onStart={() => sample && onStart({ contentSig: sample.contentSig, name: name.trim() })} />
    </div>
  );
}

function DesignForm({ library, onBack, onStart }: { library: VoiceLibrary; onBack: () => void; onStart: (input: Parameters<typeof designVoice>[0]) => void }) {
  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [language, setLanguage] = useState(defaultVoiceLanguage);
  const ready = !!prompt.trim() && library.access.allowed && !library.creating;
  return (
    <div data-voice-form="design">
      <FormHeader title={t('chatGen.voice.design')} onBack={onBack} />
      <div className="space-y-2">
        <textarea autoFocus data-voice-prompt="" value={prompt} maxLength={200} rows={3} onChange={(event) => setPrompt(event.target.value)} aria-label={t('chatGen.voice.describe')} placeholder={t('chatGen.voice.describe')}
          className="border-line bg-panel text-ink placeholder:text-ink-4 focus:border-ink-4 w-full resize-none rounded-md border px-2 py-1.5 text-[12px] leading-relaxed outline-none" />
        <Input data-voice-name="" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} aria-label={t('chatGen.voice.name')} placeholder={t('chatGen.voice.name')} className={FIELD} />
        <LanguageChoice value={language} onChange={setLanguage} />
      </div>
      <FormFooter attr="data-voice-create" price={library.access.designCredits} label={t('chatGen.voice.startDesign')} ready={ready}
        onStart={() => onStart({ prompt: prompt.trim(), name: name.trim(), language })} />
    </div>
  );
}
