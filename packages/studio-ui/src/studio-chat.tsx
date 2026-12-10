"use client";

import type { StudioAgentModelId } from '@pireel/studio-engine/agent-models';
import type { PlaybookSnapshot } from "@pireel/studio-engine/project-brand-metadata";
import type { StudioGenerationType } from "@pireel/studio-ui/shell-context";
import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { X, MessageSquarePlus, History, Loader2 } from "lucide-react";
import type { StudioToolResult } from "@pireel/studio-engine/prompts";
import type { Composition } from "@pireel/studio-engine/composition";
import type { LocalAssetIndexEntry } from "@pireel/studio-engine/project-dto";
import { ChatAgentChoiceContext, chatAgents, chosenChatAgent, PIREEL_CHAT_AGENT, type ChatAgents, rememberChatAgent, rememberChatAgentModel, rememberChatEffort, rememberChatModel, rememberedChatAgent, rememberedChatAgentModel, rememberedChatEffort, rememberedChatModel, useChatAgentOptions, type ChatAgentBox, type ChatAgentControls, type ChatAgentEffort, type ChatAgentRender } from "@pireel/studio-ui/chat-agents";
import { renderToolPart } from "@pireel/studio-ui/chat-tool-parts";
import { renderTextWithElementPills } from "@pireel/studio-ui/chat-format";
import { ChatAgentComposer } from "@pireel/studio-ui/chat-agent-composer";
import { chatAgentMessage } from "@pireel/studio-ui/chat-agent-message";
import { EditingStart } from "@pireel/studio-ui/editing-skills";
import { footageToEdit } from "@pireel/studio-ui/agent-startup";
import { resolveEditingRunConfig } from "@pireel/studio-engine/editing-run-config";
import type { ComposerHandle } from "@pireel/studio-ui/chat-composer";
import { t } from "@pireel/studio-ui/i18n";
import type { StudioElementRef } from "@pireel/studio-ui/chat-local-asset-mention";

export type { StudioElementRef } from "@pireel/studio-ui/chat-local-asset-mention";

export interface AttachedTimelineFrame {
  id: string;
  atSec: number;
  fps: number;
  dataUrl: string;
  width: number;
  height: number;
}

export interface PendingTimelineFrame {
  id: string;
  atSec: number;
  fps: number;
}

export type StudioChatDraftPart =
  | { type: "text"; text: string }
  | { type: "timeline-frame"; frame: AttachedTimelineFrame };

export interface StudioChatHandle {
  insertElementPill(el: StudioElementRef | null): void;
  clearElementPills(): void;
  send(text: string): void;
  insertText(text: string): void;
  focusInput(): void;
  beginTimelineFrameCapture(frame: PendingTimelineFrame): void;
  resolveTimelineFrameCapture(frame: AttachedTimelineFrame): void;
  failTimelineFrameCapture(id: string): void;
  beginGeneration(kind: StudioGenerationType, prompt?: string): void;
  insertMention(el: StudioElementRef): void;
}

export interface StudioChatProps {
  coverScene?: import('@pireel/studio-ui/cover-scene').CoverScene | null;
  onOpenCover?: () => void;
  projectCover?: import('@pireel/studio-ui/project-cover').ProjectCover | null;
  onApplyCover?: (cover: import('@pireel/studio-ui/project-cover').ProjectCover) => Promise<void>;
  coverApplying?: boolean;
  projectId?: string;
  localAssetIndex?: readonly LocalAssetIndexEntry[];
  runTool: (toolId: string, input: Record<string, unknown>) => Promise<StudioToolResult>;
  elements: StudioElementRef[];
  getComp?: () => Composition;
  getDocument?: () => import('@pireel/studio-engine/composition').EditorDocumentV2;
  projectBrand?: PlaybookSnapshot | null;
  onProjectBrand?: (brand: PlaybookSnapshot | null) => void;
  startPrompt?: string | null;
  onStartPromptSent?: () => void;
  projectEdited?: boolean;
  editingSkills?: readonly string[];
  onEditingSkills?: (ids: string[]) => void;
  timelineFramePickActive?: boolean;
  timelineFramePickBusy?: boolean;
  timelineFramePickAvailable?: boolean;
  onTimelineFramePickActiveChange?: (active: boolean) => void;
  onClose?: () => void;
  onInsertMedia?: (asset: { type: 'image' | 'video'; url: string; label?: string }) => void;
  onUseAudio?: (url: string, label?: string) => void;
  onAddFilesToProject?: (files: File[]) => Promise<ProjectFileAdded[]>;
  host?: StudioChatHost;
}

export interface StudioChatHost {
  Conversation: ChatAgents['Conversation'];
  agent: string | null;
  pick(agentId: string): void;
}

export type ProjectFileAdded =
  | { assetId: string; kind: 'video' | 'audio' | 'image'; label: string; durationSec?: number }
  | { kind: 'file'; label: string; path: string };

export const StudioChat = memo(
  forwardRef<StudioChatHandle, StudioChatProps>(function StudioChat(
    {
      projectId,
      projectCover,
      coverScene,
      onOpenCover,
      onApplyCover,
      coverApplying,
      localAssetIndex,
      runTool,
      elements,
      getComp,
      getDocument,
      startPrompt,
      onStartPromptSent,
      projectEdited,
      projectBrand,
      onProjectBrand,
      editingSkills,
      onEditingSkills,
      timelineFramePickActive = false,
      timelineFramePickBusy = false,
      timelineFramePickAvailable = false,
      onTimelineFramePickActiveChange,
      onClose,
      onInsertMedia,
      onAddFilesToProject,
      onUseAudio,
      host,
    },
    ref,
  ) {
    const [histOpen, setHistOpen] = useState(false);
    const agentOptions = useChatAgentOptions();
    const [rememberedAgent, setChatAgent] = useState(() => (projectId ? rememberedChatAgent(projectId) : PIREEL_CHAT_AGENT));
    useEffect(() => {
      if (host || !projectId || chosenChatAgent(projectId)) return;
      let live = true;
      void chatAgents()?.lastAgent?.(projectId).then((agentId) => {
        if (live && agentId && !chosenChatAgent(projectId)) setChatAgent(agentId);
      }, (error) => console.error('[chat] the agent of the saved chat could not be read:', error));
      return () => { live = false; };
    }, [host, projectId]);
    const chatAgent = host ? host.agent ?? PIREEL_CHAT_AGENT : rememberedAgent;
    const otherAgent = chatAgent !== PIREEL_CHAT_AGENT && agentOptions.some((option) => option.id === chatAgent && (!host || option.status !== 'missing')) ? chatAgent : null;
    const Conversation = (host ?? chatAgents())?.Conversation;
    const Unavailable = chatAgents()?.Unavailable;
    const ownPireel = chatAgents()?.pireelModels?.() ?? null;
    const [pickedPireelModel, setPickedPireelModel] = useState<StudioAgentModelId | null>(() => rememberedChatModel());
    const pireelModel = ownPireel ? (pickedPireelModel && ownPireel.includes(pickedPireelModel) ? pickedPireelModel : ownPireel[0]) : undefined;
    const hostAgent = otherAgent ?? (ownPireel && (!host || chatAgent === PIREEL_CHAT_AGENT) ? PIREEL_CHAT_AGENT : null);
    const [localPicks, setLocalPicks] = useState<Record<string, string | null>>({});
    const localPicked = otherAgent ? (otherAgent in localPicks ? localPicks[otherAgent] : rememberedChatAgentModel(otherAgent)) ?? undefined : undefined;
    const localModels = otherAgent ? agentOptions.find((option) => option.id === otherAgent)?.models : undefined;
    const localModel = localPicked && (!localModels?.length || localModels.some((item) => item.id === localPicked)) ? localPicked : undefined;
    const shown = !!(hostAgent && Conversation && projectId);
    const pickChatAgent = (agentId: string, model?: string) => {
      setHistOpen(false);
      if (host) host.pick(agentId);
      else {
        setChatAgent(agentId);
        if (projectId) rememberChatAgent(projectId, agentId);
      }
      if (!model) return;
      if (agentId !== PIREEL_CHAT_AGENT) {
        rememberChatAgentModel(agentId, model);
        setLocalPicks((now) => ({ ...now, [agentId]: model }));
        return;
      }
      const pireel = ownPireel?.find((id) => id === model);
      if (pireel) {
        rememberChatModel(pireel);
        setPickedPireelModel(pireel);
      }
    };
    const hostComposerRef = useRef<ComposerHandle | null>(null);
    const [hostControls, setHostControls] = useState<ChatAgentControls | null>(null);
    const hostBoxRef = useRef<ChatAgentBox | null>(null);
    const hostSendRef = useRef<(text: string) => void>(() => {});
    hostSendRef.current = (text) => {
      const box = hostBoxRef.current;
      if (!box?.ready || box.busy || !text.trim()) return;
      box.send(chatAgentMessage([{ type: 'text', text }], { elements }));
    };
    const hostEditingSkills = resolveEditingRunConfig({ brand: projectBrand, skills: editingSkills }).skills;
    const hostFootage = footageToEdit(getDocument?.());
    const hostEmpty = (box: ChatAgentBox) => {
      if (projectEdited || !onEditingSkills || !hostFootage) return null;
      const blocked = !hostEditingSkills.length ? t("chatGen.turnOnASkill") : "";
      const start = () => box.send(chatAgentMessage([{ type: 'text', text: t("chatGen.editWithSwitches") }], { elements, firstEdit: true }));
      return <EditingStart value={hostEditingSkills} onChange={onEditingSkills} busy={box.busy || !box.ready} blocked={blocked} onStart={start} />;
    };
    const hostComposer = (box: ChatAgentBox) => {
      hostBoxRef.current = box;
      return <ChatAgentComposer
        box={box}
        projectId={projectId}
        methodsRef={hostComposerRef}
        elements={elements}
        projectBrand={projectBrand}
        onProjectBrand={onProjectBrand}
        timelineFramePickActive={timelineFramePickActive}
        timelineFramePickBusy={timelineFramePickBusy}
        timelineFramePickAvailable={timelineFramePickAvailable}
        onTimelineFramePickActiveChange={onTimelineFramePickActiveChange}
        onAddFilesToProject={onAddFilesToProject}
      />;
    };
    const hostRender: ChatAgentRender = {
      toolCard: (step, key) => renderToolPart({
        type: `tool-${step.name}`,
        state: step.state === 'running' ? 'input-available' : step.state === 'error' ? 'output-error' : 'output-available',
        input: step.input,
        ...(step.output !== undefined ? { output: step.output } : {}),
        ...(step.error ? { errorText: step.error } : {}),
      }, key, {
        coverScene,
        onOpenCover,
        generation: {
          onInsertMedia,
          onUseAudio,
          onApplyCover,
          appliedCoverKey: projectCover?.key,
          coverDisabled: !!coverApplying,
          onGenerateCover: onOpenCover,
          onUseAsReference: (mention) => {
            hostComposerRef.current?.beginGeneration("image");
            hostComposerRef.current?.insertMention(mention);
          },
          onRegenerate: (intent, prompt) => hostComposerRef.current?.beginGeneration(intent, prompt),
        },
        onLocate: (sec) => void runTool("seek", { toSec: sec }),
        getComp,
        localAssetIndex,
        projectId,
      }),
      userText: (text) => renderTextWithElementPills(text, elements),
      fill: (text) => hostComposerRef.current?.setText(text),
    };

    const [effort, setEffort] = useState<ChatAgentEffort>(() => rememberedChatEffort());
    const pickEffort = (next: ChatAgentEffort) => {
      rememberChatEffort(next);
      setEffort(next);
    };
    const agentChoice = useMemo(() => ({ value: otherAgent ?? PIREEL_CHAT_AGENT, pick: pickChatAgent, ...(pireelModel ? { model: pireelModel } : {}), ...(localPicked ? { agentModel: localPicked } : {}), ...(hostAgent ? { effort, pickEffort } : {}) }), [host, otherAgent, projectId, pireelModel, localPicked, ownPireel, hostAgent, effort]); // eslint-disable-line react-hooks/exhaustive-deps

    useImperativeHandle(
      ref,
      () => ({
        insertElementPill: (el) => hostComposerRef.current?.insertElementPill(el),
        clearElementPills: () => hostComposerRef.current?.clearElementPills(),
        send: (text) => hostSendRef.current(text),
        insertText: (text) => hostComposerRef.current?.insertText(text),
        focusInput: () => hostComposerRef.current?.focusInput(),
        beginTimelineFrameCapture: (frame) => hostComposerRef.current?.beginTimelineFrameCapture(frame),
        resolveTimelineFrameCapture: (frame) => hostComposerRef.current?.resolveTimelineFrameCapture(frame),
        failTimelineFrameCapture: (id) => hostComposerRef.current?.failTimelineFrameCapture(id),
        beginGeneration: (intent, prompt) => hostComposerRef.current?.beginGeneration(intent, prompt),
        insertMention: (el) => hostComposerRef.current?.insertMention(el),
      }),
      [],
    );

    return (
      <ChatAgentChoiceContext.Provider value={agentOptions.length ? agentChoice : null}>
      <div
        data-block-selection-keep
        data-cap-keep
        className="bg-canvas flex h-full min-h-0 w-full min-w-0 flex-col"
      >
        <div className="bg-panel text-ink-3 relative flex h-8 shrink-0 items-center gap-1.5 px-3 text-[12px]">
          <span className="truncate">{otherAgent ? agentOptions.find((option) => option.id === otherAgent)?.name : shown ? t("chatGen.pireelAgent") : t("chatGen.chat")}</span>
          <div className="ml-auto flex items-center gap-0.5">
            {shown && hostControls?.history && (
              <button
                type="button"
                className="hover:bg-panel-2 hover:text-ink inline-flex h-6 w-6 items-center justify-center rounded"
                onClick={() => setHistOpen((v) => !v)}
                title={t("chatGen.conversationHistory")}
                aria-label={t("chatGen.conversationHistory")}
              >
                <History size={13} />
              </button>
            )}
            {shown && hostControls && (
              <button
                type="button"
                disabled={!hostControls.canReset || (hostControls.busy && !hostControls.history)}
                className="hover:bg-panel-2 hover:text-ink inline-flex h-6 w-6 items-center justify-center rounded disabled:pointer-events-none disabled:opacity-30"
                onClick={hostControls.reset}
                title={hostControls.canReset ? t("chatGen.newConversation") : t("chatGen.alreadyNewConversation")}
                aria-label={t("chatGen.newConversation")}
              >
                <MessageSquarePlus size={14} />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                className="hover:bg-panel-2 hover:text-ink inline-flex h-6 w-6 items-center justify-center rounded"
                onClick={onClose}
                title={t("chatGen.closeChat")}
                aria-label={t("chatGen.closeChat")}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {histOpen && shown && hostControls?.history && (
            <div className="border-popup-line bg-panel absolute right-2 top-full z-20 mt-1 max-h-[50vh] w-[260px] overflow-y-auto rounded-md border shadow-md">
              {hostControls.history.chats.map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => {
                    hostControls.history?.open(chat.id);
                    setHistOpen(false);
                  }}
                  className={`hover:bg-panel-2/20 flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] ${chat.id === hostControls.history?.activeId ? "bg-panel-2/35" : ""}`}
                >
                  <span className="text-ink min-w-0 flex-1 truncate">{chat.title || t("chatGen.newConversation")}</span>
                  {chat.busy && <Loader2 size={12} className="text-ink-3 shrink-0 animate-spin" aria-label={t("chatGen.agentStatus.working")} />}
                </button>
              ))}
            </div>
          )}
        </div>

        {shown && Conversation && hostAgent && projectId
          ? <Conversation projectId={projectId} agentId={hostAgent} {...(hostAgent === PIREEL_CHAT_AGENT ? (pireelModel ? { model: pireelModel } : {}) : localModel ? { model: localModel } : {})} startPrompt={startPrompt} onStartPromptSent={onStartPromptSent} composer={hostComposer} empty={hostEmpty} render={hostRender} effort={effort} onControls={setHostControls} />
          : chatAgents()?.loaded() === false
            ? <div className="text-ink-4 flex flex-1 items-center justify-center"><Loader2 size={16} className="animate-spin" /></div>
            : Unavailable
              ? <Unavailable onPick={(agentId) => pickChatAgent(agentId)} />
              : <p role="status" className="text-ink-3 flex flex-1 items-center justify-center px-6 text-center text-[13px]">{t("chatGen.noAgent")}</p>}
      </div>
      </ChatAgentChoiceContext.Provider>
    );
  }),
);
