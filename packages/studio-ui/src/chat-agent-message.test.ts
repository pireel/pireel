import { describe, expect, it } from 'vitest';
import { chatAgentMessage, chatAgentShownText, withTurnContext } from './chat-agent-message';
import type { StudioElementRef } from './chat-local-asset-mention';
import { skillToken } from './chat-skills';

const elements = [
  { id: 'c12', label: 'Intro shot', kind: 'video' },
  { id: 'a3', label: 'Logo', kind: 'image' },
] as unknown as StudioElementRef[];

const frame = { id: 'f1', atSec: 12.5, fps: 30, dataUrl: 'data:image/jpeg;base64,AAAA', width: 1920, height: 1080 };

describe('chatAgentMessage', () => {
  it('sends a picked frame as a picture named in the text by its time, and shows it as a tag', () => {
    const message = chatAgentMessage([{ type: 'text', text: 'Brighter here ' }, { type: 'timeline-frame', frame }, { type: 'text', text: ' please' }], { elements });
    expect(message.images).toEqual([{ mimeType: 'image/jpeg', data: 'AAAA' }]);
    expect(message.text).toMatch(/^Brighter here \[picture 1: the timeline at .+ \(12\.50 s\)\] please$/);
    expect(message.shown).toMatch(/^Brighter here \[.+\] please$/);
    expect(message.shown).not.toContain('picture');
  });

  it('sends the creator\'s words as typed, each @mention naming its element by id, with no skill or theme beside them', () => {
    const local = { id: 'asset_x1', label: 'take2.mov', kind: 'video', isShot: false, localAsset: { assetId: 'la_7', contentSig: 'sig', kind: 'video' } } as StudioElementRef;
    const message = chatAgentMessage([{ type: 'text', text: 'Put @a3 over @c12 from @asset_x1' }], {
      elements: [...elements, local],
    });
    expect(message.shown).toBe('Put @Logo over @Intro shot from @take2.mov');
    expect(message.text).toBe('Put @a3 over @c12 from @la_7');
    expect(message).not.toHaveProperty('theme');
    expect(message).not.toHaveProperty('skill');
    expect(message.turn).toBeUndefined();
  });

  it('resolves mentioned project documents and tables to paths in text and appends document context to turn', () => {
    const doc = {
      id: 'doc_1',
      label: 'Launch Script',
      kind: 'document',
      isShot: false,
      document: { path: 'docs/Launch Script.md', title: 'Launch Script', kind: 'document' as const },
    } as StudioElementRef;
    const table = {
      id: 'doc_2',
      label: 'Footage Log',
      kind: 'table',
      isShot: false,
      document: { path: 'docs/Footage Log.table', title: 'Footage Log', kind: 'table' as const },
    } as StudioElementRef;

    const message = chatAgentMessage(
      [{ type: 'text', text: 'Compare @doc_1 with @doc_2' }],
      { elements: [...elements, doc, table] },
    );

    expect(message.shown).toBe('Compare @Launch Script with @Footage Log');
    expect(message.text).toBe('Compare @docs/Launch Script.md with @docs/Footage Log.table');
    expect(message.turn).toEqual([
      'Project documents referenced by the creator: [{"path":"docs/Launch Script.md","title":"Launch Script","kind":"document"},{"path":"docs/Footage Log.table","title":"Footage Log","kind":"table"}]',
    ]);
  });

  it('names each picked skill in its place for the agent, keeps it as a pill in the shown words, and lists the skills in order', () => {
    const script = skillToken('scriptwriting', 'Scriptwriting');
    const voice = skillToken('voice', 'Voice-over @a3');
    const message = chatAgentMessage([{ type: 'text', text: `Use ${script} on @c12 then ${voice} and ${script}` }], { elements });
    expect(message.text).toBe('Use Scriptwriting on @c12 then Voice-over @a3 and Scriptwriting');
    expect(message.shown).toBe(`Use ${script} on @Intro shot then ${voice} and ${script}`);
    expect(message.skills).toEqual(['scriptwriting', 'voice']);
    expect(chatAgentMessage([{ type: 'text', text: script }], { elements })).toMatchObject({ text: 'Scriptwriting', shown: script, skills: ['scriptwriting'] });
    expect(chatAgentMessage([{ type: 'text', text: 'No skill' }], { elements })).not.toHaveProperty('skills');
  });

  it('adds nothing for no brand, and keeps the generation line for the agent only', () => {
    const message = chatAgentMessage([
      { type: 'text', text: 'A sunrise over the city' },
      { type: 'text', text: '\n(Generate an image — aspect 16:9; register the result in the project media and place it only if I asked.)' },
    ], { elements });
    expect(message.shown).toBe('A sunrise over the city');
    expect(message.text).toContain('(Generate an image');
    expect(message).not.toHaveProperty('theme');
  });
});

describe('attached files', () => {
  it('sends pictures as pictures, recordings by their asset ids and text files inline, and shows each by name', () => {
    const message = chatAgentMessage([{ type: 'text', text: 'use these' }], { elements: [] }, {
      images: [{ name: 'logo.png', image: { data: 'QUJD', mimeType: 'image/png' }, preview: 'data:image/jpeg;base64,eA' }],
      media: [{ name: 'take2.mov', assetId: 'la_1', kind: 'video', durationSec: 12.34 }],
      texts: [{ name: 'script.md', content: 'Line one', truncated: false }],
      files: [{ name: 'brief.pdf', path: 'media/brief.pdf' }],
    });
    expect(message.images).toEqual([{ data: 'QUJD', mimeType: 'image/png' }]);
    expect(message.text).toContain('[picture 1: a file the creator attached, "logo.png"]');
    expect(message.text).toContain('<attached_file name="script.md">\nLine one\n</attached_file>');
    expect(message.text).not.toContain('la_1');
    expect(message.turn).toEqual([
      'Files the creator attached with this message, now in the project\'s media: [{"id":"la_1","kind":"video","name":"take2.mov","seconds":12.3}]',
      'Files the creator attached with this message, now in the project folder: ["media/brief.pdf"]',
    ]);
    expect(message.text).not.toContain('brief.pdf');
    expect(withTurnContext(message.text, message.turn)).toMatch(/\n\n<studio_context>\nFiles the creator attached[^\n]*\nFiles the creator attached[^\n]*\n<\/studio_context>$/);
    expect(message.shown).toBe('use these');
    expect(message.attachments).toEqual([
      { kind: 'image', name: 'logo.png', preview: 'data:image/jpeg;base64,eA' },
      { kind: 'video', name: 'take2.mov' },
      { kind: 'text', name: 'script.md' },
      { kind: 'file', name: 'brief.pdf' },
    ]);
  });

  it('goes without words too', () => {
    const message = chatAgentMessage([], { elements: [] }, { images: [], media: [], texts: [{ name: 'a.txt', content: 'x', truncated: true }], files: [] });
    expect(message.shown).toBe('');
    expect(message.text).toContain('truncated="true"');
    expect(message.attachments).toHaveLength(1);
  });

  it('marks a first edit without adding a word to the creator\'s', () => {
    const message = chatAgentMessage([{ type: 'text', text: 'Cut it tight' }], { elements: [], firstEdit: true });
    expect(message).toEqual({ shown: 'Cut it tight', text: 'Cut it tight', images: [], firstEdit: true });
    expect(withTurnContext('Cut it tight')).toBe('Cut it tight');
  });

  it('gives back the creator\'s own words from what was sent', () => {
    const sent = chatAgentMessage([{ type: 'text', text: '你好' }], { elements },
      { images: [], media: [{ name: 'a.mov', assetId: 'la_2', kind: 'video' }], texts: [{ name: 'notes.md', content: 'line', truncated: false }], files: [] });
    const text = withTurnContext(sent.text, [...(sent.turn ?? []), 'The creator edited the project since your last turn (clips removed: c1).']);
    expect(text).toContain('<studio_context>');
    expect(chatAgentShownText(text)).toBe('你好');
    expect(chatAgentShownText('Just words')).toBe('Just words');
    expect(chatAgentShownText(`${text}\n\n<active_theme name="glass" file="/w/.pireel/themes/glass.md">\n# Style: glass\n\nThe footage is the picture.\n</active_theme>`)).toBe('你好');
  });
});
