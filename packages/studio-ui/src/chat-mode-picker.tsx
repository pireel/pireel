'use client';


import { useRef, type RefObject } from 'react';
import { Check, ChevronDown, Image as ImageIcon, Mic, Music, Sparkles, Video } from 'lucide-react';
import { TriggerPopover, type TriggerPopoverHandle } from '@pireel/ui/trigger-popover';
import { t } from '@pireel/studio-ui/i18n';
import type { ChatMode } from '@pireel/studio-ui/chat-generation-intent';

interface ModeOption {
  id: ChatMode;
  label: string;
  summary: string;
}

const MODE_ICON = {
  chat: Sparkles,
  image: ImageIcon,
  video: Video,
  speech: Mic,
  music: Music,
} as const;

const MODE_LABEL: Record<ChatMode, string> = {
  chat: 'chatGen.modeChat',
  image: 'chatGen.intentImage',
  video: 'chatGen.intentVideo',
  speech: 'chatGen.intentSpeech',
  music: 'chatGen.intentMusic',
};

const MODE_SUMMARY: Record<ChatMode, string> = {
  chat: 'chatGen.modeChatSummary',
  image: 'chatGen.modeImageSummary',
  video: 'chatGen.modeVideoSummary',
  speech: 'chatGen.modeSpeechSummary',
  music: 'chatGen.modeMusicSummary',
};

const MODES: readonly ChatMode[] = ['chat', 'image', 'video', 'speech', 'music'];

export function chatModeLabel(mode: ChatMode): string {
  return t(MODE_LABEL[mode]);
}

export function ChatModePicker({ editorRef, mode, disabled, onChange }: { editorRef: RefObject<HTMLElement | null>; mode: ChatMode; disabled?: boolean; onChange: (mode: ChatMode) => void }) {
  const popoverRef = useRef<TriggerPopoverHandle>(null);
  const options: ModeOption[] = MODES.map((id) => ({ id, label: chatModeLabel(id), summary: t(MODE_SUMMARY[id]) }));
  const Icon = MODE_ICON[mode];
  const generating = mode !== 'chat';

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={(event) => popoverRef.current?.open(event.currentTarget)}
        title={t('chatGen.modeCurrent', { title: chatModeLabel(mode) })}
        aria-label={t('chatGen.modeCurrent', { title: chatModeLabel(mode) })}
        data-chat-mode={mode}
        className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-30 ${
          generating ? 'bg-accent/14 text-ink hover:bg-accent/22' : 'text-ink-2 hover:bg-panel-2 hover:text-ink'
        }`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.1} />
        <span>{chatModeLabel(mode)}</span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-60" strokeWidth={2} />
      </button>

      <TriggerPopover<ModeOption>
        ref={popoverRef}
        editorRef={editorRef}
        enabled={!disabled}
        items={options}
        itemSearchText={(item) => `${item.label} ${item.summary}`}
        itemKey={(item) => item.id}
        title={t('chatGen.modePickerTitle')}
        initialActiveKey={mode}
        className="w-[300px]"
        onPick={(item) => onChange(item.id)}
        renderItem={(item, { active, pick, setActive }) => {
          const ItemIcon = MODE_ICON[item.id];
          const selected = item.id === mode;
          return (
            <button
              type="button"
              data-active={active || undefined}
              data-chat-mode-option={item.id}
              onMouseEnter={setActive}
              onMouseDown={(event) => event.preventDefault()}
              onClick={pick}
              className={`flex w-full items-start gap-2.5 px-2.5 py-2 text-left ${active ? 'bg-panel-2/35' : ''}`}
            >
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${selected ? 'bg-accent/10 text-accent-ink' : 'text-ink-3'}`}>
                <ItemIcon className="h-4 w-4" strokeWidth={2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-ink flex items-center gap-1 text-[12.5px] font-medium">
                  {item.label}
                  {selected ? <Check className="h-3 w-3" /> : null}
                </span>
                <span className="text-ink-4 mt-0.5 block text-[11px] leading-snug">{item.summary}</span>
              </span>
            </button>
          );
        }}
      />
    </>
  );
}
