import { describe, expect, it } from 'vitest';
import { matchingSkills, neighbourGroup, shownSkillOrder, SKILL_GROUPS, skillGroups, skillListKey, skillTextParts, skillToken, skillTokenNames, skillTokensAsText, slashQuery } from '@pireel/studio-ui/chat-skills';

it('reads a list request from a slash where a word can start, up to the caret', () => {
  expect(slashQuery('/')).toBe('');
  expect(slashQuery('/scr')).toBe('scr');
  expect(slashQuery(' /scr')).toBe('scr');
  expect(slashQuery('cut /scr')).toBe('scr');
  expect(slashQuery('cut\n/')).toBe('');
  expect(slashQuery('\uFFFC /tal')).toBe('tal');
  expect(slashQuery('\uFFFC/tal')).toBe('tal');
  expect(slashQuery('/scr ')).toBeNull();
  expect(slashQuery('/long to')).toBeNull();
  expect(slashQuery('cut/scr')).toBeNull();
  expect(slashQuery('see https://example.com/a')).toBeNull();
  expect(slashQuery('')).toBeNull();
  expect(slashQuery('scr')).toBeNull();
});

const options = [
  { name: 'scriptwriting', title: '写脚本', line: 'Write a script for a talk.', pireel: true },
  { name: 'talking-head', title: 'Talking head', line: 'Narrate the SCRIPT.' },
  { name: 'long-to-short', title: 'Long to short', line: 'Cut a long video into shorts.', pireel: true },
];

it('puts the methods, the abilities, the themes and the creator\'s own apart, keeping their order, an unmarked built-in one among the abilities', () => {
  const marked = [
    { name: 'my-cut', title: 'My cut', line: '' },
    { name: 'creative-style-glass', title: 'Glass', line: '', pireel: true, kind: 'theme' as const },
    { name: 'music', title: 'Music', line: '', pireel: true, kind: 'ability' as const },
    { name: 'montage', title: 'Montage', line: '', pireel: true, kind: 'method' as const },
    { name: 'new-package', title: 'New', line: '', pireel: true },
    { name: 'talking-head', title: 'Talking head', line: '', pireel: true, kind: 'method' as const },
  ];
  const groups = skillGroups(marked);
  expect(groups.method.map((option) => option.name)).toEqual(['montage', 'talking-head']);
  expect(groups.ability.map((option) => option.name)).toEqual(['music', 'new-package']);
  expect(groups.theme.map((option) => option.name)).toEqual(['creative-style-glass']);
  expect(groups.mine.map((option) => option.name)).toEqual(['my-cut']);
  expect(SKILL_GROUPS).toEqual(['method', 'ability', 'theme', 'mine']);
  expect(shownSkillOrder(marked).map((option) => option.name)).toEqual(['montage', 'talking-head', 'music', 'new-package', 'creative-style-glass', 'my-cut']);
  expect(skillGroups(options).ability.map((option) => option.name)).toEqual(['scriptwriting', 'long-to-short']);
});

it('keeps a picked skill in the shown words as a token that reads back as its name', () => {
  const token = skillToken('scriptwriting', '写稿');
  const text = `用 ${token} 给我三个开头 ${skillToken('talking-head', 'Talking head')}${token}`;
  expect(skillTokenNames(text)).toEqual(['scriptwriting', 'talking-head']);
  expect(skillTokensAsText(text)).toBe('用 写稿 给我三个开头 Talking head写稿');
  expect(skillTextParts(`用 ${token} 给我`)).toEqual([{ text: '用 ' }, { skill: 'scriptwriting', title: '写稿' }, { text: ' 给我' }]);
  expect(skillTextParts('plain')).toEqual([{ text: 'plain' }]);
  expect(skillTextParts(skillToken('a\uFFFBb', 'T\uFFF9'))).toEqual([{ skill: 'ab', title: 'T' }]);
  expect(skillTokensAsText(skillToken('montage', ''))).toBe('montage');
});


it('matches what is typed against the shown name, the folder name and the description, in any case, leaving out what is picked', () => {
  expect(matchingSkills(options, '').map((option) => option.name)).toEqual(['scriptwriting', 'talking-head', 'long-to-short']);
  expect(matchingSkills(options, 'scr').map((option) => option.name)).toEqual(['scriptwriting', 'talking-head']);
  expect(matchingSkills(options, '脚本').map((option) => option.name)).toEqual(['scriptwriting']);
  expect(matchingSkills(options, 'LONG').map((option) => option.name)).toEqual(['long-to-short']);
  expect(matchingSkills(options, 'scr', ['scriptwriting']).map((option) => option.name)).toEqual(['talking-head']);
  expect(matchingSkills(options, 'nothing')).toEqual([]);
});

it('moves through the list with the arrows, picks with Enter or Tab and closes with Escape', () => {
  expect(skillListKey('ArrowDown', 0, 3)).toEqual({ kind: 'move', active: 1 });
  expect(skillListKey('ArrowDown', 2, 3)).toEqual({ kind: 'move', active: 0 });
  expect(skillListKey('ArrowUp', 0, 3)).toEqual({ kind: 'move', active: 2 });
  expect(skillListKey('Enter', 1, 3)).toEqual({ kind: 'pick', index: 1 });
  expect(skillListKey('Tab', 5, 3)).toEqual({ kind: 'pick', index: 2 });
  expect(skillListKey('Escape', 0, 0)).toEqual({ kind: 'close' });
  expect(skillListKey('Enter', 0, 0)).toBeNull();
  expect(skillListKey('ArrowDown', 0, 0)).toBeNull();
  expect(skillListKey('a', 0, 3)).toBeNull();
  expect(skillListKey('ArrowRight', 0, 3)).toEqual({ kind: 'group', step: 1 });
  expect(skillListKey('ArrowLeft', 0, 3)).toEqual({ kind: 'group', step: -1 });
  expect(skillListKey('ArrowLeft', 0, 0)).toBeNull();
});

describe('the order of the skills a search finds', () => {
  it('puts a skill whose name matches before one that only mentions the word', () => {
    const options = [
      { name: 'directing', title: 'Directing', line: 'Plans the beats of a montage.' },
      { name: 'montage', title: 'Montage', line: 'Many shots cut to a rhythm.' },
      { name: 'talking-head', title: 'Talking head', line: 'Speech-led video.' },
    ];
    expect(matchingSkills(options, 'montage').map((option) => option.name)).toEqual(['montage', 'directing']);
    expect(matchingSkills(options, '').map((option) => option.name)).toEqual(['directing', 'montage', 'talking-head']);
  });
});

it('steps to the next or previous group of the list, round the ends, and nowhere when there is one group', () => {
  const options = [
    { name: 'montage', title: 'Montage', line: '', kind: 'method' as const },
    { name: 'music', title: 'Music', line: '', kind: 'ability' as const },
    { name: 'voice', title: 'Voice', line: '', kind: 'ability' as const },
    { name: 'mine', title: 'Mine', line: '' },
  ];
  expect(neighbourGroup(options, 0, 1)).toBe('ability');
  expect(neighbourGroup(options, 2, 1)).toBe('mine');
  expect(neighbourGroup(options, 3, 1)).toBe('method');
  expect(neighbourGroup(options, 0, -1)).toBe('mine');
  expect(neighbourGroup(options.slice(1, 3), 0, 1)).toBeNull();
  expect(neighbourGroup([], 0, 1)).toBeNull();
});
