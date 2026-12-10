/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2, type EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { projectDocumentToComposition } from '@pireel/studio-engine/project-document';
import { assembleHtml } from '@pireel/studio-engine/assemble';
import { isSentenceCaption, type Composition } from '@pireel/studio-engine/composition';
import { renderV3State } from '@pireel/studio-engine/agent-surface-v3/state';
import { captionTemplateProbeIssues, normalizeCaptionTemplate, type CaptionTemplateMake } from '@pireel/studio-engine/caption-template';

const GSAP = readFileSync(resolve(__dirname, 'vendor/gsap.min.js'), 'utf8');

const KARAOKE = `function (props, ctx) {
  var html = '<div class="cap">' + ctx.words.map(function (w, i) {
    return '<span class="w" data-i="' + i + '">' + w.text + '</span>' + (w.space ? ' ' : '');
  }).join('') + '</div>';
  return {
    html: html,
    animate: function (tl, el) { tl.from(el.querySelector('.cap'), { opacity: 0, duration: 0.1 }, 0); },
    frame: function (t, el, ctx) {
      var spans = el.querySelectorAll('.w');
      for (var i = 0; i < spans.length; i++) spans[i].setAttribute('data-on', i === ctx.active ? '1' : '0');
      el.querySelector('.cap').style.color = props.accent;
    },
  };
}`;

const TEMPLATE = {
  id: 'karaoke-box',
  label: 'Karaoke box',
  css: '.cap { font-family: var(--font-body); } .w[data-on="1"] { color: var(--hl, #ffe600); }',
  source: KARAOKE,
  propsSchema: JSON.stringify({ accent: { type: 'string', format: 'color', title: 'Colour', default: '#ffffff' } }),
};

const WORDS = ['今天', '我们', '聊', '字幕', '模板', '怎么', '做', '才', '好看'];

function captioned(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10 }] }).document!;
  const words = WORDS.map((text, index) => ({ text, start: index * 0.5, end: index * 0.5 + 0.4 }));
  document.semantics.transcripts.cam = [{ start: 0, end: 4.5, text: WORDS.join(''), words }];
  document = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'cam-clip', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 }] }).document!;
  const on = runAgentTimelineTool(document, 'set_captions', { on: true, template: TEMPLATE });
  expect(on.ok, on.error).toBe(true);
  return on.document!;
}

function runPage(comp: Composition): (atSec: number) => Array<{ start: number; words: string[]; active: string | null; color: string }> {
  const html = assembleHtml(comp);
  const head = /<head>([\s\S]*)<\/head>/.exec(html)![1]!;
  const body = /<div id="root"[^>]*>([\s\S]*)<\/div>\n<script src=/.exec(html)![1]!;
  document.head.innerHTML = head.replace(/<script>[\s\S]*?<\/script>/g, '');
  document.body.innerHTML = `<div id="root">${body}</div>`;
  for (const style of head.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    const el = document.createElement('style');
    el.textContent = style[1]!.replace(/@scope \(\.caption-template\) \{\n([\s\S]*)\n\}$/, '$1');
    document.head.appendChild(el);
  }
  const win = window as unknown as { gsap?: unknown; __timelines?: Record<string, { time(t: number): void; duration(): number }> };
  if (!win.gsap) new Function(GSAP).call(window);
  for (const script of [...head.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map((match) => match[1]!)) new Function(script)();
  const inline = /<script>\nwindow\.__timelines = [\s\S]*?\n([\s\S]*)\n<\/script>\n<\/body>/.exec(html)![1]!;
  win.__timelines = {};
  new Function(inline)();
  const cues = comp.blocks.filter(isSentenceCaption).sort((a, b) => a.startSec - b.startSec);
  return (atSec) => cues.filter((cue) => atSec >= cue.startSec && atSec < cue.startSec + cue.durationSec).map((cue) => {
    const tl = win.__timelines![cue.id]!;
    tl.time(Math.max(0, Math.min(atSec - cue.startSec, tl.duration())));
    const host = document.querySelector(`#${cue.id} .caption-template`)!;
    const spans = [...host.querySelectorAll('.w')];
    return {
      start: cue.startSec,
      words: spans.map((span) => span.textContent ?? ''),
      active: spans.find((span) => span.getAttribute('data-on') === '1')?.textContent ?? null,
      color: (host.querySelector('.cap') as HTMLElement).style.color,
    };
  });
}

describe('caption templates', () => {
  it('validates the template like a look piece and keeps only scalar props', () => {
    expect(normalizeCaptionTemplate(TEMPLATE).template).toMatchObject({ id: 'karaoke-box', propsSchema: { properties: { accent: { default: '#ffffff' } } } });
    const bad = normalizeCaptionTemplate({ id: 'Bad Id', source: 'function () { return { html: String(Math.random()) }; }', css: '@import url(https://x/y.css);', propsSchema: '{"rows":{"type":"array"}}', layout: 'side' });
    const messages = bad.issues.map((issue) => `${issue.path} ${issue.message}`).join('\n');
    expect(messages).toMatch(/template\.id .*lowercase/);
    expect(messages).toMatch(/template\.source .*randomness/);
    expect(messages).toMatch(/template\.css .*external/);
    expect(messages).toMatch(/propsSchema.*scalars/);
    expect(messages).toMatch(/template\.layout/);
  });

  it('draws each cue from its own words, with the spoken word active at its frame', () => {
    const document = captioned();
    const comp = projectDocumentToComposition(document);
    const cues = comp.blocks.filter(isSentenceCaption);
    expect(cues.length).toBeGreaterThan(0);
    const at = runPage(comp);
    const shown = (sec: number) => at(sec)[0]!;
    expect(shown(0.1).active).toBe('今天');
    expect(shown(1.1).active).toBe('聊');
    expect(shown(2.6).active).toBe('怎么');
    expect(shown(4.2).active).toBe('好看');
    const everyWord = [...new Set(cues.flatMap((cue) => at(cue.startSec + 0.01)[0]!.words))];
    expect(everyWord).toEqual(WORDS);
    expect(shown(0.1).color).toBe('rgb(255, 255, 255)');
    expect(shown(0.6).active).toBe('我们');
  });

  it('follows a recut: the cut word is gone, later words play earlier and stay active on time', () => {
    const document = captioned();
    const cut = runAgentTimelineTool(document, 'ripple_delete_ranges', { ranges: [[30, 45]] });
    expect(cut.ok, cut.error).toBe(true);
    const comp = projectDocumentToComposition(cut.document!);
    expect(comp.captionStyle?.template?.id).toBe('karaoke-box');
    const at = runPage(comp);
    const shownWords = [...new Set(comp.blocks.filter(isSentenceCaption).flatMap((cue) => at(cue.startSec + 0.01)[0]!.words))];
    expect(shownWords).not.toContain('聊');
    expect(shownWords).toContain('字幕');
    expect(at(1.1)[0]!.active).toBe('字幕');
  });

  it('takes prop values from the inspector and goes back to a preset on request', () => {
    const document = captioned();
    const tweaked = runAgentTimelineTool(document, 'set_captions', { templateProps: [{ key: 'accent', value: '#ff0000' }] });
    expect(tweaked.ok, tweaked.error).toBe(true);
    expect((tweaked.data as { template: { props: Record<string, unknown> } }).template.props).toEqual({ accent: '#ff0000' });
    expect(runPage(projectDocumentToComposition(tweaked.document!))(0.1)[0]!.color).toBe('rgb(255, 0, 0)');
    const unknown = runAgentTimelineTool(document, 'set_captions', { templateProps: [{ key: 'size', value: 2 }] });
    expect(unknown.ok).toBe(false);
    expect(JSON.stringify(unknown.data)).toContain('accent');
    const revised = runAgentTimelineTool(tweaked.document!, 'set_captions', { template: { id: 'karaoke-box', label: 'Karaoke 2' } });
    expect(revised.ok, revised.error).toBe(true);
    expect(revised.document!.appearance.captionStyle).toMatchObject({ template: { label: 'Karaoke 2', source: KARAOKE }, templateProps: { accent: '#ff0000' } });
    const state = renderV3State(revised.document!);
    expect(state.tracks.flatMap((track) => track.captions ? [track.captions.template] : [])).toEqual([{ id: 'karaoke-box', label: 'Karaoke 2', layout: 'anchor', props: { accent: '#ff0000' } }]);
    const preset = runAgentTimelineTool(revised.document!, 'set_captions', { preset: 'ln-clean' });
    expect(preset.ok, preset.error).toBe(true);
    expect(preset.document!.appearance.captionStyle?.template).toBeUndefined();
    expect(preset.document!.appearance.captionStyle?.templateProps).toBeUndefined();
    expect(assembleHtml(projectDocumentToComposition(preset.document!))).not.toContain('__captionTemplate');
    expect(runAgentTimelineTool(document, 'set_captions', { preset: 'ln-clean', template: TEMPLATE }).ok).toBe(false);
  });

  it('refuses a template that does not show the words it is given, or throws', () => {
    const host = () => document.createElement('div');
    const inert = new Proxy(function () {}, { get: (_t, key) => (key === 'then' ? undefined : () => inert), apply: () => inert });
    const make = (source: string) => new Function('return (' + source + ')')() as CaptionTemplateMake;
    expect(captionTemplateProbeIssues(make(KARAOKE), { accent: '#fff' }, host, inert, { width: 1080, height: 1920 })).toEqual([]);
    const fixed = captionTemplateProbeIssues(make('function () { return { html: "<b>Subscribe now</b>" }; }'), {}, host, inert, { width: 1080, height: 1920 });
    expect(fixed[0]!.message).toMatch(/does not show "Hello", "there"/);
    const oneWord = 'function (p, ctx) { return { html: "<b></b>", frame: function (t, el, c) { el.firstChild.textContent = c.active >= 0 ? c.words[c.active].text : ""; } }; }';
    expect(captionTemplateProbeIssues(make(oneWord), {}, host, inert, { width: 1080, height: 1920 })).toEqual([]);
    const throws = captionTemplateProbeIssues(make('function () { throw new Error("boom"); }'), {}, host, inert, { width: 1080, height: 1920 });
    expect(throws[0]!.message).toMatch(/threw .*boom/);
    expect(captionTemplateProbeIssues(null, {}, host, inert, { width: 1080, height: 1920 })[0]!.message).toMatch(/did not compile/);
  });

  it('keeps one broken template from breaking the page', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const comp = projectDocumentToComposition(captioned());
    const broken = { ...comp, captionStyle: { ...comp.captionStyle, template: { ...comp.captionStyle!.template!, source: 'function ( { nope' } } };
    expect(() => runPage(broken)).not.toThrow();
    expect(document.querySelector('.caption-template')!.innerHTML).toBe('');
    expect(warn).toHaveBeenCalledWith('[caption template] failed to compile', 'karaoke-box', expect.anything());
    warn.mockRestore();
  });
});

describe('the caption template host', () => {
  it('centres a template\'s lines unless the template aligns them itself', async () => {
    const { captionTemplateHost } = await import('@pireel/studio-engine/caption-template');
    expect(captionTemplateHost('anchor', { xPct: 50, yPct: 89, wPct: 80 }, 64)).toContain('text-align:center');
    expect(captionTemplateHost('frame', { xPct: 50, yPct: 89, wPct: 80 }, 64)).toContain('text-align:center');
  });
});
