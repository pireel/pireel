import { describe, expect, it } from 'vitest';
import { AGENT_OWN_GENERATION, agentDefaultModel, chosenAgentModel, generatesOwn, markAgentDefaults, ownGenerationAgent, ownGenerationModel, ownGenerationValue } from './agent-generation-models';

const catalog = [
  { id: 'nano-banana', kind: 'image' },
  { id: 'gpt-image', kind: 'image' },
  { id: 'gpt-image-2-6', kind: 'image' },
  { id: 'seedance', kind: 'video' },
  { id: 'kling', kind: 'video' },
];

describe('the model the agent generates with when it names none', () => {
  it('is the creator\'s choice while it is in the enabled list, and the built-in default otherwise', () => {
    expect(agentDefaultModel('image', { imageModelId: 'gpt-image-2-6' }, catalog)).toBe('gpt-image-2-6');
    expect(agentDefaultModel('video', { videoModelId: 'kling' }, catalog)).toBe('kling');
    expect(agentDefaultModel('image', {}, catalog)).toBe('gpt-image');
    expect(agentDefaultModel('video', null, catalog)).toBe('seedance');
    expect(agentDefaultModel('image', { imageModelId: 'retired' }, catalog)).toBe('gpt-image');
    expect(agentDefaultModel('video', { videoModelId: 'gpt-image' }, catalog)).toBe('seedance');
    expect(agentDefaultModel('video', {}, [])).toBeUndefined();
  });

  it('names a choice only when it is listed for that kind', () => {
    expect(chosenAgentModel('image', { imageModelId: 'nano-banana' }, catalog)).toBe('nano-banana');
    expect(chosenAgentModel('image', { videoModelId: 'kling' }, catalog)).toBeUndefined();
    expect(chosenAgentModel('image', { imageModelId: 'kling' }, catalog)).toBeUndefined();
    expect(chosenAgentModel('video', { videoModelId: 'kling' }, [{ id: 'kling' }])).toBe('kling');
  });

  it('moves the default mark of a model list onto the creator\'s choice, one per kind', () => {
    const listed = [
      { id: 'gpt-image', kind: 'image', default: true as const },
      { id: 'gpt-image-2-6', kind: 'image' },
      { id: 'seedance', kind: 'video', default: true as const },
      { id: 'kling', kind: 'video' },
      { id: 'music', kind: 'audio' },
    ];
    const marked = markAgentDefaults(listed, { imageModelId: 'gpt-image-2-6' });
    expect(marked.filter((model) => model.default).map((model) => model.id)).toEqual(['gpt-image-2-6', 'seedance']);
    expect(markAgentDefaults(listed, { imageModelId: 'gpt-image-2-6', videoModelId: 'kling' }).filter((model) => model.default).map((model) => model.id)).toEqual(['gpt-image-2-6', 'kling']);
    expect(markAgentDefaults(listed, { videoModelId: 'retired' })).toEqual(listed);
    expect(markAgentDefaults(listed, {})).toEqual(listed);
  });
});

describe('an agent\'s own generation', () => {
  it('is known for the agents that make images or video themselves', () => {
    expect(AGENT_OWN_GENERATION).toEqual({ codex: ['image'], gemini: ['image'], antigravity: ['image'] });
    expect(generatesOwn('workbuddy', 'image')).toBe(false);
    expect(generatesOwn('workbuddy', 'video')).toBe(false);
    expect(generatesOwn('codex', 'video')).toBe(false);
    expect(generatesOwn('claude', 'image')).toBe(false);
    expect(generatesOwn('constructor', 'image')).toBe(false);
  });

  it('is stored as agent:<id> and read back', () => {
    expect(ownGenerationValue('codex')).toBe('agent:codex');
    expect(ownGenerationAgent('agent:workbuddy')).toBe('workbuddy');
    expect(ownGenerationAgent('agent:')).toBeNull();
    expect(ownGenerationAgent('gpt-image')).toBeNull();
    expect(ownGenerationAgent(undefined)).toBeNull();
    expect(ownGenerationAgent(null)).toBeNull();
    expect(ownGenerationModel('agent:workbuddy')).toBeNull();
  });

  it('may name one of the agent\'s own models as agent:<id>:<model>', () => {
    expect(ownGenerationValue('workbuddy', 'kling-video-v3')).toBe('agent:workbuddy:kling-video-v3');
    expect(ownGenerationValue('workbuddy', null)).toBe('agent:workbuddy');
    expect(ownGenerationAgent('agent:workbuddy:kling-video-v3')).toBe('workbuddy');
    expect(ownGenerationModel('agent:workbuddy:kling-video-v3')).toBe('kling-video-v3');
    expect(ownGenerationModel('agent:workbuddy:')).toBeNull();
    expect(ownGenerationAgent('agent::kling')).toBeNull();
    expect(ownGenerationModel('kling')).toBeNull();
    expect(chosenAgentModel('video', { videoModelId: 'agent:workbuddy:kling' }, catalog)).toBeUndefined();
  });

  it('counts as no Pireel model chosen', () => {
    const listed = [{ id: 'gpt-image', kind: 'image', default: true as const }, { id: 'agent:codex', kind: 'image' }, { id: 'seedance', kind: 'video' }];
    expect(chosenAgentModel('image', { imageModelId: 'agent:codex' }, listed)).toBeUndefined();
    expect(agentDefaultModel('image', { imageModelId: 'agent:codex' }, catalog)).toBe('gpt-image');
    expect(agentDefaultModel('video', { videoModelId: 'agent:workbuddy' }, catalog)).toBe('seedance');
    expect(markAgentDefaults(listed, { imageModelId: 'agent:codex', videoModelId: 'agent:workbuddy' })).toEqual(listed);
  });
});
