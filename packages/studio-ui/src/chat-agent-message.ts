import type { StudioElementRef } from '@pireel/studio-ui/chat-local-asset-mention';
import { formatTimelineFrameTime } from '@pireel/studio-ui/chat-timeline-frame-picker';
import { t } from '@pireel/studio-ui/i18n';
import type { ChatAgentAttachment, ChatAgentImage, ChatAgentMessage } from '@pireel/studio-ui/chat-agents';
import { NO_ATTACHMENTS, type PreparedAttachments } from '@pireel/studio-ui/chat-agent-attachments';
import type { StudioChatDraftPart } from '@pireel/studio-ui/studio-chat';
import { SKILL_TOKEN } from '@pireel/studio-ui/chat-skills';

export interface ChatAgentMessageContext {
  elements: readonly StudioElementRef[];
  firstEdit?: boolean;
}

const GENERATION_LINE = /^\s*\(Generate [\s\S]*\)\s*$/;
const MENTION = /@([A-Za-z0-9_:./-]+)/g;
const SKILL_OR_MENTION = new RegExp(`${SKILL_TOKEN.source}|${MENTION.source}`, 'g');

export function chatAgentMessage(parts: readonly StudioChatDraftPart[], context: ChatAgentMessageContext, attached: PreparedAttachments = NO_ATTACHMENTS): ChatAgentMessage {
  const images: ChatAgentImage[] = [];
  let text = '';
  let shown = '';
  const byId = new Map(context.elements.map((element) => [element.id, element]));
  const skills: string[] = [];
  const mentionedDocs: NonNullable<StudioElementRef['document']>[] = [];
  const sent = (token: string, skill: string | undefined, title: string | undefined, id: string | undefined) => {
    if (skill) {
      if (!skills.includes(skill)) skills.push(skill);
      return title || skill;
    }
    const element = byId.get(id!);
    if (element?.localAsset) return `@${element.localAsset.assetId}`;
    if (element?.document) {
      if (!mentionedDocs.some((doc) => doc.path === element.document!.path)) mentionedDocs.push(element.document);
      return `@${element.document.path}`;
    }
    return token;
  };
  const seen = (token: string, skill: string | undefined, _title: string | undefined, id: string | undefined) => {
    if (skill) return token;
    return byId.has(id!) ? `@${byId.get(id!)!.label}` : token;
  };
  parts.forEach((part, index) => {
    if (part.type === 'text') {
      text += part.text.replace(SKILL_OR_MENTION, sent);
      const generation = index === parts.length - 1 && index > 0 && GENERATION_LINE.test(part.text);
      if (!generation) shown += part.text.replace(SKILL_OR_MENTION, seen);
      return;
    }
    const image = pictureOf(part.frame.dataUrl);
    const time = formatTimelineFrameTime(part.frame.atSec, part.frame.fps);
    shown += `[${t('chatGen.timelineFrameTag', { time })}]`;
    if (!image) return;
    images.push(image);
    text += `[picture ${images.length}: the timeline at ${time} (${part.frame.atSec.toFixed(2)} s)]`;
  });

  for (const picture of attached.images) {
    images.push(picture.image);
    text += `\n[picture ${images.length}: a file the creator attached, ${JSON.stringify(picture.name)}]`;
  }
  for (const file of attached.texts) {
    text += `\n\n<attached_file name=${JSON.stringify(file.name)}${file.truncated ? ' truncated="true"' : ''}>\n${file.content}\n</attached_file>`;
  }

  const turn = [
    ...(mentionedDocs.length ? [`Project documents referenced by the creator: ${JSON.stringify(mentionedDocs.map((doc) => ({ path: doc.path, title: doc.title, kind: doc.kind })))}`] : []),
    ...(attached.media.length ? [`Files the creator attached with this message, now in the project's media: ${JSON.stringify(attached.media.map((file) => ({ id: file.assetId, kind: file.kind, name: file.name, ...(file.durationSec ? { seconds: Math.round(file.durationSec * 10) / 10 } : {}) })))}`] : []),
    ...(attached.files.length ? [`Files the creator attached with this message, now in the project folder: ${JSON.stringify(attached.files.map((file) => file.path))}`] : []),
  ];
  const attachments: ChatAgentAttachment[] = [
    ...attached.images.map((picture): ChatAgentAttachment => ({ kind: 'image', name: picture.name, preview: picture.preview })),
    ...attached.media.map((file): ChatAgentAttachment => ({ kind: file.kind, name: file.name })),
    ...attached.texts.map((file): ChatAgentAttachment => ({ kind: 'text', name: file.name })),
    ...attached.files.map((file): ChatAgentAttachment => ({ kind: 'file', name: file.name })),
  ];
  return {
    shown: shown.trim(),
    text: text.trim(),
    images,
    ...(turn.length ? { turn } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(skills.length ? { skills } : {}),
    ...(context.firstEdit ? { firstEdit: true } : {}),
  };
}

export function withTurnContext(text: string, turn: readonly string[] = []): string {
  const lines = turn.filter(Boolean);
  return lines.length ? `${text}\n\n<studio_context>\n${lines.join('\n')}\n</studio_context>` : text;
}

export function chatAgentShownText(sent: string): string {
  return sent
    .replace(/\n*<active_theme\b[^>]*>[\s\S]*?<\/active_theme>/g, '')
    .replace(/\n*<studio_context>[\s\S]*?<\/studio_context>\s*$/, '')
    .replace(/\n*<attached_file name=[^>]*>[\s\S]*?<\/attached_file>/g, '')
    .replace(/\n\[picture \d+: a file the creator attached, [^\]\n]*\]/g, '')
    .trim();
}

function pictureOf(url: string): ChatAgentImage | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(url);
  return match ? { mimeType: match[1] as ChatAgentImage['mimeType'], data: match[2]! } : null;
}
