import { describe, expect, it } from 'vitest';
import type { UIMessage } from 'ai';
import { directingOffers, takenDirectingOffer, alreadyStarted, firstEditMessage, firstMessageEditsFootage, footageToEdit } from '@pireel/studio-ui/agent-startup';
import { compositionToEditorDocument, emptyComposition } from '@pireel/studio-engine/composition';
import { t } from '@pireel/studio-ui/i18n';
const request = (state: string): UIMessage => ({ id: 'u', role: 'user', parts: [{ type: 'text', text: 'make a board' }], metadata: { task: { id: 'task', goal: 'make a board', mode: 'request', state } } });
describe('scene startup and progress', () => {
  it('makes the first message on untouched footage the one-click edit its switches describe', () => {
    const footage = compositionToEditorDocument({ projectId: 'p', videoSig: 'sig', composition: { ...emptyComposition(), width: 1080, height: 1920, video: { url: 'blob:x', durationSec: 10 }, shots: [{ id: 'source-video', srcStart: 0, srcEnd: 10 }] } }).document;
    const blank = compositionToEditorDocument({ projectId: 'p', composition: emptyComposition() }).document;
    expect(firstMessageEditsFootage(footage, [], ['rough-cut', 'captions'])).toBe(true);
    expect(footageToEdit(footage)).toBe(true);
    expect(footageToEdit(blank)).toBe(false);
    expect(firstMessageEditsFootage(blank, [], ['rough-cut'])).toBe(false);
    expect(firstMessageEditsFootage(footage, [request('done')], ['rough-cut'])).toBe(false);
    expect(firstMessageEditsFootage(footage, [], [])).toBe(false);
    expect(firstMessageEditsFootage({ ...footage, appearance: { ...footage.appearance, captionStyle: { on: true } } }, [], ['rough-cut'])).toBe(false);
  });
  it('words that first message as the home does: the edit alone, or the edit and what was asked', () => {
    expect(firstEditMessage([{ type: 'text', text: '' }])).toEqual([{ type: 'text', text: t('chatGen.editWithSwitches') }]);
    expect(firstEditMessage([{ type: 'text', text: '开头更紧凑' }])).toEqual([
      { type: 'text', text: `${t('chatGen.editWithSwitches')}\n${t('chatGen.requestedChanges')} ` }, { type: 'text', text: '开头更紧凑' },
    ]);
  });
  it('does not repeat a scene request after reload even though it is not a rough-cut task', () => {
    expect(alreadyStarted([request('running')], 'make a board', false)).toBe(true);
    expect(alreadyStarted([request('done')], 'make another board', false)).toBe(false);
  });
});

describe('the whole-video offers after a clean edit', () => {
  it('start that work only when the creator sends the offer they picked', () => {
    const [broll, graphics] = directingOffers();
    expect(broll).toMatchObject({ features: ['b-roll'] });
    expect(graphics).toMatchObject({ features: ['graphics'] });
    expect(takenDirectingOffer(broll!.text, broll!.text)).toEqual(broll);
    expect(takenDirectingOffer(graphics!.text, `${graphics!.text}，配色跟我的衣服走`)).toEqual(graphics);
    expect(takenDirectingOffer(null, broll!.text)).toBeUndefined();
    expect(takenDirectingOffer(broll!.text, '把第一句话删掉')).toBeUndefined();
    expect(takenDirectingOffer('给整条视频垫一层背景音乐', '给整条视频垫一层背景音乐')).toBeUndefined();
  });
});
