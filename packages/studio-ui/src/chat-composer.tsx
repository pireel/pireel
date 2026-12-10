"use client";

import { toast } from '@pireel/ui/toast';
import { ChatModelPicker } from '@pireel/studio-ui/chat-model-picker';
import type { StudioAgentModelId } from '@pireel/studio-engine/agent-models';


import { useImperativeHandle, useRef, useState } from "react";
import { Popover } from "radix-ui";
import { loadGenerationParams, saveGenerationParams, useGenerationModels, withKnownModel } from '@pireel/studio-ui/generation-settings';
import { AtSign, ArrowUp, Square, Sparkles, Paperclip, Plus, Film, Image as ImageIcon, Layers, Music, FileText, Sheet, WandSparkles, X } from "lucide-react";
import { EffectsWallDialog } from "@pireel/studio-ui/effects-wall-dialog";
import { SkillIcon } from "@pireel/studio-ui/skill-icon";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@pireel/ui/dropdown-menu";
import { MediaViewer } from "@pireel/ui/media-viewer";
import type { PendingAttachment } from "@pireel/studio-ui/chat-agent-attachments";
import type { ChatQuote } from "@pireel/studio-ui/chat-quotes";
import type { ChatSkillOption } from "@pireel/studio-ui/chat-agents";
import { matchingSkills, neighbourGroup, shownSkillOrder, skillListKey, skillToken, slashQuery, type SkillGroup } from "@pireel/studio-ui/chat-skills";
import { keepRowInView, SkillPanel } from "@pireel/studio-ui/chat-skill-panel";
import { workSurfaceTitle } from "@pireel/studio-ui/work-surfaces";
import { chatModeOf, generationCall, type ChatGenerationRequest, type ChatMode, type GenerationIntent, type GenerationParams } from "@pireel/studio-ui/chat-generation-intent";
import { ChatModePicker } from "@pireel/studio-ui/chat-mode-picker";
import { GenerationCreditsBadge, GenerationDurationChip, GenerationSettingsChip, GenerationVoiceChip, useMakerChoices, usePicturedSettings, useSoundSettings } from "@pireel/studio-ui/chat-generation-params";
import { GenerationReferenceSlots, referenceSupport, useGenerationReferences, type ReferenceFileAdded } from "@pireel/studio-ui/chat-generation-references";
import { pickImageModel } from "@pireel/studio-engine/image-generation-settings";
import type { ChatAgentAttachment } from "@pireel/studio-ui/chat-agents";
import { useAgentGenerationModels } from "@pireel/studio-ui/agent-generation-choice";
import { agentModelKey, ownGenerationAgent, pireelSoundModels } from "@pireel/studio-engine/agent-generation-models";
import { dreaminaModelOf } from "@pireel/studio-engine/dreamina";
import { useEffect } from "react";
import type { ChatStatus } from "ai";
import {
  STUDIO_CREATE_SKILL_ACTION,
  type StudioMetaAction,
} from "@pireel/studio-engine/skill-actions";
import {
  TriggerPopover,
  type TriggerPopoverHandle,
  type TriggerPopoverPickContext,
} from "@pireel/ui/trigger-popover";
import type { StudioScenarioSkillId } from "@pireel/studio-engine/scenario-skills";
import { ChatSkillPicker } from "@pireel/studio-ui/chat-skill-picker";
import { ProjectBrandMenuGroup } from '@pireel/studio-ui/project-brand-summary';
import {
  appendChatPillRemoveIcon,
  CHAT_ACTION_PILL_CLASS,
  CHAT_PILL_CLASS,
  CHAT_PILL_ICON_CLASS,
  CHAT_PILL_LABEL_CLASS,
  makeElementPill,
  makeSkillPill,
} from "@pireel/studio-ui/chat-format";
import { mentionCategoryOf } from "@pireel/studio-ui/chat-local-asset-mention";
import { t } from "@pireel/studio-ui/i18n";
import type {
  AttachedTimelineFrame,
  PendingTimelineFrame,
  StudioChatDraftPart,
  StudioChatProps,
  StudioElementRef,
} from "@pireel/studio-ui/studio-chat";
import type { StudioGenerationType, StudioScenarioSkillOption } from "@pireel/studio-ui/shell-context";
import {
  ChatTimelineFramePicker,
  formatTimelineFrameTime,
} from "@pireel/studio-ui/chat-timeline-frame-picker";

const noopTimelineFramePick = () => {};

export interface ComposerSkills {
  options: readonly ChatSkillOption[] | null;
  load(): void;
}

const PILL_SELECTOR = "[data-ref-id], [data-timeline-frame-id], [data-studio-action], [data-chat-skill]";

function caretIn(root: HTMLElement): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return range.collapsed && root.contains(range.startContainer) ? range : null;
}

function textBeforeCaret(root: HTMLElement): string | null {
  const caret = caretIn(root);
  if (!caret) return null;
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(caret.startContainer, caret.startOffset);
  const draft = document.createElement("div");
  draft.appendChild(range.cloneContents());
  draft.querySelectorAll(PILL_SELECTOR).forEach((node) => node.replaceWith("\uFFFC"));
  draft.querySelectorAll("br").forEach((node) => node.replaceWith("\n"));
  return draft.textContent ?? "";
}

function skillNames(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-chat-skill]"), (pill) => pill.dataset.chatSkill ?? "").filter(Boolean);
}

const sameNames = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((name, index) => name === b[index]);

export interface ComposerHandle {
  insertElementPill(el: StudioElementRef | null): void;
  clearElementPills(): void;
  insertText(text: string): void;
  setText(text: string): void;
  applySkillPrompt(prompt: string | null): void;
  beginCreateSkill(input: { label: string; prompt: string }): void;
  clearStudioAction(): void;
  focusInput(): void;
  beginTimelineFrameCapture(frame: PendingTimelineFrame): void;
  resolveTimelineFrameCapture(frame: AttachedTimelineFrame): void;
  failTimelineFrameCapture(id: string): void;
  beginGeneration(kind: StudioGenerationType | GenerationIntent, prompt?: string): void;
  insertMention(el: StudioElementRef): void;
  placeSkill(option: ChatSkillOption): void;
}

export function Composer({
  placeholder,
  status,
  elements,
  skillId,
  scenarioSkills,
  onOpenSkillMarket,
  onCreateScenarioSkill,
  onDeleteScenarioSkill,
  projectBrand,
  onProjectBrand,
  onPickSkill,
  agentModel,
  onPickAgentModel,
  timelineFramePickActive,
  timelineFramePickBusy,
  timelineFramePickAvailable,
  onTimelineFramePickActiveChange,
  onSubmit,
  onGenerate,
  onStop,
  queueWhileBusy = false,
  methodsRef,
  attachments,
  quotes,
  skills,
  onAddReferenceFiles,
}: {
  onAddReferenceFiles?: (files: File[]) => Promise<readonly ReferenceFileAdded[]>;
  skills?: ComposerSkills;
  quotes?: {
    items: readonly ChatQuote[];
    onRemove: (id: string) => void;
  };
  attachments?: {
    items: readonly PendingAttachment[];
    onAdd: (files: File[]) => void;
    onRemove: (id: string) => void;
    preparing?: boolean;
  };
  agentModel?: StudioAgentModelId;
  onPickAgentModel?: (id: StudioAgentModelId) => void;
  placeholder: string;
  status: ChatStatus;
  elements: StudioElementRef[];
  skillId?: StudioScenarioSkillId;
  scenarioSkills?: readonly StudioScenarioSkillOption[];
  onOpenSkillMarket?: () => void;
  onCreateScenarioSkill?: () => void;
  onDeleteScenarioSkill?: (id: string) => Promise<void>;
  onPickSkill?: (id: StudioScenarioSkillId) => void;
  projectBrand?: StudioChatProps["projectBrand"];
  onProjectBrand?: StudioChatProps["onProjectBrand"];
  timelineFramePickActive: boolean;
  timelineFramePickBusy: boolean;
  timelineFramePickAvailable: boolean;
  onTimelineFramePickActiveChange?: StudioChatProps["onTimelineFramePickActiveChange"];
  onSubmit: (
    parts: StudioChatDraftPart[],
    options?: { studioAction?: StudioMetaAction; references?: readonly ChatAgentAttachment[] },
  ) => boolean | Promise<boolean>;
  onGenerate?: (request: ChatGenerationRequest, references: readonly ChatAgentAttachment[]) => boolean | Promise<boolean>;
  onStop: () => void;
  queueWhileBusy?: boolean;
  methodsRef: React.MutableRefObject<ComposerHandle | null>;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const refPopoverRef = useRef<TriggerPopoverHandle>(null);
  const savedSelectionRef = useRef<Range | null>(null);
  const suggestedSkillPromptRef = useRef<string | null>(null);
  const timelineFramesRef = useRef<Map<string, AttachedTimelineFrame | null>>(
    new Map(),
  );
  const [empty, setEmpty] = useState(true);
  const [timelineFrameCount, setTimelineFrameCount] = useState(0);
  const [studioActionActive, setStudioActionActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ChatMode>("chat");
  const intent: GenerationIntent | null = mode === "chat" ? null : mode;
  const [genParams, setGenParams] = useState<GenerationParams>({});
  useEffect(() => {
    if (intent) saveGenerationParams(genParams, intent);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saved under the mode they were chosen in
  }, [genParams]);
  const genModels = useGenerationModels(intent === "image" || intent === "video" ? intent : null, (models) => setGenParams((p) => withKnownModel(p, models)));
  const pictured = intent === "image" || intent === "video" ? intent : null;
  const makers = useAgentGenerationModels();
  const maker = pictured ? makers[agentModelKey(pictured)] : undefined;
  const ownMaker = !!ownGenerationAgent(maker) || !!dreaminaModelOf(maker);
  const makerChoices = useMakerChoices(pictured, maker);
  useEffect(() => {
    if (maker && !ownMaker) setGenParams((p) => (p.modelId === maker ? p : { ...p, modelId: maker }));
  }, [maker, ownMaker]);
  const picturedSettings = usePicturedSettings(pictured, genParams, genModels, makerChoices, setGenParams);
  const soundKind = intent === "speech" || intent === "music" ? intent : null;
  const sound = useSoundSettings(soundKind, soundKind ? makers[agentModelKey(soundKind)] : undefined, genParams, setGenParams);
  const [textLength, setTextLength] = useState(0);
  const overLimit = !!sound?.textMax && textLength > sound.textMax;
  const support = referenceSupport(pictured ?? "image", maker, makerChoices, pictured === "image" ? pickImageModel(genModels, genParams.modelId) : genParams.modelId ?? genModels[0]?.id);
  const refs = useGenerationReferences(pictured, support, onAddReferenceFiles);
  const refsRef = useRef(refs);
  refsRef.current = refs;
  const isBusy = submitting || status === "streaming" || status === "submitted";
  const quoted = !!quotes?.items.length;
  const skilled = !!skills;
  const [pickedSkills, setPickedSkills] = useState<readonly string[]>([]);
  const [slash, setSlash] = useState<string | null>(null);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashActive, setSlashActive] = useState(0);
  const [slashKeyed, setSlashKeyed] = useState(0);
  const [skillSearch, setSkillSearch] = useState<string | null>(null);
  const [groupJump, setGroupJump] = useState<{ key: SkillGroup; n: number } | null>(null);
  const [previewing, setPreviewing] = useState<ChatSkillOption | null>(null);
  const [effectsWallOpen, setEffectsWallOpen] = useState(false);
  const composingRef = useRef(false);
  const slashListRef = useRef<HTMLDivElement>(null);
  const skillButtonRef = useRef<HTMLButtonElement>(null);
  const searchCaretRef = useRef<Range | null>(null);
  const searchOpen = skilled && skillSearch !== null;
  const slashOpen = skilled && !searchOpen && slash !== null && !slashDismissed;
  const skillQuery = searchOpen ? skillSearch : slashOpen ? slash : null;
  const skillMatches = skillQuery === null || !skills?.options ? [] : shownSkillOrder(matchingSkills(skills.options, skillQuery, pickedSkills));
  const slashWasOpen = useRef(false);
  useEffect(() => {
    if (slashOpen && !slashWasOpen.current) skills?.load();
    slashWasOpen.current = slashOpen;
  }, [slashOpen, skills]);
  useEffect(() => {
    setSlashActive(0);
    setSlashKeyed((n) => n + 1);
    if (slash === null) setSlashDismissed(false);
  }, [slash]);
  useEffect(() => {
    if (!slashKeyed) return;
    const list = slashListRef.current?.querySelector<HTMLElement>("[data-skill-scroll]");
    const row = list?.querySelector<HTMLElement>("[data-active]");
    if (list && row) keepRowInView(list, row);
  }, [slashKeyed]);
  function jumpGroup(step: 1 | -1): boolean {
    const key = neighbourGroup(skillMatches, slashActive, step);
    if (!key) return false;
    setGroupJump((current) => ({ key, n: (current?.n ?? 0) + 1 }));
    return true;
  }
  function moveSlashActive(index: number) {
    setSlashActive(index);
    setSlashKeyed((n) => n + 1);
  }
  useEffect(() => {
    if (!searchOpen) return;
    const away = (event: MouseEvent) => {
      if (previewing) return;
      const target = event.target as Node | null;
      if (target && (slashListRef.current?.contains(target) || skillButtonRef.current?.contains(target))) return;
      closeSkillSearch();
    };
    document.addEventListener("mousedown", away, true);
    return () => document.removeEventListener("mousedown", away, true);
  });
  const brandShown = !!onProjectBrand || projectBrand !== undefined;
  const referenceTarget = pictured ? refs.dropTarget() : null;
  const takesFiles = pictured ? !!referenceTarget && !!onAddReferenceFiles : !!attachments;
  function addFiles(files: File[]) {
    if (pictured) {
      if (referenceTarget && onAddReferenceFiles) void refs.addFiles(referenceTarget, files);
      return;
    }
    attachments?.onAdd(files);
  }

  function syncSlash() {
    const el = editorRef.current;
    if (!el || composingRef.current) return;
    const before = textBeforeCaret(el);
    setSlash(before === null ? null : slashQuery(before));
  }

  function takeSlashQuery(root: HTMLElement, query: string): Range | null {
    const typed = `/${query}`;
    const caret = caretIn(root) ?? savedSelectionRef.current;
    let node: Node | null = null;
    let offset = 0;
    if (caret && root.contains(caret.startContainer)) {
      if (caret.startContainer.nodeType === Node.TEXT_NODE) {
        node = caret.startContainer;
        offset = caret.startOffset;
      } else {
        const before = caret.startContainer.childNodes[caret.startOffset - 1];
        if (before?.nodeType === Node.TEXT_NODE) {
          node = before;
          offset = before.textContent?.length ?? 0;
        }
      }
    }
    const text = node?.textContent ?? "";
    if (!node || offset < typed.length || text.slice(offset - typed.length, offset) !== typed) return null;
    node.textContent = text.slice(0, offset - typed.length) + text.slice(offset);
    const at = document.createRange();
    at.setStart(node, offset - typed.length);
    at.collapse(true);
    return at;
  }

  function placeSkillPill(option: ChatSkillOption, at: Range | null) {
    const root = editorRef.current;
    if (!root || skillNames(root).includes(option.name)) return;
    const pill = makeSkillPill(option.name, option.title, () => removePillNode(pill));
    root.focus({ preventScroll: true });
    if (at && root.contains(at.startContainer)) {
      at.deleteContents();
      at.insertNode(pill);
    } else {
      root.appendChild(pill);
    }
    const caret = document.createRange();
    caret.setStartAfter(pill);
    caret.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(caret);
    savedSelectionRef.current = caret.cloneRange();
    setSlashDismissed(false);
    recomputeEmpty();
  }

  function placeSkillPrompt(prompt: NonNullable<ChatSkillOption["prompt"]>, at: Range | null) {
    const root = editorRef.current;
    if (!root) return;
    root.focus({ preventScroll: true });
    const node = document.createTextNode(prompt.text);
    if (at && root.contains(at.startContainer)) {
      at.deleteContents();
      at.insertNode(node);
    } else {
      root.appendChild(node);
    }
    let prev = node.previousSibling;
    while (prev?.nodeType === Node.TEXT_NODE && !prev.textContent) prev = prev.previousSibling;
    const lead = prev && prev.nodeName !== "BR" && !(prev.nodeType === Node.TEXT_NODE && /\s$/.test(prev.textContent ?? "")) ? " " : "";
    let next = node.nextSibling;
    while (next?.nodeType === Node.TEXT_NODE && !next.textContent) next = next.nextSibling;
    const trail = next?.nodeType === Node.TEXT_NODE && /^\s/.test(next.textContent ?? "") ? "" : " ";
    node.textContent = lead + prompt.text + trail;
    const from = prompt.blank ? prompt.text.indexOf(prompt.blank) : -1;
    const range = document.createRange();
    range.setStart(node, lead.length + (from < 0 ? prompt.text.length : from));
    range.setEnd(node, lead.length + (from < 0 ? prompt.text.length : from + prompt.blank!.length));
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    savedSelectionRef.current = range.cloneRange();
    setSlashDismissed(false);
    recomputeEmpty();
  }

  function placeSkill(option: ChatSkillOption, at: Range | null) {
    if (option.prompt) placeSkillPrompt(option.prompt, at);
    else placeSkillPill(option, at);
  }

  function pickSlashSkill(option: ChatSkillOption) {
    const root = editorRef.current;
    if (!root || slash === null) return;
    placeSkill(option, takeSlashQuery(root, slash));
  }

  function openSkillSearch() {
    const root = editorRef.current;
    if (!root || !skills) return;
    rememberEditorSelection();
    const saved = savedSelectionRef.current;
    searchCaretRef.current = saved && root.contains(saved.startContainer) ? saved.cloneRange() : null;
    setSlashActive(0);
    setSkillSearch("");
    skills.load();
  }

  function returnToEditor(at: Range | null) {
    const root = editorRef.current;
    if (!root) return;
    if (!at || !root.contains(at.startContainer)) {
      focusEditorAtEnd(root);
      return;
    }
    root.focus({ preventScroll: true });
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(at);
    savedSelectionRef.current = at.cloneRange();
  }

  function closeSkillSearch() {
    const at = searchCaretRef.current;
    searchCaretRef.current = null;
    setSkillSearch(null);
    returnToEditor(at);
  }

  function pickSearchedSkill(option: ChatSkillOption) {
    const at = searchCaretRef.current;
    searchCaretRef.current = null;
    setSkillSearch(null);
    placeSkill(option, at);
  }

  function returnFromPreview(event: Event) {
    event.preventDefault();
    const field = slashListRef.current?.querySelector<HTMLInputElement>("[data-skill-search]");
    if (field) field.focus({ preventScroll: true });
    else returnToEditor(savedSelectionRef.current);
  }

  function pickSkill(option: ChatSkillOption) {
    if (searchOpen) pickSearchedSkill(option);
    else pickSlashSkill(option);
  }

  function recomputeEmpty() {
    syncSlash();
    const el = editorRef.current;
    if (!el) return;
    const names = skillNames(el);
    setPickedSkills((current) => (sameNames(current, names) ? current : names));
    const visibleDraft = el.cloneNode(true) as HTMLElement;
    visibleDraft.querySelectorAll("[data-studio-action]").forEach((node) => node.remove());
    const isEmpty = (visibleDraft.textContent ?? "").length === 0;
    setTextLength([...ordinaryDraftText(el)].length);
    if (
      isEmpty &&
      (el.innerHTML === "<br>" || el.innerHTML === "<div><br></div>")
    )
      el.innerHTML = "";
    setEmpty(isEmpty);
  }

  function rememberEditorSelection() {
    const root = editorRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (root.contains(range.startContainer))
      savedSelectionRef.current = range.cloneRange();
  }

  function serializeToParts(): StudioChatDraftPart[] {
    const el = editorRef.current;
    if (!el) return [];
    const out: StudioChatDraftPart[] = [];
    let buf = "";
    let afterSkill = false;
    const flushText = () => {
      if (!buf) return;
      out.push({ type: "text", text: buf });
      buf = "";
    };
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent ?? "";
        if (afterSkill && text && !/^\s/.test(text)) buf += " ";
        if (text) afterSkill = false;
        buf += text;
        return;
      }
      if (!(node instanceof HTMLElement)) return;
      if (afterSkill) buf += " ";
      afterSkill = false;
      if (node.dataset.studioAction) return;
      if (node.dataset.timelineFrameId) {
        const timelineFrame = timelineFramesRef.current.get(
          node.dataset.timelineFrameId,
        );
        if (timelineFrame) {
          flushText();
          out.push({ type: "timeline-frame", frame: timelineFrame });
        }
        return;
      }
      if (node.dataset.chatSkill) {
        if (buf && !/\s$/.test(buf)) buf += " ";
        buf += skillToken(node.dataset.chatSkill, node.title || node.dataset.chatSkill);
        afterSkill = true;
        return;
      }
      if (node.dataset.refId) {
        buf += `@${node.dataset.refId}`;
        return;
      }
      if (node.tagName === "BR") {
        buf += "\n";
        return;
      }
      if (
        (node.tagName === "DIV" || node.tagName === "P") &&
        buf &&
        !buf.endsWith("\n")
      )
        buf += "\n";
      node.childNodes.forEach(walk);
    };
    el.childNodes.forEach(walk);
    flushText();
    return out;
  }

  function hasLoadingTimelineFrame(): boolean {
    return !!editorRef.current?.querySelector(
      '[data-timeline-frame-state="loading"]',
    );
  }

  function syncTimelineFrameCount() {
    const root = editorRef.current;
    if (!root) {
      timelineFramesRef.current.clear();
      setTimelineFrameCount(0);
      return;
    }
    const pills = root.querySelectorAll<HTMLElement>(
      "[data-timeline-frame-id]",
    );
    const liveIds = new Set(
      Array.from(pills, (pill) => pill.dataset.timelineFrameId).filter(Boolean),
    );
    for (const id of timelineFramesRef.current.keys())
      if (!liveIds.has(id)) timelineFramesRef.current.delete(id);
    setTimelineFrameCount(pills.length);
  }

  function clear() {
    const el = editorRef.current;
    if (el) {
      const actionPill = el.querySelector<HTMLElement>("[data-studio-action]");
      if (actionPill) {
        actionPill.remove();
        el.replaceChildren(actionPill, document.createTextNode(" "));
      } else {
        el.innerHTML = "";
      }
      el.focus();
    }
    timelineFramesRef.current.clear();
    hideTimelineFrameHoverPreview();
    savedSelectionRef.current = null;
    suggestedSkillPromptRef.current = null;
    setTimelineFrameCount(0);
    setPickedSkills([]);
    setEmpty(true);
    setTextLength(0);
    refsRef.current.clear();
  }

  function replaceEditorText(text: string) {
    const root = editorRef.current;
    if (!root) return;
    root.replaceChildren();
    if (text) root.appendChild(document.createTextNode(`${text} `));
    focusEditorAtEnd(root);
  }

  function focusEditorAtEnd(root: HTMLElement) {
    recomputeEmpty();
    root.focus();
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    savedSelectionRef.current = range.cloneRange();
  }

  function applyTemplate(prompt: string) {
    suggestedSkillPromptRef.current = null;
    replaceEditorText(prompt);
    editorRef.current?.focus();
  }

  function ordinaryDraftText(root: HTMLElement): string {
    const draft = root.cloneNode(true) as HTMLElement;
    draft
      .querySelectorAll(PILL_SELECTOR)
      .forEach((node) => node.remove());
    return (draft.textContent ?? "").trim();
  }

  function replaceSuggestedSkillPrompt(root: HTMLElement, text: string) {
    const automaticPills = Array.from(
      root.querySelectorAll<HTMLElement>("[data-ref-id][data-auto]"),
    );
    root.replaceChildren();
    for (const pill of automaticPills) {
      root.appendChild(pill);
      root.appendChild(document.createTextNode(" "));
    }
    if (text) root.appendChild(document.createTextNode(`${text} `));
    focusEditorAtEnd(root);
  }

  async function fireSubmit() {
    if (intent && onGenerate) return fireGenerate(intent, onGenerate);
    if (submitting || (isBusy && !queueWhileBusy)) return;
    if (hasLoadingTimelineFrame()) {
      return;
    }
    const parts = serializeToParts();
    const firstText = parts.findIndex((part) => part.type === "text");
    let lastText = -1;
    for (let index = parts.length - 1; index >= 0; index--) {
      if (parts[index]!.type === "text") {
        lastText = index;
        break;
      }
    }
    const firstTextPart = firstText >= 0 ? parts[firstText] : undefined;
    const lastTextPart = lastText >= 0 ? parts[lastText] : undefined;
    if (firstTextPart?.type === "text")
      firstTextPart.text = firstTextPart.text.trimStart();
    if (lastTextPart?.type === "text")
      lastTextPart.text = lastTextPart.text.trimEnd();
    const final = parts.filter(
      (part) => part.type !== "text" || part.text.length > 0,
    );
    if (!final.length && !attachments?.items.length && !quoted) return;
    const references = pictured ? refs.shown() : [];
    if (overLimit) return;
    const studioAction = currentStudioAction();
    const options = { ...(studioAction ? { studioAction } : {}), ...(references.length ? { references } : {}) };
    setSubmitting(true);
    try {
      const accepted = Object.keys(options).length
        ? await onSubmit(final, options)
        : await onSubmit(final);
      if (accepted) clear();
    } finally {
      setSubmitting(false);
    }
  }

  async function fireGenerate(kind: GenerationIntent, generate: NonNullable<typeof onGenerate>) {
    if (submitting || overLimit || hasLoadingTimelineFrame()) return;
    const prompt = serializeToParts().map((part) => (part.type === "text" ? part.text : "")).join("").trim();
    if (!prompt) return;
    const line = picturedSettings ? picturedSettings.line : sound ? sound.line : genParams;
    const references = pictured ? refs.sent() : {};
    if (references.videoTask && !references.sourceVideo) {
      toast.error(t("chatGen.sourceVideoNeeded"));
      return;
    }
    const request = generationCall(kind, prompt, line, references);
    setSubmitting(true);
    try {
      if (await generate(request, pictured ? refs.shown() : [])) clear();
    } finally {
      setSubmitting(false);
    }
  }

  function consumeTriggerQuery(trigger: string) {
    const root = editorRef.current;
    const sel = window.getSelection();
    if (!root || !sel) return;

    const removeFromNode = (node: Node, caretOffset: number): boolean => {
      if (node.nodeType !== Node.TEXT_NODE || !root.contains(node))
        return false;
      const text = node.textContent ?? "";
      const triggerIdx = text.slice(0, caretOffset).lastIndexOf(trigger);
      if (triggerIdx < 0) return false;
      const query = text.slice(triggerIdx + trigger.length, caretOffset);
      if (/\s/.test(query)) return false;
      node.textContent = text.slice(0, triggerIdx) + text.slice(caretOffset);
      const next = document.createRange();
      next.setStart(node, triggerIdx);
      next.collapse(true);
      sel.removeAllRanges();
      sel.addRange(next);
      savedSelectionRef.current = next.cloneRange();
      return true;
    };

    if (sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (removeFromNode(range.startContainer, range.startOffset)) return;
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Node[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i]!;
      if (removeFromNode(node, node.textContent?.length ?? 0)) return;
    }
  }

  function insertPillAtCursor(span: HTMLElement) {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    const sp = document.createTextNode(" ");
    let range: Range | null = null;
    const saved = savedSelectionRef.current;
    if (saved && el.contains(saved.startContainer)) range = saved.cloneRange();
    else if (
      sel &&
      sel.rangeCount > 0 &&
      el.contains(sel.getRangeAt(0).startContainer)
    )
      range = sel.getRangeAt(0).cloneRange();
    el.focus({ preventScroll: true });
    if (range) {
      range.deleteContents();
      range.insertNode(span);
      span.parentNode?.insertBefore(sp, span.nextSibling);
      const after = document.createRange();
      after.setStartAfter(sp);
      after.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(after);
      savedSelectionRef.current = after.cloneRange();
    } else {
      el.appendChild(span);
      el.appendChild(sp);
      const after = document.createRange();
      after.setStartAfter(sp);
      after.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(after);
      savedSelectionRef.current = after.cloneRange();
    }
  }

  function focusAfterPill(span: HTMLElement) {
    const root = editorRef.current;
    if (!root || !span.isConnected) return;
    root.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    const spacer = span.nextSibling;
    if (spacer?.nodeType === Node.TEXT_NODE)
      range.setStart(spacer, spacer.textContent?.length ?? 0);
    else range.setStartAfter(span);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    savedSelectionRef.current = range.cloneRange();
  }

  function removePillNode(pill: HTMLElement) {
    const root = editorRef.current;
    if (!root) return;
    const next = pill.nextSibling;
    if (
      next?.nodeType === Node.TEXT_NODE &&
      next.textContent?.startsWith(" ")
    ) {
      next.textContent = next.textContent.slice(1);
      if (!next.textContent) next.remove();
    }
    pill.remove();
    recomputeEmpty();
  }

  function currentStudioAction(): StudioMetaAction | null {
    return editorRef.current?.querySelector(
      `[data-studio-action="${STUDIO_CREATE_SKILL_ACTION}"]`,
    )
      ? STUDIO_CREATE_SKILL_ACTION
      : null;
  }

  function clearStudioAction() {
    const pill = editorRef.current?.querySelector<HTMLElement>("[data-studio-action]");
    if (pill) removePillNode(pill);
    setStudioActionActive(false);
  }

  function makeStudioActionPill(label: string): HTMLSpanElement {
    const pill = document.createElement("span");
    pill.contentEditable = "false";
    pill.dataset.studioAction = STUDIO_CREATE_SKILL_ACTION;
    pill.className = CHAT_ACTION_PILL_CLASS;
    pill.title = label;

    const icon = document.createElement("span");
    icon.className = `${CHAT_PILL_ICON_CLASS} text-accent-ink`;
    icon.textContent = "✦";
    pill.appendChild(icon);

    const text = document.createElement("span");
    text.className = CHAT_PILL_LABEL_CLASS;
    text.textContent = label;
    pill.appendChild(text);
    appendChatPillRemoveIcon(pill, t("chatGen.skill.create.remove"), clearStudioAction);
    return pill;
  }

  function makeEditableElementPill(el: StudioElementRef, auto = false) {
    const pill = makeElementPill(el, {
      auto,
      onRemove: () => removePillNode(pill),
    });
    return pill;
  }

  function removeTimelineFramePill(id: string) {
    const root = editorRef.current;
    if (!root) return;
    const pill = findTimelineFramePill(root, id);
    if (!pill) return;
    removePillNode(pill);
    timelineFramesRef.current.delete(id);
    hideTimelineFrameHoverPreview(id);
    syncTimelineFrameCount();
  }

  function pickElement(
    el: StudioElementRef,
    context: TriggerPopoverPickContext,
  ) {
    const root = editorRef.current;
    if (root && findElementPill(root, el.id, false)) {
      if (context.source === "trigger") consumeTriggerQuery("@");
      recomputeEmpty();
      return;
    }
    if (context.source === "trigger") consumeTriggerQuery("@");
    insertPillAtCursor(makeEditableElementPill(el));
    recomputeEmpty();
  }

  useImperativeHandle(
    methodsRef,
    () => ({
      insertElementPill: (el: StudioElementRef | null) => {
        const root = editorRef.current;
        if (!root) return;
        root.querySelectorAll("[data-auto]").forEach((n) => {
          const next = n.nextSibling;
          if (
            next &&
            next.nodeType === Node.TEXT_NODE &&
            next.textContent === " "
          )
            next.remove();
          n.remove();
        });
        if (el) {
          if (!findElementPill(root, el.id)) {
            root.appendChild(makeEditableElementPill(el, true));
            root.appendChild(document.createTextNode(" "));
          }
        }
        recomputeEmpty();
      },
      clearElementPills: () => {
        const root = editorRef.current;
        if (!root) return;
        root
          .querySelectorAll("[data-ref-id], [data-timeline-frame-id]")
          .forEach((node) => {
            const next = node.nextSibling;
            if (
              next?.nodeType === Node.TEXT_NODE &&
              next.textContent?.startsWith(" ")
            ) {
              next.textContent = next.textContent.slice(1);
            }
            node.remove();
          });
        timelineFramesRef.current.clear();
        hideTimelineFrameHoverPreview();
        syncTimelineFrameCount();
        recomputeEmpty();
      },
      setText: (text: string) => {
        suggestedSkillPromptRef.current = null;
        replaceEditorText(text);
      },
      applySkillPrompt: (prompt: string | null) => {
        const root = editorRef.current;
        if (!root) return;
        const currentText = ordinaryDraftText(root);
        const previousPrompt = suggestedSkillPromptRef.current;
        const hasStructuredDraft = !!root.querySelector(
          "[data-ref-id]:not([data-auto]), [data-timeline-frame-id], [data-studio-action], [data-chat-skill]",
        );
        const canReplace =
          !hasStructuredDraft &&
          (!currentText || (!!previousPrompt && currentText === previousPrompt));
        if (!canReplace) {
          suggestedSkillPromptRef.current = null;
          return;
        }
        const nextPrompt = prompt?.trim() || "";
        suggestedSkillPromptRef.current = nextPrompt || null;
        replaceSuggestedSkillPrompt(root, nextPrompt);
      },
      beginCreateSkill: ({ label, prompt }) => {
        const root = editorRef.current;
        if (!root) return;
        root.innerHTML = "";
        suggestedSkillPromptRef.current = null;
        root.appendChild(makeStudioActionPill(label));
        root.appendChild(document.createTextNode(` ${prompt} `));
        setStudioActionActive(true);
        recomputeEmpty();
        root.focus();
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(root);
          range.collapse(false);
          selection.removeAllRanges();
          selection.addRange(range);
          savedSelectionRef.current = range.cloneRange();
        }
      },
      clearStudioAction,
      placeSkill: (option: ChatSkillOption) => {
        placeSkill(option, null);
        const root = editorRef.current;
        if (root && document.activeElement !== root) focusEditorAtEnd(root);
      },
      insertText: (text: string) => {
        const root = editorRef.current;
        if (!root) return;
        root.appendChild(document.createTextNode(`${text} `));
        recomputeEmpty();
        root.focus();
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(root);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      },
      focusInput: () => {
        const root = editorRef.current;
        if (!root) return;
        root.focus();
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(root);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      },
      beginTimelineFrameCapture: (pendingFrame) => {
        const root = editorRef.current;
        if (!root) return;
        timelineFramesRef.current.set(pendingFrame.id, null);
        const pill = makeTimelineFramePill(
          pendingFrame,
          () => timelineFramesRef.current.get(pendingFrame.id) ?? null,
          () => removeTimelineFramePill(pendingFrame.id),
        );
        insertPillAtCursor(pill);
        syncTimelineFrameCount();
        recomputeEmpty();
      },
      resolveTimelineFrameCapture: (nextFrame) => {
        const root = editorRef.current;
        if (!root) return;
        const pill = findTimelineFramePill(root, nextFrame.id);
        if (!pill) return;
        timelineFramesRef.current.set(nextFrame.id, nextFrame);
        pill.dataset.timelineFrameState = "ready";
        rebuildTimelineFramePill(pill, nextFrame, () =>
          removeTimelineFramePill(nextFrame.id),
        );
        focusAfterPill(pill);
      },
      failTimelineFrameCapture: (id) => {
        removeTimelineFramePill(id);
      },
      insertMention: (el) => {
        const root = editorRef.current;
        const existing = root ? findElementPill(root, el.id, false) : null;
        if (existing) {
          focusAfterPill(existing);
          return;
        }
        insertPillAtCursor(makeEditableElementPill(el));
        recomputeEmpty();
      },
      beginGeneration: (kind, prompt) => {
        clear();
        const next = chatModeOf(kind);
        setMode(next);
        setGenParams(next === "chat" ? {} : loadGenerationParams(next));
        if (prompt) {
          suggestedSkillPromptRef.current = null;
          replaceEditorText(prompt);
        }
        editorRef.current?.focus();
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  function handleKeyDown(e: React.KeyboardEvent) {
    if (slashOpen && !e.nativeEvent.isComposing && e.keyCode !== 229 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const action = skillListKey(e.key, slashActive, skillMatches.length);
      if (action && (action.kind !== "group" || jumpGroup(action.step))) {
        e.preventDefault();
        e.stopPropagation();
        if (action.kind === "close") setSlashDismissed(true);
        else if (action.kind === "move") moveSlashActive(action.active);
        else if (action.kind === "pick") pickSlashSkill(skillMatches[action.index]!);
        return;
      }
    }
    if (e.key !== "Enter") return;
    if (e.nativeEvent.isComposing) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      e.preventDefault();
      document.execCommand("insertLineBreak");
      return;
    }
    e.preventDefault();
    void fireSubmit();
  }

  return (
    <>
      <div data-composer-top="" className="mb-1.5 flex items-center gap-1">
        <ChatModePicker
          editorRef={editorRef}
          mode={mode}
          disabled={isBusy}
          onChange={(next) => {
            if (next === mode) return;
            clear();
            setMode(next);
            setGenParams(next === "chat" ? {} : loadGenerationParams(next));
            editorRef.current?.focus();
          }}
        />
      </div>
      <div
        className={`border-line bg-panel-2/35 focus-within:border-ink-4 relative rounded-md border transition-colors ${dragging ? "border-accent bg-accent/5" : ""}`}
        onDragOver={takesFiles ? (e) => { if (!Array.from(e.dataTransfer.types).includes("Files")) return; e.preventDefault(); setDragging(true); } : undefined}
        onDragLeave={takesFiles ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); } : undefined}
        onDrop={takesFiles ? (e) => {
          const files = Array.from(e.dataTransfer.files);
          setDragging(false);
          if (!files.length) return;
          e.preventDefault();
          addFiles(files);
        } : undefined}
      >
        {searchOpen ? (
          <Popover.Root open>
            <Popover.Anchor virtualRef={skillButtonRef as React.RefObject<HTMLButtonElement>} />
            <Popover.Portal>
              <Popover.Content
                side="top"
                align="end"
                sideOffset={6}
                collisionPadding={12}
                aria-label={t("chatGen.skills")}
                onOpenAutoFocus={(e) => e.preventDefault()}
                onCloseAutoFocus={(e) => e.preventDefault()}
                className="studio-scope z-[100] outline-none"
              >
                <SkillPanel
                  anchor="button"
                  panelRef={slashListRef}
                  options={skills.options ? skillMatches : null}
                  active={slashActive}
                  onActive={setSlashActive}
                  onPick={pickSkill}
                  onPreview={setPreviewing}
                  groupJump={groupJump}
                  search={{
                    value: skillSearch,
                    onChange: (value: string) => {
                      setSkillSearch(value);
                      moveSlashActive(0);
                    },
                    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
                      const action = skillListKey(e.key, slashActive, skillMatches.length);
                      if (!action || (action.kind === "group" && !jumpGroup(action.step))) return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (action.kind === "close") closeSkillSearch();
                      else if (action.kind === "move") moveSlashActive(action.active);
                      else if (action.kind === "pick") pickSearchedSkill(skillMatches[action.index]!);
                    },
                  }}
                />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ) : slashOpen && skills.options ? (
          <SkillPanel
            anchor="editor"
            panelRef={slashListRef}
            options={skillMatches}
            active={slashActive}
            onActive={setSlashActive}
            onPick={pickSkill}
            onPreview={setPreviewing}
            groupJump={groupJump}
          />
        ) : null}
        {previewing?.preview ? (
          <MediaViewer label={previewing.title} onClose={() => setPreviewing(null)} onCloseAutoFocus={returnFromPreview}>
            <video
              key={previewing.name}
              data-skill-preview-video=""
              src={previewing.preview.video}
              poster={previewing.preview.poster}
              controls
              autoPlay
              playsInline
              className="max-h-full max-w-full rounded-md"
            />
          </MediaViewer>
        ) : null}
        {quoted && quotes ? (
          <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
            {quotes.items.map((quote) => (
              <QuoteChip key={quote.id} quote={quote} onRemove={() => quotes.onRemove(quote.id)} />
            ))}
          </div>
        ) : null}
        {attachments && attachments.items.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
            {attachments.items.map((item) => (
              <AttachmentChip key={item.id} item={item} disabled={!!attachments.preparing} onRemove={() => attachments.onRemove(item.id)} />
            ))}
          </div>
        )}
        {pictured ? <GenerationReferenceSlots intent={pictured} refs={refs} support={support} elements={elements} disabled={isBusy} canUpload={!!onAddReferenceFiles} /> : null}
        <div className="relative">
          {empty && !studioActionActive && (
            <div className="text-ink-4 pointer-events-none absolute left-3 top-2.5 text-[13px]">
              {intent === "image" ? t("chatGen.placeholderImage")
                : intent === "video" ? t("chatGen.placeholderVideo")
                  : sound ? t(sound.kind === "speech" ? "chatGen.placeholderSpeech" : "chatGen.placeholderMusic")
                    : placeholder}
            </div>
          )}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onKeyDown={handleKeyDown}
            onCompositionStart={() => { composingRef.current = true; }}
            onCompositionEnd={() => {
              composingRef.current = false;
              syncSlash();
            }}
            onInput={() => {
              hideTimelineFrameHoverPreviewIfDetached(editorRef.current);
              syncTimelineFrameCount();
              recomputeEmpty();
              rememberEditorSelection();
            }}
            onKeyUp={rememberEditorSelection}
            onMouseUp={rememberEditorSelection}
            onFocus={rememberEditorSelection}
            onPaste={(e) => {
              e.preventDefault();
              const pastedFiles = Array.from(e.clipboardData.files);
              if (takesFiles && pastedFiles.length) {
                addFiles(pastedFiles);
                return;
              }
              const raw =
                e.clipboardData.getData("text/plain") ||
                e.clipboardData.getData("text");
              const text = raw.replace(/^[\r\n]+|[\r\n]+$/g, "");
              if (text) document.execCommand("insertText", false, text);
            }}
            className="max-h-[220px] min-h-[80px] overflow-y-auto whitespace-pre-wrap px-3 pb-2 pt-2.5 text-[13px] outline-none"
          />
        </div>
        <div data-composer-bar="" className="flex flex-nowrap items-center justify-between gap-2 px-2 pb-2 pt-1">
          <div data-composer-bar-left="" className={`flex min-w-0 flex-nowrap items-center gap-0.5 ${intent ? "@container flex-1 overflow-hidden" : "shrink-0"}`}>
            <button
              type="button"
              className={`text-ink-3 hover:bg-line hover:text-ink h-7 w-7 items-center justify-center rounded-md ${intent ? "hidden" : "inline-flex"}`}
              onClick={(e) => refPopoverRef.current?.open(e.currentTarget)}
              title={t("chatGen.mention.trigger")}
            >
              <AtSign className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
            {pictured && picturedSettings ? (
              <>
                <ChatModelPicker value={agentModel} disabled={isBusy} onChange={onPickAgentModel} generation={{ kind: pictured, value: maker, models: genModels }} />
                <GenerationSettingsChip settings={picturedSettings} disabled={isBusy} onUseTemplate={applyTemplate} />
                {picturedSettings.duration ? <GenerationDurationChip duration={picturedSettings.duration} disabled={isBusy} /> : null}
              </>
            ) : sound ? (
              <>
                <ChatModelPicker value={agentModel} disabled={isBusy} onChange={onPickAgentModel} generation={{ kind: sound.kind, value: sound.maker, models: pireelSoundModels(sound.kind) }} />
                {sound.voice ? <GenerationVoiceChip voice={sound.voice} textMax={sound.textMax} disabled={isBusy} {...(sound.pireel ? { pireel: { elements } } : sound.local ? { local: { elements } } : {})} /> : null}
                {sound.duration ? <GenerationDurationChip duration={sound.duration} disabled={isBusy} templates={{ intent: sound.kind, onUse: applyTemplate }} /> : null}
              </>
            ) : null}
            {intent || !onTimelineFramePickActiveChange ? null : (
            <ChatTimelineFramePicker
              disabled={isBusy}
              available={timelineFramePickAvailable}
              active={timelineFramePickActive}
              busy={timelineFramePickBusy}
              count={timelineFrameCount}
              onActiveChange={(active) => {
                if (active) rememberEditorSelection();
                (onTimelineFramePickActiveChange ?? noopTimelineFramePick)(
                  active,
                );
              }}
            />
            )}
            {intent ? null : (
            <button
              type="button"
              data-composer-effects=""
              aria-label={t("chatGen.effectsWall.trigger")}
              title={t("chatGen.effectsWall.trigger")}
              disabled={isBusy}
              onClick={() => setEffectsWallOpen(true)}
              className="text-ink-3 hover:bg-line hover:text-ink inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md disabled:pointer-events-none disabled:opacity-40"
            >
              <WandSparkles className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
            )}
            {intent || !onPickSkill || !skillId || !scenarioSkills ? null : (
            <ChatSkillPicker
              editorRef={editorRef}
              skillId={skillId}
              skills={scenarioSkills}
              onOpenSkillMarket={onOpenSkillMarket}
              onCreateSkill={onCreateScenarioSkill}
              onDeleteCustom={onDeleteScenarioSkill}
              disabled={isBusy}
              onChange={onPickSkill}
              onTriggerPick={() => {
                consumeTriggerQuery("/");
                recomputeEmpty();
              }}
            />
            )}
          </div>
          <div className={`flex min-w-0 items-center gap-1.5 ${intent ? "shrink-0" : "shrink"}`}>
          {pictured ? (ownMaker ? null : <GenerationCreditsBadge compact intent={pictured} params={genParams} models={genModels} references={refs.sent()} />) : sound ? (<>
          {overLimit ? <span data-generation-limit="" className="text-destructive whitespace-nowrap text-[11px]">{t("chatGen.voice.tooLong", { max: sound.textMax ?? 0 })}</span> : null}
          {sound.pireel ? <GenerationCreditsBadge compact intent={sound.kind} params={sound.line} models={genModels} /> : null}
          </>) : (<>
          <ChatModelPicker value={agentModel} disabled={isBusy} onChange={onPickAgentModel} />
          {attachments && (
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.currentTarget.files ?? []);
                e.currentTarget.value = "";
                if (files.length) attachments.onAdd(files);
              }}
            />
          )}
          {attachments || brandShown ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-composer-add=""
                  className="text-ink-3 hover:bg-line hover:text-ink data-[state=open]:bg-line data-[state=open]:text-ink relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                  title={projectBrand ? t("ui.projectBrandSummary.projectBrandNamed", { name: projectBrand.name }) : t("chatGen.addMenu")}
                  aria-label={t("chatGen.addMenu")}
                >
                  <Plus className="h-4 w-4" strokeWidth={2.2} />
                  {projectBrand ? <span aria-hidden data-composer-add-brand="" className="bg-accent absolute right-1 top-1 h-1.5 w-1.5 rounded-full" /> : null}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="end"
                sideOffset={8}
                collisionPadding={12}
                aria-label={t("chatGen.addMenu")}
                className="studio-scope z-[100] min-w-52"
              >
                {attachments && (
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      data-composer-add-item="upload"
                      className="text-xs"
                      disabled={isBusy || !!attachments.preparing}
                      onSelect={() => fileInputRef.current?.click()}
                    >
                      <Paperclip size={14} />
                      {t("chatGen.attachFiles")}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                )}
                {attachments && brandShown ? <DropdownMenuSeparator /> : null}
                {brandShown && (
                  <DropdownMenuGroup>
                    <ProjectBrandMenuGroup brand={projectBrand} disabled={status === "streaming" || status === "submitted"} onChange={onProjectBrand} />
                  </DropdownMenuGroup>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {skilled ? (
            <button
              ref={skillButtonRef}
              type="button"
              data-composer-skills=""
              aria-label={t("chatGen.skills")}
              title={t("chatGen.skills")}
              aria-haspopup="listbox"
              aria-expanded={searchOpen}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (searchOpen ? closeSkillSearch() : openSkillSearch())}
              className={`text-ink-3 hover:bg-line hover:text-ink inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md disabled:pointer-events-none disabled:opacity-40 ${searchOpen ? "bg-line text-ink" : ""}`}
            >
              <SkillIcon className="h-4 w-4" strokeWidth={2} />
            </button>
          ) : null}
          </>)}
          {isBusy && !(queueWhileBusy && !submitting && (!empty || !!attachments?.items.length || quoted)) ? (
            <button
              type="button"
              className="bg-destructive inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white hover:brightness-110"
              onClick={onStop}
              title={t("chatGen.stop")}
            >
              <Square className="h-3 w-3" fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="bg-primary text-primary-foreground inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-opacity hover:opacity-85 disabled:pointer-events-none disabled:opacity-25"
              disabled={(empty && !attachments?.items.length && !quoted) || timelineFramePickBusy || !!attachments?.preparing || overLimit}
              onClick={() => void fireSubmit()}
              title={intent ? t("chatGen.generateSend") : t("chatGen.sendEnter")}
            >
              {intent ? <Sparkles className="h-4 w-4" strokeWidth={2.5} /> : <ArrowUp className="h-4 w-4" strokeWidth={2.5} />}
            </button>
          )}
          </div>
        </div>
      </div>

      {pictured ? null : (() => {
        const mentionItems = intent ? elements.filter((el) => el.localAsset?.kind === "audio") : elements;
        const mentionTabs = intent
          ? undefined
          : [
              { key: "document", label: t("chatGen.mention.tabDocs") },
              { key: "media", label: t("chatGen.mention.tabMedia") },
              { key: "timeline", label: t("chatGen.mention.tabTimeline") },
            ];
        return (
          <TriggerPopover<StudioElementRef>
            ref={refPopoverRef}
            trigger="@"
            editorRef={editorRef}
            items={mentionItems}
            tabs={mentionTabs}
            tabMode="jump"
            itemTab={mentionCategoryOf}
            itemSearchText={(el) => `${el.label} ${el.kind} ${el.document?.path ?? ""}`}
            itemKey={(el) => el.id}
            title={t("chatGen.mention.title", { n: mentionItems.length })}
            className="w-[320px]"
            listClassName="max-h-[min(20rem,45vh)]"
            emptyOriginal={
              <div className="text-ink-3 px-2 py-3 text-center text-[12px]">
                {t("chatGen.mention.empty")}
              </div>
            }
            onPick={pickElement}
            renderItem={(el, { active, pick, setActive }) => (
              <button
                type="button"
                data-active={active || undefined}
                data-mention-item={el.id}
                data-mention-category={mentionCategoryOf(el)}
                onMouseEnter={setActive}
                onMouseDown={(e) => e.preventDefault()}
                onClick={pick}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] ${active ? "bg-panel-2/60" : "hover:bg-panel-2/35"}`}
              >
                <MentionItemIcon el={el} />
                <span className="text-ink min-w-0 flex-1 truncate">{el.label}</span>
                <span className="text-ink-4 ml-auto shrink-0 text-[11px]">
                  {mentionKindLabel(el)}
                </span>
              </button>
            )}
          />
        );
      })()}

      <EffectsWallDialog
        open={effectsWallOpen}
        onOpenChange={setEffectsWallOpen}
        onUsePrompt={(prompt) => {
          const root = editorRef.current;
          if (!root) return;
          const existing = (root.textContent ?? "").trim();
          root.appendChild(document.createTextNode(existing ? `\n${prompt}` : prompt));
          recomputeEmpty();
          root.focus();
          const sel = window.getSelection();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(root);
            range.collapse(false);
            sel.removeAllRanges();
            sel.addRange(range);
          }
        }}
      />
    </>
  );
}

function makeTimelineFramePill(
  pendingFrame: PendingTimelineFrame,
  getFrame: () => AttachedTimelineFrame | null,
  onRemove: () => void,
): HTMLSpanElement {
  const span = document.createElement("span");
  span.contentEditable = "false";
  span.dataset.timelineFrameId = pendingFrame.id;
  span.dataset.timelineFrameState = "loading";
  rebuildTimelineFramePill(span, pendingFrame, onRemove);

  let showTimer: number | null = null;
  span.addEventListener("mouseenter", () => {
    const frame = getFrame();
    if (!frame) return;
    if (showTimer != null) window.clearTimeout(showTimer);
    showTimer = window.setTimeout(() => {
      showTimelineFrameHoverPreview(frame, span.getBoundingClientRect());
      showTimer = null;
    }, 260);
  });
  span.addEventListener("mouseleave", () => {
    if (showTimer != null) window.clearTimeout(showTimer);
    showTimer = null;
    hideTimelineFrameHoverPreview(pendingFrame.id);
  });
  return span;
}

function rebuildTimelineFramePill(
  span: HTMLElement,
  frame: PendingTimelineFrame | AttachedTimelineFrame,
  onRemove: () => void,
) {
  const ready = "dataUrl" in frame;
  span.className = `${CHAT_PILL_CLASS} sc-frame-pill ${ready ? "" : "border-dashed opacity-75"}`;
  span.innerHTML = "";

  const thumb = document.createElement("span");
  thumb.className = CHAT_PILL_ICON_CLASS;
  if (ready) {
    const image = document.createElement("img");
    image.src = frame.dataUrl;
    image.alt = "";
    image.className = "h-full w-full object-cover";
    thumb.appendChild(image);
  } else {
    const spinner = document.createElement("span");
    spinner.className =
      "text-ink-3 h-2.5 w-2.5 animate-spin rounded-full border border-current border-r-transparent";
    spinner.setAttribute("aria-hidden", "true");
    thumb.appendChild(spinner);
  }
  span.appendChild(thumb);

  const label = document.createElement("span");
  label.className = `${CHAT_PILL_LABEL_CLASS} font-mono tabular-nums`;
  label.textContent = ready
    ? t("chatGen.timelineFrameTag", {
        time: formatTimelineFrameTime(frame.atSec, frame.fps),
      })
    : t("chatGen.timelineFrameCapturing");
  span.appendChild(label);

  appendChatPillRemoveIcon(span, t("chatGen.removeTimelineFrame"), onRemove);
}

let timelineFrameHoverEl: HTMLDivElement | null = null;
let timelineFrameHoverId: string | null = null;

function ensureTimelineFrameHoverPreview(): HTMLDivElement {
  if (timelineFrameHoverEl) return timelineFrameHoverEl;
  const preview = document.createElement("div");
  preview.className =
    "border-popup-line bg-black fixed z-[1000] hidden overflow-hidden rounded-md border shadow-2xl";
  preview.style.pointerEvents = "none";
  document.body.appendChild(preview);
  timelineFrameHoverEl = preview;
  return preview;
}

function showTimelineFrameHoverPreview(
  frame: AttachedTimelineFrame,
  anchor: DOMRect,
) {
  const preview = ensureTimelineFrameHoverPreview();
  preview.innerHTML = "";
  const aspect =
    frame.width > 0 && frame.height > 0 ? frame.width / frame.height : 16 / 9;
  const width = Math.round(Math.max(112, Math.min(240, aspect * 156)));
  const height = Math.round(Math.min(240, width / aspect));
  const image = document.createElement("img");
  image.src = frame.dataUrl;
  image.alt = "";
  image.className = "block h-full w-full object-contain";
  preview.appendChild(image);
  preview.style.width = `${width}px`;
  preview.style.height = `${height}px`;
  preview.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`;
  preview.style.top = `${anchor.top >= height + 12 ? anchor.top - height - 8 : anchor.bottom + 8}px`;
  preview.style.display = "block";
  timelineFrameHoverId = frame.id;
}

function hideTimelineFrameHoverPreview(id?: string) {
  if (id && timelineFrameHoverId !== id) return;
  if (timelineFrameHoverEl) timelineFrameHoverEl.style.display = "none";
  timelineFrameHoverId = null;
}

function hideTimelineFrameHoverPreviewIfDetached(editor: HTMLElement | null) {
  if (!timelineFrameHoverId || !editor) return;
  if (!findTimelineFramePill(editor, timelineFrameHoverId)) {
    hideTimelineFrameHoverPreview();
  }
}

function findTimelineFramePill(
  root: HTMLElement,
  id: string,
): HTMLElement | null {
  return (
    Array.from(
      root.querySelectorAll<HTMLElement>("[data-timeline-frame-id]"),
    ).find((pill) => pill.dataset.timelineFrameId === id) ?? null
  );
}

function findElementPill(
  root: HTMLElement,
  id: string,
  includeAuto = true,
): HTMLElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLElement>("[data-ref-id]")).find(
      (pill) =>
        pill.dataset.refId === id && (includeAuto || !pill.dataset.auto),
    ) ?? null
  );
}

function AttachmentChip({ item, disabled, onRemove }: { item: PendingAttachment; disabled: boolean; onRemove: () => void }) {
  const Icon = item.kind === "video" ? Film : item.kind === "audio" ? Music : FileText;
  return (
    <span className="border-line bg-canvas group relative inline-flex h-11 max-w-[180px] items-center gap-2 overflow-hidden rounded-md border pr-2" title={item.file.name}>
      {item.kind === "image" && item.preview
        ? <img src={item.preview} alt="" className="h-full w-11 shrink-0 object-cover" />
        : <span className="bg-panel-2 text-ink-3 flex h-full w-9 shrink-0 items-center justify-center"><Icon className="h-4 w-4" /></span>}
      {item.kind !== "image" && <span className="text-ink-2 min-w-0 truncate text-[11.5px]">{item.file.name}</span>}
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label={t("chatGen.removeAttachment")}
        className="bg-ink/70 text-canvas absolute right-0.5 top-0.5 hidden h-4 w-4 items-center justify-center rounded-full group-hover:flex disabled:hidden"
      >
        <X className="h-2.5 w-2.5" strokeWidth={3} />
      </button>
    </span>
  );
}

function MentionItemIcon({ el }: { el: StudioElementRef }) {
  if (el.document?.kind === "table") return <Sheet className="text-ink-3 h-3.5 w-3.5 shrink-0" />;
  if (el.document) return <FileText className="text-ink-3 h-3.5 w-3.5 shrink-0" />;
  if (el.localAsset?.kind === "video" || el.isShot) return <Film className="text-ink-3 h-3.5 w-3.5 shrink-0" />;
  if (el.localAsset?.kind === "image") return <ImageIcon className="text-ink-3 h-3.5 w-3.5 shrink-0" />;
  if (el.localAsset?.kind === "audio") return <Music className="text-ink-3 h-3.5 w-3.5 shrink-0" />;
  return <Layers className="text-ink-3 h-3.5 w-3.5 shrink-0" />;
}

function mentionKindLabel(el: StudioElementRef): string {
  if (el.document?.kind === "table") return t("chatGen.mention.kindTable");
  if (el.document) return t("chatGen.mention.kindDoc");
  if (el.localAsset?.kind === "video") return t("chatGen.mention.kindVideo");
  if (el.localAsset?.kind === "image") return t("chatGen.mention.kindImage");
  if (el.localAsset?.kind === "audio") return t("chatGen.mention.kindAudio");
  return el.isShot ? t("common.shot") : el.kind;
}

function QuoteChip({ quote, onRemove }: { quote: ChatQuote; onRemove: () => void }) {
  const isTable = /\.table$/i.test(quote.source);
  return (
    <span data-chat-quote={quote.source} className="border-line bg-canvas group relative inline-flex h-8 max-w-full items-center gap-1.5 overflow-hidden rounded-md border pl-2 pr-6" title={quote.text}>
      {isTable ? <Sheet className="text-ink-3 h-3.5 w-3.5 shrink-0" /> : <FileText className="text-ink-3 h-3.5 w-3.5 shrink-0" />}
      <span className="text-ink-2 shrink-0 text-[11.5px] font-medium">{workSurfaceTitle(quote.source)}</span>
      <span className="text-ink-4 min-w-0 truncate text-[11.5px]">{quote.text.replace(/\s+/g, " ").slice(0, 40)}</span>
      <button
        type="button"
        data-chat-quote-remove=""
        onClick={onRemove}
        aria-label={t("chatGen.removeQuote")}
        title={t("chatGen.removeQuote")}
        className="text-ink-4 hover:text-ink absolute right-1 top-1/2 inline-flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-sm"
      >
        <X className="h-3 w-3" strokeWidth={2.5} />
      </button>
    </span>
  );
}
