import type { UIMessage } from 'ai';
import { taskOf } from '@pireel/studio-ui/chat-task';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';
import { documentIsEdited } from '@pireel/studio-ui/first-pass';
import type { StudioChatDraftPart } from '@pireel/studio-ui/studio-chat';
import { t } from '@pireel/studio-ui/i18n';

export function firstMessageEditsFootage(document: EditorDocumentV2 | undefined, messages: readonly UIMessage[], skills: readonly string[]): boolean {
  return !messages.length && !!skills.length && footageToEdit(document);
}
export function footageToEdit(document: EditorDocumentV2 | undefined): boolean {
  if (!document || documentIsEdited(document)) return false;
  const primary = document.timeline.tracks.find(track => track.id === document.semantics.primaryNarrativeTrackId);
  return !!primary?.clips.some(clip => clip.kind === 'narrative' && clip.enabled);
}
export function firstEditMessage(parts: readonly StudioChatDraftPart[]): StudioChatDraftPart[] {
  const asked = parts.filter(part => part.type !== 'text' || part.text.trim());
  return [{ type: 'text', text: t('chatGen.editWithSwitches') + (asked.length ? `\n${t('chatGen.requestedChanges')} ` : '') }, ...asked];
}
export const directingOffers = (): { text: string; features: string[] }[] => [
  { text: t('chatGen.cleanEdit.nextBroll'), features: ['b-roll'] },
  { text: t('chatGen.cleanEdit.nextGraphics'), features: ['graphics'] },
];
export function takenDirectingOffer(picked: string | null, sent: string): { text: string; features: string[] } | undefined {
  if (!picked || !sent.includes(picked)) return undefined;
  return directingOffers().find(offer => offer.text === picked);
}
export function alreadyStarted(messages: readonly UIMessage[], prompt: string, roughCut: boolean): boolean {
  return messages.some(message => message.role === 'user' && (taskOf(message)?.goal === prompt || (roughCut && taskOf(message)?.mode === 'one-click')));
}
