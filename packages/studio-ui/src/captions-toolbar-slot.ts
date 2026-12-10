import { createContext, type ReactNode } from 'react';

export interface CaptionsToolbarSlot {
  tools: ReactNode;
  end: ReactNode;
}

export const CaptionsToolbarContext = createContext<CaptionsToolbarSlot | null>(null);

export const TRANSCRIPT_TOOL_CLASS = 'text-ink-2 hover:bg-panel-2/20 hover:text-ink flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[11.5px] transition-colors disabled:opacity-40';

export const TRANSCRIPT_TOOLBAR_CLASS = '@container flex shrink-0 items-center gap-1 px-3 pb-2 pt-3';
export const TRANSCRIPT_TOOL_LABEL_CLASS = 'hidden @[22rem]:inline';
