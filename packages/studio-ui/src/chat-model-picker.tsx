import { useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Popover, RadioGroup } from 'radix-ui';
import { Check, ChevronDown, Laptop } from 'lucide-react';
import { STUDIO_AGENT_MODELS, type StudioAgentModelId } from '@pireel/studio-engine/agent-models';
import { agentModelKey, defaultPireelSoundModel, generatesOwn, isPireelSoundModel, LOCAL_SPEECH_MODELS, localSpeechModelOf, localSpeechValue, ownGenerationAgent, ownGenerationValue, ownGenerator, pireelSoundModels, type AgentGenerationKind, type GenerationPickKind, type SoundKind } from '@pireel/studio-engine/agent-generation-models';
import { dreaminaModelOf, dreaminaValue, type DreaminaKind } from '@pireel/studio-engine/dreamina';
import { Button } from '@pireel/ui/button';
import { confirm } from '@pireel/ui/confirm';
import { cn } from '@pireel/ui/cn';
import { BrandMark } from '@pireel/ui/brand-mark';
import { Input } from '@pireel/ui/input';
import { Spinner } from '@pireel/ui/spinner';
import { agentModelsShown } from './agent-models-menu';
import { CHAT_AGENT_EFFORTS, ChatAgentChoiceContext, chatAgents, PIREEL_CHAT_AGENT, useChatAgentOptions, type ChatAgentChoice, type ChatAgentOption, type ChatAgentStatus } from './chat-agents';
import { fetchGenerationModels, type GenerationModel } from './generation-settings';
import { pickAgentGenerationModels, useAgentGenerationModels } from './agent-generation-choice';
import { dreaminaMakerName, dreaminaName, useDreamina, type DreaminaView } from './dreamina-store';
import { DreaminaConnect } from './dreamina-connect';
import { askLocalSpeech, cancelLocalSpeech, downloadLocalSpeech, removeLocalSpeech, useLocalSpeech, type LocalSpeechView } from './local-speech-store';
import { t } from './i18n';

type Model = typeof STUDIO_AGENT_MODELS[number];
const version = (model: Model) => model.id === 'auto' ? t('ui.chatModelPicker.costEfficient') : model.version;

export interface GenerationMakerPick {
  kind: GenerationPickKind;
  value: string | undefined;
  models: readonly { id: string; name: string }[];
}

interface GenerationMaker { name: string; icon?: string; pireel: boolean; local?: boolean }

const NO_MODELS: readonly { id: string; name: string }[] = [];

const dreaminaKindOf = (kind: GenerationPickKind): DreaminaKind => (kind === 'image' || kind === 'video' ? kind : 'audio');

function useGenerationMaker(pick: GenerationMakerPick | undefined, agents: readonly ChatAgentOption[]): GenerationMaker | null {
  const kind = pick?.kind ?? null;
  const value = pick?.value;
  const models = pick?.models ?? NO_MODELS;
  const dreaminaModel = dreaminaModelOf(value);
  const dreamina = useDreamina(dreaminaModel && kind ? dreaminaKindOf(kind) : null);
  if (!kind) return null;
  const local = kind === 'speech' ? LOCAL_SPEECH_MODELS.find((model) => model.id === localSpeechModelOf(value)) : undefined;
  if (local) return { name: local.name, pireel: false, local: true };
  if (dreaminaModel) return { name: dreaminaMakerName(dreamina, dreaminaKindOf(kind), dreaminaModel), ...(dreamina.icon ? { icon: dreamina.icon } : {}), pireel: false };
  const own = ownGenerationAgent(value);
  if (!own) return { name: models.find((model) => model.id === value)?.name ?? t('chatGen.agentModelAuto'), pireel: true };
  const agent = agents.find((item) => item.id === own);
  const model = kind === 'image' || kind === 'video' ? ownGenerator(own, kind).name : undefined;
  const name = agent && model ? `${agent.name} · ${model}` : model ?? agent?.name ?? own;
  return { name, ...(agent?.icon ? { icon: agent.icon } : {}), pireel: false };
}

const agentIconClass = (src: string, extra?: string) => cn('size-3.5', src.endsWith('/openai.svg') && 'dark:invert', extra);

function MakerFace({ maker }: { maker: GenerationMaker }) {
  return <>
    <span aria-hidden className="flex size-3.5 shrink-0 items-center justify-center">{maker.pireel ? <BrandMark size={12} variant="adaptive" /> : maker.local ? <Laptop size={12} /> : maker.icon && <img src={maker.icon} alt="" className={agentIconClass(maker.icon)} />}</span>
    <span className="min-w-0 truncate">{maker.name}</span>
  </>;
}

export function ChatModelPicker({ value, disabled, onChange, generation }: {
  value?: StudioAgentModelId; disabled: boolean; onChange?: (id: StudioAgentModelId) => void; generation?: GenerationMakerPick;
}) {
  const agents = useChatAgentOptions();
  const choice = useContext(ChatAgentChoiceContext);
  const maker = useGenerationMaker(generation, agents);
  if (choice && agents.length) return <AgentAndModelPicker choice={choice} agents={agents} model={value} disabled={disabled} onModel={onChange} generation={generation} maker={maker} />;
  if (maker) return <span data-generation-maker={generation?.value ?? ''} aria-label={t('chatGen.maker', { name: maker.name })} className="text-ink-3 inline-flex h-7 min-w-[3.75rem] shrink items-center gap-1 whitespace-nowrap px-1 text-[11px]"><MakerFace maker={maker} /></span>;
  if (!value || !onChange) return null;
  return <ModelPicker value={value} disabled={disabled} onChange={onChange} />;
}

function ModelPicker({ value, disabled, onChange }: { value: StudioAgentModelId; disabled: boolean; onChange: (id: StudioAgentModelId) => void }) {
  const [open, setOpen] = useState(false);
  const current = STUDIO_AGENT_MODELS.find(model => model.id === value)!;
  const label = t('ui.chatModelPicker.agentModel');
  return <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
    <Popover.Trigger asChild><button type="button" disabled={disabled} aria-label={`${label}: ${current.label} ${version(current)}`} className="text-ink-3 hover:text-ink hover:bg-panel-2 inline-flex h-7 min-w-0 max-w-40 shrink items-center gap-1 rounded-md px-1.5 text-[11px] disabled:opacity-50">
      <span className="truncate">{current.label}</span><ChevronDown size={12} className="shrink-0" />
    </button></Popover.Trigger>
    <Popover.Portal><Popover.Content side="top" align="end" sideOffset={8} collisionPadding={12} aria-label={label} className="studio-scope bg-panel border-popup-line z-[100] w-52 rounded-xl border p-1.5 shadow-xl">
      <RadioGroup.Root value={value} disabled={disabled} aria-label={label} onValueChange={id => {
        const model = STUDIO_AGENT_MODELS.find(model => model.id === id);
        if (!disabled && model) { onChange(model.id); setOpen(false); }
      }}>{STUDIO_AGENT_MODELS.map(model => <RadioGroup.Item key={model.id} value={model.id} aria-label={`${model.label} ${version(model)}`} className="hover:bg-panel-2 focus-visible:bg-panel-2 text-ink flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs outline-none">
        <span className="flex-1">{model.label}<span className="text-ink-4 ml-2 text-[11px]">{version(model)}</span></span>{model.id === value && <Check size={14} />}
      </RadioGroup.Item>)}</RadioGroup.Root>
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}

const DOT: Record<ChatAgentStatus, string> = {
  connected: 'bg-emerald-500',
  working: 'bg-amber-400 animate-pulse',
  'signed-out': 'bg-ink-4',
  missing: 'bg-ink-4',
  unknown: 'bg-ink-4',
};

const STATUS_KEY: Record<ChatAgentStatus, string> = {
  connected: 'chatGen.agentStatus.connected',
  working: 'chatGen.agentStatus.working',
  'signed-out': 'chatGen.agentStatus.signedOut',
  missing: 'chatGen.agentStatus.missing',
  unknown: 'chatGen.agentStatus.unknown',
};

export function chatAgentStatusLabel(status: ChatAgentStatus): string {
  return t(STATUS_KEY[status]);
}

type Tab = 'chat' | GenerationPickKind;

export const MODEL_PANEL_EVENT = 'pireel:model-panel';

export function openModelPanel(tab: Tab): void {
  window.dispatchEvent(new CustomEvent(MODEL_PANEL_EVENT, { detail: { tab } }));
}

const panelTabs = (): Tab[] => (agentModelsShown() ? ['chat', 'image', 'video', 'speech', 'music'] : ['chat']);

interface Row { agent: string; id: string; name: string; detail?: string; hint?: string; checked: boolean; pick(): void }
interface Group { id: string; name: string; icon?: string; connected: boolean; status?: ChatAgentStatus; action?: ReactNode; body?: ReactNode; rows: Row[] }

const usable = (agent: ChatAgentOption) => agent.status === 'connected' || agent.status === 'working';

function currentLocalModel(agent: ChatAgentOption, picked?: string) {
  const models = agent.models ?? [];
  return models.find(item => item.id === picked) ?? models.find(item => item.id === agent.model);
}

function offlineGroup(agent: ChatAgentOption, choice: ChatAgentChoice, close: () => void): Group {
  const provider = chatAgents();
  const connect = provider?.connect;
  const install = provider?.install;
  const cancel = provider?.cancel;
  return {
    id: agent.id, name: agent.name, icon: agent.icon, connected: false, status: agent.status, rows: [],
    action: agent.status === 'unknown' && connect
      ? <AgentActionButton agentId={agent.id} kind="connect" runAction={connect} cancel={cancel} />
      : agent.status === 'missing' && agent.installable && install
        ? <AgentActionButton agentId={agent.id} kind="install" runAction={install} cancel={cancel} />
        : agent.status === 'signed-out'
          ? <button type="button" data-model-signin={agent.id} onClick={() => { choice.pick(agent.id); close(); }} className="text-ink-2 hover:bg-panel-2 hover:text-ink shrink-0 rounded-md px-1.5 py-0.5 text-[11px]">{t('chatGen.modelPanel.signIn')}</button>
          : undefined,
  };
}

function filtered(groups: readonly Group[], query: string): Group[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...groups];
  const has = (...texts: (string | undefined)[]) => texts.some(text => text?.toLowerCase().includes(q));
  return groups.flatMap(group => {
    if (!group.connected) return has(group.name) ? [group] : [];
    const rows = group.rows.filter(row => has(row.name, row.id, group.name));
    return rows.length ? [{ ...group, rows }] : [];
  });
}

function AgentAndModelPicker({ choice, agents, model, disabled, onModel, generation, maker }: {
  choice: ChatAgentChoice; agents: readonly ChatAgentOption[]; model?: StudioAgentModelId; disabled: boolean; onModel?: (id: StudioAgentModelId) => void;
  generation?: GenerationMakerPick; maker: GenerationMaker | null;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('chat');
  useEffect(() => {
    const show = (event: Event) => {
      const asked = (event as CustomEvent<{ tab?: unknown }>).detail?.tab;
      setTab(panelTabs().find((known) => known === asked) ?? 'chat');
      setOpen(true);
    };
    window.addEventListener(MODEL_PANEL_EVENT, show);
    return () => window.removeEventListener(MODEL_PANEL_EVENT, show);
  }, []);
  const openChange = (next: boolean) => {
    setOpen(next);
    if (next && generation && panelTabs().includes(generation.kind)) setTab(generation.kind);
    if (!next) setTab('chat');
  };
  const other = choice.value === PIREEL_CHAT_AGENT ? undefined : agents.find(agent => agent.id === choice.value);
  const offered = chatAgents()?.pireelModels?.();
  const models = offered
    ? offered.flatMap(id => STUDIO_AGENT_MODELS.filter(item => item.id === id))
    : STUDIO_AGENT_MODELS;
  model ??= choice.model;
  const current = models.find(item => item.id === model);
  const localCurrent = other ? currentLocalModel(other, choice.agentModel) : undefined;
  const label = t('chatGen.whoEdits');
  const who = other
    ? localCurrent ? `${other.name} · ${localCurrent.name}` : other.name
    : current ? `Pireel · ${current.label}` : t('chatGen.pireelAgent');
  const shown = choice.effort && choice.pickEffort && choice.effort !== 'high' ? `${who} · ${t(`chatGen.effort.${choice.effort}`)}` : who;
  const modelName = other ? localCurrent?.name ?? other.name : current?.label ?? t('chatGen.pireelAgent');
  const close = () => openChange(false);
  const pickPireel = (id: StudioAgentModelId) => {
    if (!other && onModel) onModel(id);
    else choice.pick(PIREEL_CHAT_AGENT, id);
    close();
  };
  const groups: Group[] = [
    {
      id: PIREEL_CHAT_AGENT, name: t('chatGen.pireelAgent'), connected: true,
      rows: models.map(item => ({ agent: PIREEL_CHAT_AGENT, id: item.id, name: item.label, detail: version(item), checked: !other && model === item.id, pick: () => pickPireel(item.id) })),
    },
    ...agents.filter(usable).map((agent): Group => ({
      id: agent.id, name: agent.name, icon: agent.icon, connected: true,
      rows: agent.models?.length
        ? agent.models.map(item => ({
          agent: agent.id, id: item.id, name: item.name, ...(item.description ? { hint: item.description } : {}),
          checked: other?.id === agent.id && localCurrent?.id === item.id,
          pick: () => { choice.pick(agent.id, item.id); close(); },
        }))
        : [{ agent: agent.id, id: '', name: t('chatGen.modelPanel.defaultModel'), checked: other?.id === agent.id, pick: () => { choice.pick(agent.id); close(); } }],
    })),
    ...agents.filter(agent => !usable(agent)).map(agent => offlineGroup(agent, choice, close)),
  ];
  return <Popover.Root modal open={open && !disabled} onOpenChange={openChange}>
    {maker ? <Popover.Trigger asChild><button type="button" disabled={disabled} data-generation-maker={generation?.value ?? ''} aria-label={t('chatGen.maker', { name: maker.name })} title={maker.name}
      className="text-ink-3 hover:text-ink hover:bg-line data-[state=open]:bg-panel-2 data-[state=open]:text-ink inline-flex h-7 min-w-[3.75rem] max-w-40 shrink items-center gap-1 whitespace-nowrap rounded-md px-1 text-[11px] disabled:opacity-50">
      <MakerFace maker={maker} /><ChevronDown size={12} data-maker-caret="" className="hidden shrink-0 @[16rem]:block" />
    </button></Popover.Trigger>
    : <Popover.Trigger asChild><button type="button" disabled={disabled} aria-label={`${label}: ${shown}`} title={shown} className="text-ink-3 hover:text-ink hover:bg-panel-2 inline-flex h-7 min-w-0 max-w-40 shrink items-center gap-1.5 rounded-md px-1.5 text-[11px] disabled:opacity-50">
      <span aria-hidden className="relative flex size-3.5 shrink-0 items-center justify-center">
        {other ? other.icon && <img src={other.icon} alt="" className={agentIconClass(other.icon)} /> : <BrandMark size={14} variant="adaptive" />}
        {other && other.status !== 'connected' && <span className={cn('ring-panel absolute -bottom-0.5 -right-0.5 size-1.5 rounded-full ring-1', DOT[other.status])} />}
      </span>
      <span className="truncate">{modelName}</span><ChevronDown size={12} className="shrink-0" />
    </button></Popover.Trigger>}
    <Popover.Portal><Popover.Content side="top" align="center" sideOffset={8} collisionPadding={12} aria-label={label} data-model-panel="" className="studio-scope bg-panel border-popup-line z-[100] w-[22rem] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border shadow-xl">
      <ModelPanel choice={choice} groups={groups} agents={agents} close={close} tab={tab} onTab={setTab} />
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}

function ModelPanel({ choice, groups, agents, close, tab, onTab }: { choice: ChatAgentChoice; groups: readonly Group[]; agents: readonly ChatAgentOption[]; close: () => void; tab: Tab; onTab: (tab: Tab) => void }) {
  const tabs = panelTabs();
  const [query, setQuery] = useState('');
  const picked = useAgentGenerationModels();
  const [lists, setLists] = useState<Partial<Record<AgentGenerationKind, GenerationModel[]>>>({});
  const dreamina = useDreamina(tab === 'chat' ? null : dreaminaKindOf(tab));
  const local = useLocalSpeech();
  useEffect(() => {
    if ((tab !== 'image' && tab !== 'video') || lists[tab]) return;
    let live = true;
    const kind = tab;
    void fetchGenerationModels(kind).then((list) => list, () => []).then((list) => { if (live) setLists((now) => ({ ...now, [kind]: list })); });
    return () => { live = false; };
  }, [tab, lists]);
  const loadingRow = <div role="option" aria-selected={false} aria-disabled="true" className="text-ink-4 px-2.5 py-1.5 text-xs">{t('chatGen.agentModelsLoading')}</div>;
  const generationGroups = (kind: AgentGenerationKind): Group[] => {
    const list = lists[kind];
    const saved = picked[agentModelKey(kind)];
    const own = ownGenerationAgent(saved);
    const chosen = list?.find((item) => item.id === saved) ?? null;
    const pick = (id: string | null) => { void pickAgentGenerationModels({ [agentModelKey(kind)]: id }).catch(() => undefined); };
    const elsewhere = !!own || !!dreaminaModelOf(saved);
    const row = (id: string | null, name: string): Row => ({ agent: PIREEL_CHAT_AGENT, id: id ?? 'auto', name, checked: !elsewhere && (chosen?.id ?? null) === id, pick: () => pick(id) });
    const makers = agents.filter((agent) => generatesOwn(agent.id, kind));
    const ownRows = (agent: ChatAgentOption): Row[] => {
      const value = ownGenerationValue(agent.id);
      return [{ agent: agent.id, id: value, name: ownGenerator(agent.id, kind).name ?? agent.name, checked: saved === value, pick: () => pick(value) }];
    };
    return [
      ...makers.filter(usable).map((agent): Group => ({ id: agent.id, name: agent.name, icon: agent.icon, connected: true, rows: ownRows(agent) })),
      ...(dreamina.available ? [dreaminaGroup(dreamina, kind, saved, pick, loadingRow)] : []),
      { id: PIREEL_CHAT_AGENT, name: 'Pireel', connected: true, rows: [row(null, t('chatGen.agentModelAuto')), ...(list ?? []).map((item) => row(item.id, item.name))] },
      ...makers.filter((agent) => !usable(agent)).map((agent) => offlineGroup(agent, choice, close)),
    ];
  };
  const soundGroups = (kind: SoundKind): Group[] => {
    const key = agentModelKey(kind);
    const saved = picked[key];
    const pick = (id: string) => { void pickAgentGenerationModels({ [key]: id }).catch(() => undefined); };
    const mine = dreaminaModelOf(saved);
    const listed = dreamina.state?.status === 'connected' ? dreamina.models('audio') : undefined;
    const onThisComputer = kind === 'speech' && local.available;
    const pireel = isPireelSoundModel(kind, saved) ? saved : (mine && (!listed || listed.some((model) => model.id === mine && model.audio === kind))) || (onThisComputer && localSpeechModelOf(saved)) ? null : defaultPireelSoundModel(kind);
    return [
      ...(dreamina.available ? [dreaminaGroup(dreamina, kind, saved, pick, loadingRow)] : []),
      { id: PIREEL_CHAT_AGENT, name: 'Pireel', connected: true, rows: pireelSoundModels(kind).map((item): Row => ({ agent: PIREEL_CHAT_AGENT, id: item.id, name: item.name, checked: pireel === item.id, pick: () => pick(item.id) })) },
      ...(onThisComputer ? [localGroup(local, saved, pick)] : []),
    ];
  };
  const all = tab === 'chat' ? groups : tab === 'speech' || tab === 'music' ? soundGroups(tab) : generationGroups(tab);
  const shown = filtered(all, query);
  const twoLevel = all.length > 1 && !query.trim();
  const [view, setView] = useState<{ tab: Tab; id: string } | null>(null);
  const fallback = all.find((group) => group.rows.some((row) => row.checked)) ?? all[0];
  const showing = (view?.tab === tab ? all.find((group) => group.id === view.id) : undefined) ?? fallback;
  const showAgent = (id: string) => setView({ tab, id });
  const loading = (tab === 'image' || tab === 'video') && !lists[tab];
  const pickTab = (next: Tab) => { onTab(next); setQuery(''); setView(null); };
  const agentsRef = useRef<HTMLDivElement>(null);
  const modelsRef = useRef<HTMLDivElement>(null);
  const focusAfterTab = useRef(false);
  const optionsIn = (list: HTMLElement | null) => [...(list?.querySelectorAll<HTMLButtonElement>('button[role="option"]:not(:disabled)') ?? [])];
  const selectedIn = (list: HTMLButtonElement[]) => list.find((option) => option.getAttribute('aria-selected') === 'true');
  const move = (option: HTMLButtonElement) => {
    option.focus();
    option.scrollIntoView?.({ block: 'nearest' });
  };
  useEffect(() => {
    if (!focusAfterTab.current || loading) return;
    const models = optionsIn(modelsRef.current);
    const agents = optionsIn(agentsRef.current);
    const target = models.length ? selectedIn(models) ?? models[0] : selectedIn(agents);
    if (!target) return;
    focusAfterTab.current = false;
    target.focus();
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const agents = optionsIn(agentsRef.current);
    const models = optionsIn(modelsRef.current);
    const active = document.activeElement as HTMLButtonElement | null;
    const inAgents = !!active && agents.includes(active);
    const inModels = !!active && models.includes(active);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const list = inAgents ? agents : inModels || models.length ? models : agents;
      if (!list.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const at = active ? list.indexOf(active) : -1;
      const next = list[at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length]!;
      move(next);
      if (list === agents && next.dataset.modelAgent) showAgent(next.dataset.modelAgent);
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (event.target instanceof HTMLInputElement) return;
    if (inAgents && event.key === 'ArrowRight') {
      event.preventDefault();
      const target = selectedIn(models) ?? models[0];
      if (target) move(target);
      return;
    }
    if (inModels && agents.length && event.key === 'ArrowLeft') {
      event.preventDefault();
      const target = selectedIn(agents);
      if (target) move(target);
      return;
    }
    if (tabs.length > 1) {
      event.preventDefault();
      focusAfterTab.current = true;
      pickTab(tabs[(tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]!);
    }
  };
  const modelRow = (row: Row) => tab === 'chat'
    ? <ModelRow key={row.id} row={row} attrs={{ 'data-model-option': `${row.agent}:${row.id}` }} />
    : <ModelRow key={row.id} row={row} attrs={{ 'data-composer-model-option': row.id }} />;
  const column = 'overflow-y-auto p-1';
  return <div onKeyDown={onKeyDown} className="flex h-[min(22rem,60vh)] flex-col">
    {tabs.length > 1 && <div role="tablist" className="border-line flex shrink-0 gap-1 border-b px-2 py-1.5">
      {tabs.map((key) => <button key={key} type="button" role="tab" data-model-tab={key} aria-selected={key === tab} onClick={() => pickTab(key)}
        className={cn('rounded-sm px-2 py-1 text-[11.5px] leading-none transition-colors', key === tab ? 'bg-panel-2 text-ink' : 'text-ink-3 hover:text-ink')}>
        {t(`chatGen.modelPanel.tab.${key}`)}
      </button>)}
    </div>}
    <div className="border-line shrink-0 border-b px-2 py-1">
      <Input autoFocus data-model-search="" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t('chatGen.modelPanel.search')} placeholder={t('chatGen.modelPanel.search')}
        className="h-7 rounded-none border-0 bg-transparent px-1 text-[12.5px] shadow-none focus-visible:ring-0 md:text-[12.5px] dark:bg-transparent" />
    </div>
    {twoLevel && showing
      ? <div className="flex min-h-0 flex-1">
        <div className="border-line flex w-36 shrink-0 border-r">
          <div ref={agentsRef} role="listbox" aria-label={t('chatGen.modelPanel.agents')} className={cn('min-w-0 flex-1 shadow-none!', column)}>
            {all.map((group) => <AgentRow key={group.id} group={group} shown={group.id === showing.id} onShow={() => showAgent(group.id)} />)}
          </div>
        </div>
        <div ref={modelsRef} role="listbox" aria-label={showing.name} data-model-list={tab} className={cn('min-w-0 flex-1 shadow-none!', column)}>
          {showing.rows.map(modelRow)}
          {loading && showing.id === PIREEL_CHAT_AGENT && loadingRow}
          {showing.body ?? (!showing.connected && <div className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
            {showing.status && <span className="text-ink-4 min-w-0 flex-1 truncate">{chatAgentStatusLabel(showing.status)}</span>}
            {showing.action}
          </div>)}
        </div>
      </div>
      : <div ref={modelsRef} role="listbox" aria-label={t(`chatGen.modelPanel.tab.${tab}`)} data-model-list={tab} className={cn('min-h-0 flex-1', column)}>
        {shown.map((group) => <div key={group.id} role="group" aria-label={group.name}>
          <GroupHeader group={group} />
          {group.rows.map(modelRow)}
          {loading && group.id === PIREEL_CHAT_AGENT && loadingRow}
        </div>)}
      </div>}
    {tab === 'chat' && choice.effort && choice.pickEffort && <div className="border-line flex items-center gap-2 border-t px-3 py-2">
      <span className="text-ink-3 flex-1 text-[11px]">{t('chatGen.effort')}</span>
      {CHAT_AGENT_EFFORTS.map((level) => <button key={level} type="button" data-model-effort={level} aria-pressed={choice.effort === level} title={t(`chatGen.effortHint.${level}`)} onClick={() => choice.pickEffort?.(level)}
        className={cn('rounded-md px-2 py-1 text-[11px]', choice.effort === level ? 'bg-panel-2 text-ink' : 'text-ink-3 hover:text-ink')}>
        {t(`chatGen.effort.${level}`)}
      </button>)}
    </div>}
  </div>;
}

export const LOCAL_GROUP = 'local';

const sizeOf = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

const amountOf = (received: number, total: number): string => (total >= 1e9 ? `${(received / 1e9).toFixed(1)} / ${(total / 1e9).toFixed(1)} GB` : `${Math.round(received / 1e6)} / ${Math.max(1, Math.round(total / 1e6))} MB`);

function localGroup(view: LocalSpeechView, saved: string | null | undefined, pick: (id: string) => void): Group {
  const value = localSpeechValue();
  const installed = view.state?.status === 'installed';
  const model = LOCAL_SPEECH_MODELS[0]!;
  return {
    id: LOCAL_GROUP, name: t('chatGen.local.title'), connected: true,
    rows: [{ agent: LOCAL_GROUP, id: value, name: model.name, detail: t('chatGen.local.detail'), checked: saved === value, pick: () => (installed ? pick(value) : askLocalSpeech()) }],
    body: <LocalSpeechBody view={view} picked={saved === value} />,
  };
}

function LocalSpeechBody({ view, picked }: { view: LocalSpeechView; picked: boolean }) {
  const state = view.state;
  if (!state) return null;
  const quiet = 'text-ink-3 hover:text-ink shrink-0 px-1.5 py-0.5 text-[11px] font-normal';
  if (state.status === 'installed') {
    const remove = async () => {
      if (!(await confirm({ title: t('chatGen.local.removeConfirm'), tone: 'danger', confirmLabel: t('chatGen.local.remove') }))) return;
      await removeLocalSpeech();
    };
    return <div data-local-speech="installed" className="flex items-start gap-2 px-2.5 pt-1.5">
      <p data-local-speech-tradeoff="" className="text-ink-4 min-w-0 flex-1 text-[11px] leading-snug">{t('chatGen.local.tradeoff')}</p>
      <Button type="button" variant="ghost" size="sm" data-local-speech-remove="" onClick={() => void remove()} className={quiet}>{t('chatGen.local.remove')}</Button>
    </div>;
  }
  if (state.status === 'downloading') {
    const received = Math.min(state.received ?? 0, state.bytes);
    const percent = state.bytes ? Math.floor((received / state.bytes) * 100) : 0;
    const unpacking = received >= state.bytes;
    return <div data-local-speech="downloading" className="space-y-1.5 px-2.5 pt-2 text-[11px]">
      <div role="progressbar" aria-label={t('chatGen.local.download')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="bg-panel-2 h-1 overflow-hidden rounded-sm">
        <div className="bg-ink-3 h-full rounded-sm transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <div className="flex items-center gap-2">
        <span data-local-speech-progress="" className="text-ink-4 min-w-0 flex-1 tabular-nums">{unpacking ? t('chatGen.local.preparing') : t('chatGen.local.downloading', { amount: amountOf(received, state.bytes), percent })}</span>
        {unpacking ? null : <Button type="button" variant="ghost" size="sm" data-local-speech-cancel="" onClick={cancelLocalSpeech} className={quiet}>{t('chatGen.local.cancel')}</Button>}
      </div>
    </div>;
  }
  if (state.status === 'failed') {
    return <div data-local-speech="failed" className="space-y-1.5 px-2.5 pt-2 text-[11px]">
      <p role="alert" className="text-destructive leading-snug">{t(`chatGen.local.failed.${state.failure ?? 'offline'}`)}</p>
      <Button type="button" variant="secondary" size="sm" data-local-speech-download="" onClick={downloadLocalSpeech} className="h-7 px-3 text-[12px]">{t('chatGen.local.retry')}</Button>
    </div>;
  }
  if (state.status !== 'missing' || (!view.asked && !picked)) return null;
  return <div data-local-speech="prompt" className="space-y-1.5 px-2.5 pt-2 text-[11px] leading-snug">
    <p className="text-ink-2">{t('chatGen.local.about')}</p>
    <p data-local-speech-tradeoff="" className="text-ink-3">{t('chatGen.local.tradeoff')}</p>
    <p className="text-ink-4">{t('chatGen.local.size', { size: sizeOf(state.bytes) })}</p>
    <Button type="button" variant="primary" size="sm" data-local-speech-download="" onClick={downloadLocalSpeech} className="h-7 px-3 text-[12px]">{t('chatGen.local.download')}</Button>
  </div>;
}

export const DREAMINA_GROUP = 'dreamina';

function dreaminaGroup(view: DreaminaView, kind: GenerationPickKind, saved: string | null | undefined, pick: (id: string) => void, loadingRow: ReactNode): Group {
  const state = view.state;
  const connected = state?.status === 'connected';
  const source = dreaminaKindOf(kind);
  const list = connected ? view.models(source)?.filter((model) => source !== 'audio' || model.audio === kind) : undefined;
  return {
    id: DREAMINA_GROUP, name: dreaminaName(state?.region), connected,
    ...(view.icon ? { icon: view.icon } : {}),
    ...(connected ? {} : { status: state?.status === 'signed-out' ? 'signed-out' as const : 'unknown' as const }),
    rows: (list ?? []).map((model): Row => {
      const value = dreaminaValue(model.id);
      return { agent: DREAMINA_GROUP, id: value, name: model.name, ...(model.vip ? { detail: t('chatGen.dreamina.vip') } : {}), checked: saved === value, pick: () => pick(value) };
    }),
    body: <DreaminaBody view={view} loading={connected && !list ? loadingRow : null} />,
  };
}

function DreaminaBody({ view, loading }: { view: DreaminaView; loading: ReactNode }) {
  const state = view.state;
  if (!state) return null;
  if (state.status === 'connected') {
    const account = state.account;
    const facts = [account?.name, account?.credits ? t('chatGen.dreamina.credits', { credits: account.credits }) : undefined].filter(Boolean).join(' · ');
    return <>
      {loading}
      <div data-dreamina-account="" className="bg-panel border-line sticky bottom-0 mt-1 flex items-center gap-2 border-t px-2.5 pt-1.5 text-[11px]">
        <span className="text-ink-4 min-w-0 flex-1 truncate" title={facts}>{facts}</span>
        <Button type="button" variant="ghost" size="sm" data-dreamina-signout="" onClick={view.disconnect} className="text-ink-3 hover:text-ink shrink-0 px-1.5 py-0.5 text-[11px] font-normal">{t('chatGen.dreamina.signOut')}</Button>
      </div>
    </>;
  }
  return <DreaminaConnect view={view} />;
}

function AgentRow({ group, shown, onShow }: { group: Group; shown: boolean; onShow: () => void }) {
  const current = group.rows.some((row) => row.checked);
  return <button type="button" role="option" aria-selected={shown} data-model-agent={group.id} data-connected={String(group.connected)} {...(current ? { 'data-model-agent-current': '' } : {})} onClick={onShow}
    className={cn('hover:bg-panel-2 focus-visible:bg-panel-2 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs outline-none', shown ? 'bg-panel-2 text-ink' : 'text-ink-2')}>
    <span className={cn('flex min-w-0 flex-1 items-center gap-1.5', !group.connected && 'opacity-50')}>
      <span aria-hidden className="flex size-3.5 shrink-0 items-center justify-center">
        {group.id === PIREEL_CHAT_AGENT ? <BrandMark size={14} variant="adaptive" /> : group.id === LOCAL_GROUP ? <Laptop size={14} /> : group.icon && <img src={group.icon} alt="" className={agentIconClass(group.icon)} />}
      </span>
      <span className="truncate">{group.name}</span>
    </span>
    {current
      ? <Check size={12} className="shrink-0" />
      : !group.connected && group.status && <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT[group.status])} />}
  </button>;
}

function GroupHeader({ group }: { group: Group }) {
  return <div data-model-agent={group.id} data-connected={String(group.connected)} className="flex items-center gap-2 px-2.5 pb-1 pt-2 text-[11px]">
    <span className={cn('text-ink-3 flex min-w-0 flex-1 items-center gap-1.5', !group.connected && 'opacity-50')}>
      {group.icon && <img src={group.icon} alt="" className={agentIconClass(group.icon, 'shrink-0')} />}
      <span className="truncate">{group.name}</span>
      {group.status && <span className="text-ink-4 ml-auto shrink-0">{chatAgentStatusLabel(group.status)}</span>}
    </span>
    {group.action}
  </div>;
}

function ModelRow({ row, attrs }: { row: Row; attrs: Record<string, string> }) {
  return <button type="button" role="option" aria-selected={row.checked} title={row.hint} {...attrs} onClick={row.pick}
    className="hover:bg-panel-2 focus-visible:bg-panel-2 text-ink flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs outline-none">
    <span className="min-w-0 flex-1 truncate">{row.name}</span>
    {row.detail && <span className="text-ink-4 max-w-[45%] shrink-0 truncate text-[11px]">{row.detail}</span>}
    {row.checked ? <Check size={14} className="shrink-0" /> : <span aria-hidden className="w-3.5 shrink-0" />}
  </button>;
}

function AgentActionButton({ agentId, kind, runAction, cancel }: {
  agentId: string; kind: 'connect' | 'install'; runAction: (agentId: string) => Promise<void>; cancel?: (agentId: string) => void;
}) {
  const [running, setRunning] = useState(false);
  const live = useRef(true);
  const opRef = useRef(0);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const run = () => {
    const id = ++opRef.current;
    setRunning(true);
    void runAction(agentId).catch(() => undefined).finally(() => { if (live.current && opRef.current === id) setRunning(false); });
  };
  const stop = () => {
    opRef.current += 1;
    cancel?.(agentId);
    if (live.current) setRunning(false);
  };
  const attrs = kind === 'connect' ? { 'data-model-connect': agentId } : { 'data-model-install': agentId };
  return <span className="inline-flex shrink-0 items-center gap-1">
    <button type="button" {...attrs} disabled={running} onClick={run} className="text-ink-2 hover:bg-panel-2 hover:text-ink inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] disabled:opacity-60">
      {running && <Spinner className="size-3" />}{t(kind === 'connect' ? 'chatGen.modelPanel.connect' : 'chatGen.modelPanel.install')}
    </button>
    {running && cancel && <button type="button" data-model-cancel={agentId} onClick={stop} className="text-ink-3 hover:bg-panel-2 hover:text-ink shrink-0 rounded-md px-1.5 py-0.5 text-[11px]">
      {t('chatGen.modelPanel.cancel')}
    </button>}
  </span>;
}
