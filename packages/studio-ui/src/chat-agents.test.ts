// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { rememberChatAgentModel, rememberChatModel, rememberedChatAgentModel, rememberedChatModel } from './chat-agents';

afterEach(() => localStorage.clear());

it('remembers the model of Pireel\'s agent chosen last, for the next conversation anywhere', () => {
  expect(rememberedChatModel()).toBeNull();
  rememberChatModel('opus');
  expect(rememberedChatModel()).toBe('opus');
});

it('remembers the model picked for each of the creator\'s agents on its own', () => {
  expect(rememberedChatAgentModel('codex')).toBeNull();
  rememberChatAgentModel('codex', 'gpt-6.2-sol');
  rememberChatAgentModel('claude', 'opus');
  expect(rememberedChatAgentModel('codex')).toBe('gpt-6.2-sol');
  expect(localStorage.getItem('pireel-chat-agent-model:claude')).toBe('opus');
});

it('forgets a model no longer offered', () => {
  localStorage.setItem('pireel-chat-model', 'gone-model');
  expect(rememberedChatModel()).toBeNull();
});

describe('reasoning effort of the host\'s agents', () => {
  it('is high until the creator picks, then their pick everywhere', async () => {
    const { rememberChatEffort, rememberedChatEffort } = await import('@pireel/studio-ui/chat-agents');
    localStorage.removeItem('pireel-chat-effort');
    expect(rememberedChatEffort()).toBe('high');
    rememberChatEffort('low');
    expect(rememberedChatEffort()).toBe('low');
    localStorage.setItem('pireel-chat-effort', 'turbo');
    expect(rememberedChatEffort()).toBe('high');
  });
});
