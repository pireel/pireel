import type { EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { documentDelta } from '@pireel/studio-engine/agent-surface-v3/state';

const SHOWN_IDS = 8;

const ids = (list: readonly string[]) => (list.length > SHOWN_IDS ? `${list.slice(0, SHOWN_IDS).join(', ')} and ${list.length - SHOWN_IDS} more` : list.join(', '));

export function creatorChanges(before: EditorDocumentV2 | undefined, after: EditorDocumentV2 | undefined): string | null {
  if (!before || !after || before === after) return null;
  const delta = documentDelta(before, after);
  const said: string[] = [];
  const changed = [...new Set((delta?.clips ?? []).map((clip) => clip.id))];
  const moved = (delta?.shifted ?? []).reduce((sum, rule) => sum + rule.count, 0);
  if (changed.length) said.push(`clips added or changed: ${ids(changed)}`);
  if (delta?.removedClipIds?.length) said.push(`clips removed: ${ids(delta.removedClipIds)}`);
  if (moved) said.push(`${moved} clips moved`);
  if (delta?.createdTracks?.length) said.push(`tracks added: ${ids(delta.createdTracks.map((track) => track.id))}`);
  if (delta?.removedTrackIds?.length) said.push(`tracks removed: ${ids(delta.removedTrackIds)}`);
  if (delta?.captions) said.push(`captions ${delta.captions.change}`);
  if (delta?.durationFrames) said.push(`length ${delta.durationFrames[0]} → ${delta.durationFrames[1]} frames`);
  const added = Object.keys(after.assets).filter((id) => !(id in before.assets));
  const gone = Object.keys(before.assets).filter((id) => !(id in after.assets));
  if (added.length) said.push(`media added: ${ids(added)}`);
  if (gone.length) said.push(`media removed: ${ids(gone)}`);
  return said.length ? `The creator edited the project since your last turn (${said.join('; ')}). Read get_state before you change anything.` : null;
}
