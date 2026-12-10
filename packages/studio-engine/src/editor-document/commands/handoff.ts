import type { EditorDocumentV2, HandoffItem } from '@pireel/studio-engine/editor-document/types';
import { EDITING_SKILL_IDS, isEditingSkillId } from '@pireel/studio-engine/editing-skills';
import { brandSkillOf, readPlaybookSnapshot, type PlaybookSnapshot } from '@pireel/studio-engine/project-brand-metadata';
import { STUDIO_AUTO_SKILL_ID } from '@pireel/studio-engine/scenario-skills/types';
import { commandFailure, emptyCommandReceipt, type EditorCommandResult } from '@pireel/studio-engine/editor-document/commands/types';
import { structuralEqual } from '../../structural-equal';

export function patchHandoffItem(document: EditorDocumentV2, id: string, status: HandoffItem['status'], answer?: string): EditorCommandResult {
  const items = document.semantics.handoff ?? [];
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return commandFailure(document, 'invalid-command', `No confirm item ${id}.`, { path: 'id' });
  if (status !== 'open' && status !== 'confirmed' && status !== 'changed') {
    return commandFailure(document, 'invalid-command', 'Status is open, confirmed or changed.', { path: 'status' });
  }
  const text = typeof answer === 'string' ? answer.trim().slice(0, 400) : '';
  const { answer: _previous, ...rest } = items[index]!;
  const item: HandoffItem = { ...rest, status, ...(text ? { answer: text } : {}) };
  if (structuralEqual(item, items[index])) return { ok: true, document, receipt: emptyCommandReceipt('handoff.patch') };
  const handoff = items.map((candidate, i) => (i === index ? item : candidate));
  return { ok: true, document: { ...document, semantics: { ...document.semantics, handoff } }, receipt: emptyCommandReceipt('handoff.patch') };
}

export function setEditingSkills(document: EditorDocumentV2, ids: readonly string[]): EditorCommandResult {
  const unknown = ids.filter((id) => !isEditingSkillId(id));
  if (unknown.length) return commandFailure(document, 'invalid-command', `Unknown editing skills: ${unknown.join(', ')}.`, { path: 'ids' });
  const on = EDITING_SKILL_IDS.filter((id) => ids.includes(id));
  if (document.semantics.editingSkills && structuralEqual(on, document.semantics.editingSkills)) return { ok: true, document, receipt: emptyCommandReceipt('editingSkills.set') };
  return { ok: true, document: { ...document, semantics: { ...document.semantics, editingSkills: [...on] } }, receipt: emptyCommandReceipt('editingSkills.set') };
}

export function setProjectBrand(document: EditorDocumentV2, brand: PlaybookSnapshot | null): EditorCommandResult {
  let next: PlaybookSnapshot | null = null;
  if (brand !== null) {
    try { next = readPlaybookSnapshot(brand); } catch (error) {
      return commandFailure(document, 'invalid-command', error instanceof Error ? error.message : 'Brand is invalid.', { path: 'brand' });
    }
  }
  const current = document.semantics.skillId;
  const skillId = next && (current === undefined || current === STUDIO_AUTO_SKILL_ID) ? brandSkillOf(next) : current;
  if (document.semantics.brand !== undefined && structuralEqual(document.semantics.brand, next) && skillId === document.semantics.skillId) return { ok: true, document, receipt: emptyCommandReceipt('brand.set') };
  return { ok: true, document: { ...document, semantics: { ...document.semantics, brand: next, ...(skillId !== undefined ? { skillId } : {}) } }, receipt: emptyCommandReceipt('brand.set') };
}

export function setProjectSkill(document: EditorDocumentV2, skillId: string): EditorCommandResult {
  if (typeof skillId !== 'string' || !skillId.trim() || skillId.length > 120) return commandFailure(document, 'invalid-command', 'Skill id is required.', { path: 'skillId' });
  if (document.semantics.skillId === skillId) return { ok: true, document, receipt: emptyCommandReceipt('skill.set') };
  return { ok: true, document: { ...document, semantics: { ...document.semantics, skillId } }, receipt: emptyCommandReceipt('skill.set') };
}
