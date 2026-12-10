/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { MessageResponse } from './message';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const show = (text: string) => act(async () => root.render(createElement(MessageResponse, null, text)));

it('shows a link that is still arriving as its text, then as a link', async () => {
  const reply = 'See [site](https://example.com/a) now.';
  const start = reply.indexOf('[');
  const end = reply.indexOf(')') + 1;
  for (let cut = 1; cut <= reply.length; cut++) {
    await show(reply.slice(0, cut));
    const text = host.textContent ?? '';
    expect(text).not.toContain('[blocked]');
    if (cut > start && cut < end) expect(text).not.toContain('](');
  }
  const link = host.querySelector('[data-streamdown="link"]');
  expect(link?.textContent).toBe('site');
  expect(host.textContent).toBe('See site now.');
});
