"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { X } from 'lucide-react';
import { toast } from '@pireel/ui/toast';
import type { ChatAgentAttachment, ChatAgentBox, ChatSkillOption } from '@pireel/studio-ui/chat-agents';
import type { ChatGenerationRequest } from '@pireel/studio-ui/chat-generation-intent';
import { chatAgentMessage, type ChatAgentMessageContext } from '@pireel/studio-ui/chat-agent-message';
import { attachmentKind, MAX_IMAGE_ATTACHMENTS, oversizedText, prepareImage, readTextAttachment, type PendingAttachment, type PreparedAttachments } from '@pireel/studio-ui/chat-agent-attachments';
import { Composer, type ComposerHandle, type ComposerSkills } from '@pireel/studio-ui/chat-composer';
import { clearChatQuotes, removeChatQuote, useChatQuotes, withChatQuotes } from '@pireel/studio-ui/chat-quotes';
import { onChatMentionAsk, takeChatMentionAsks } from '@pireel/studio-ui/chat-mention-asks';
import { onChatSkillAsk, takeChatSkillAsks } from '@pireel/studio-ui/chat-skill-asks';
import { mid } from '@pireel/studio-ui/chat-format';
import { t } from '@pireel/studio-ui/i18n';
import type { StudioChatProps, StudioElementRef } from '@pireel/studio-ui/studio-chat';

export function ChatAgentComposer({
  box, methodsRef, elements, projectId,
  projectBrand, onProjectBrand, timelineFramePickActive, timelineFramePickBusy, timelineFramePickAvailable, onTimelineFramePickActiveChange,
  onAddFilesToProject,
}: {
  box: ChatAgentBox;
  projectId?: string;
  methodsRef: MutableRefObject<ComposerHandle | null>;
  elements: StudioElementRef[];
  projectBrand?: StudioChatProps['projectBrand'];
  onProjectBrand?: StudioChatProps['onProjectBrand'];
  timelineFramePickActive: boolean;
  timelineFramePickBusy: boolean;
  timelineFramePickAvailable: boolean;
  onTimelineFramePickActiveChange?: StudioChatProps['onTimelineFramePickActiveChange'];
  onAddFilesToProject?: StudioChatProps['onAddFilesToProject'];
}) {
  const [attached, setAttached] = useState<PendingAttachment[]>([]);
  const [preparing, setPreparing] = useState(false);
  const attachedRef = useRef(attached);
  attachedRef.current = attached;
  useEffect(() => () => attachedRef.current.forEach((item) => item.preview && URL.revokeObjectURL(item.preview)), []);
  const quotes = useChatQuotes(projectId);
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;
  const quoteCount = useRef(quotes.length);
  useEffect(() => {
    if (quotes.length > quoteCount.current) methodsRef.current?.focusInput();
    quoteCount.current = quotes.length;
  }, [quotes.length, methodsRef]);
  const askedMentionsRef = useRef<Map<string, StudioElementRef>>(new Map());
  useEffect(() => {
    if (!projectId) return;
    const take = () => {
      const composer = methodsRef.current;
      if (!composer) return;
      for (const option of takeChatSkillAsks(projectId)) composer.placeSkill(option);
    };
    take();
    return onChatSkillAsk(take);
  }, [projectId, methodsRef]);
  useEffect(() => {
    if (!projectId) return;
    const take = () => {
      const composer = methodsRef.current;
      if (!composer) return;
      for (const element of takeChatMentionAsks(projectId)) {
        askedMentionsRef.current.set(element.id, element);
        composer.insertMention(element);
      }
    };
    take();
    return onChatMentionAsk(take);
  }, [projectId, methodsRef]);

  const skillSource = projectId ? box.skills : undefined;
  const skillSourceRef = useRef(skillSource);
  skillSourceRef.current = skillSource;
  const [skillOptions, setSkillOptions] = useState<readonly ChatSkillOption[] | null>(null);
  const loadSkills = useCallback(() => {
    void skillSourceRef.current?.list().then(setSkillOptions, (error) => {
      console.error('[chat] the skills could not be listed', error);
      setSkillOptions((current) => current ?? []);
    });
  }, []);
  const hasSkills = !!skillSource;
  useEffect(() => { if (hasSkills) loadSkills(); }, [hasSkills, loadSkills]);
  const skills: ComposerSkills | undefined = skillSource ? { options: skillOptions, load: loadSkills } : undefined;

  const context: ChatAgentMessageContext = {
    elements,
  };

  const add = (files: File[]) => {
    const taken: PendingAttachment[] = [];
    let refused = 0;
    for (const file of files) {
      const kind = attachmentKind(file);
      if ((kind === 'video' || kind === 'audio' || kind === 'file') && !onAddFilesToProject) {
        refused += 1;
        continue;
      }
      taken.push({ id: mid('att'), file, kind, ...(kind === 'image' ? { preview: URL.createObjectURL(file) } : {}) });
    }
    if (refused) toast.error(t('chatGen.attachUnsupported', { n: refused }));
    if (!taken.length) return;
    setAttached((current) => {
      let imageRoom = Math.max(0, MAX_IMAGE_ATTACHMENTS - current.filter((item) => item.kind === 'image').length);
      const kept: PendingAttachment[] = [];
      let droppedImages = 0;
      for (const item of taken) {
        if (item.kind !== 'image') {
          kept.push(item);
        } else if (imageRoom > 0) {
          imageRoom -= 1;
          kept.push(item);
        } else {
          droppedImages += 1;
          if (item.preview) URL.revokeObjectURL(item.preview);
        }
      }
      if (droppedImages > 0) toast.error(t('chatGen.attachTooMany', { n: MAX_IMAGE_ATTACHMENTS }));
      return [...current, ...kept];
    });
  };
  const remove = (id: string) => setAttached((current) => {
    const gone = current.find((item) => item.id === id);
    if (gone?.preview) URL.revokeObjectURL(gone.preview);
    return current.filter((item) => item.id !== id);
  });

  const prepare = async (items: readonly PendingAttachment[]): Promise<PreparedAttachments> => {
    const brought = items.filter((item) => item.kind === 'video' || item.kind === 'audio' || item.kind === 'file');
    const added = brought.length && onAddFilesToProject ? await onAddFilesToProject(brought.map((item) => item.file)) : [];
    return {
      images: await Promise.all(items.filter((item) => item.kind === 'image').map(async (item) => ({ name: item.file.name, ...(await prepareImage(item.file)) }))),
      media: added.flatMap((file) => (file.kind === 'file' ? [] : [{ name: file.label, assetId: file.assetId, kind: file.kind, ...(file.durationSec ? { durationSec: file.durationSec } : {}) }])),
      texts: await Promise.all(items.filter((item) => item.kind === 'text').map(async (item) => ({ name: item.file.name, ...(await readTextAttachment(item.file)) }))),
      files: added.flatMap((file) => (file.kind === 'file' ? [{ name: file.label, path: file.path }] : [])),
    };
  };

  const queued = box.queue?.items ?? [];
  return <div className="p-2.5 pt-1">
    {queued.length > 0 && <ul className="mb-1.5 flex flex-col gap-1">
      {queued.map((item) => <li key={item.id} className="border-line bg-panel flex min-w-0 items-center gap-2 rounded-md border px-2.5 py-1.5">
        <span className="text-ink-3 min-w-0 flex-1 truncate text-[12px]">{item.text}</span>
        <button type="button" onClick={() => box.queue?.sendNow(item.id)} className="text-ink-2 hover:text-ink hover:bg-panel-2 shrink-0 rounded px-1.5 py-0.5 text-[11.5px] font-medium">{t('chatGen.sendNow')}</button>
        <button type="button" aria-label={t('chatGen.unqueue')} title={t('chatGen.unqueue')} onClick={() => box.queue?.remove(item.id)} className="text-ink-4 hover:text-ink inline-flex size-5 shrink-0 items-center justify-center rounded"><X size={12} /></button>
      </li>)}
    </ul>}
    <Composer
      queueWhileBusy={!!box.queue}
      placeholder={box.placeholder}
      status={box.busy ? 'streaming' : 'ready'}
      elements={elements}
      projectBrand={projectBrand}
      onProjectBrand={onProjectBrand}
      timelineFramePickActive={timelineFramePickActive}
      timelineFramePickBusy={timelineFramePickBusy}
      timelineFramePickAvailable={timelineFramePickAvailable}
      onTimelineFramePickActiveChange={onTimelineFramePickActiveChange}
      attachments={{ items: attached, onAdd: add, onRemove: remove, preparing }}
      {...(projectId ? { quotes: { items: quotes, onRemove: (id: string) => removeChatQuote(projectId, id) } } : {})}
      {...(skills ? { skills } : {})}
      {...(onAddFilesToProject ? { onAddReferenceFiles: onAddFilesToProject } : {})}
      onSubmit={async (parts, options) => {
        if (!box.ready || (box.busy && !box.queue) || preparing) return false;
        const items = attachedRef.current;
        let prepared: PreparedAttachments | undefined;
        if (items.length) {
          setPreparing(true);
          try {
            prepared = await prepare(items);
          } catch (error) {
            console.error('[chat] attachments could not be prepared', error);
            toast.error(t('chatGen.attachFailed'));
            return false;
          } finally {
            setPreparing(false);
          }
          const tooLong = oversizedText(prepared.texts);
          if (tooLong) {
            toast.error(t('chatGen.attachTooLong', { name: tooLong }));
            return false;
          }
        }
        const quoted = quotesRef.current;
        const knownIds = new Set(elements.map((item) => item.id));
        const extra = [...askedMentionsRef.current.values()].filter((item) => !knownIds.has(item.id));
        const submitContext: ChatAgentMessageContext = extra.length ? { ...context, elements: [...elements, ...extra] } : context;
        const drafted = chatAgentMessage(parts, submitContext, prepared);
        const quotedMessage = quoted.length ? { ...drafted, text: withChatQuotes(drafted.text, quoted), shown: withChatQuotes(drafted.shown, quoted) } : drafted;
        const references = options?.references ?? [];
        const message = references.length ? { ...quotedMessage, attachments: [...references, ...(quotedMessage.attachments ?? [])] } : quotedMessage;
        if (!message.text && !message.turn?.length && !message.attachments?.length && !message.skills?.length) return false;
        box.send(message);
        askedMentionsRef.current.clear();
        if (quoted.length && projectId) clearChatQuotes(projectId);
        items.forEach((item) => item.preview && URL.revokeObjectURL(item.preview));
        setAttached([]);
        return true;
      }}
      {...(box.generate ? { onGenerate: (request: ChatGenerationRequest, references: readonly ChatAgentAttachment[]) => {
        if (!box.ready) return false;
        box.generate!(request, references);
        return true;
      } } : {})}
      onStop={box.stop}
      methodsRef={methodsRef}
    />
  </div>;
}
