'use client';


import { useEffect, useMemo, useRef, useState } from 'react';
import type { HighlighterCore } from 'shiki/core';

type Lang = 'html' | 'javascript';

type Hl = HighlighterCore;
let hlPromise: Promise<Hl> | null = null;
function getHighlighter(): Promise<Hl> {
  hlPromise ??= Promise.all([import('shiki/core'), import('shiki/engine/javascript')]).then(([core, engine]) =>
    core.createHighlighterCore({
      langs: [import('shiki/langs/html.mjs'), import('shiki/langs/javascript.mjs')],
      themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
      engine: engine.createJavaScriptRegexEngine(),
    }),
  );
  return hlPromise;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const METRICS = 'font-mono text-[11px] leading-[1.6] [tab-size:2]';

export function CodeEditor({
  value,
  onChange,
  language,
  readOnly = false,
  className = '',
}: {
  value: string;
  onChange: (v: string) => void;
  language: Lang;
  readOnly?: boolean;
  className?: string;
}) {
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [hl, setHl] = useState<Hl | null>(null);

  useEffect(() => {
    let alive = true;
    getHighlighter()
      .then((h) => {
        if (alive) setHl(h);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const highlighted = useMemo(() => {
    const padded = value.endsWith('\n') ? `${value} ` : value;
    if (!hl) return `<pre class="shiki"><code>${escapeHtml(padded)}</code></pre>`;
    try {
      return hl.codeToHtml(padded, { lang: language, themes: { light: 'github-light', dark: 'github-dark' } });
    } catch {
      return `<pre class="shiki"><code>${escapeHtml(padded)}</code></pre>`;
    }
  }, [hl, value, language]);

  const lineCount = useMemo(() => value.split('\n').length, [value]);

  const syncScroll = () => {
    const ta = taRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) gutterRef.current.style.transform = `translateY(${-ta.scrollTop}px)`;
  };
  useEffect(syncScroll, [highlighted]);

  const insertText = (text: string) => {
    const ta = taRef.current;
    if (!ta) return;
    ta.focus();
    let ok = false;
    try {
      ok = document.execCommand('insertText', false, text);
    } catch {
      ok = false;
    }
    if (!ok) {
      ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
      onChange(ta.value);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    const ta = e.currentTarget;
    const { selectionStart: s, selectionEnd: en } = ta;

    if (e.key === 'Tab') {
      e.preventDefault();
      const multiline = value.slice(s, en).includes('\n');
      if (!multiline && !e.shiftKey) {
        insertText('  ');
        return;
      }
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const lineEnd = en > lineStart && value[en - 1] === '\n' ? en - 1 : en;
      const seg = value.slice(lineStart, lineEnd);
      const next = e.shiftKey
        ? seg.replace(/^ {1,2}/gm, '')
        : seg.replace(/^/gm, '  ');
      if (next === seg) return;
      ta.setRangeText(next, lineStart, lineEnd, 'select');
      onChange(ta.value);
      return;
    }

    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const indent = /^[ \t]*/.exec(value.slice(lineStart, s))?.[0] ?? '';
      if (indent) {
        e.preventDefault();
        insertText(`\n${indent}`);
      }
    }
  };

  return (
    <div className={`bg-panel-2 relative min-h-0 overflow-hidden ${className}`}>
      <div className="border-line bg-panel-2 absolute bottom-0 left-0 top-0 z-[1] w-9 overflow-hidden border-r">
        <div ref={gutterRef} className={`text-ink-4 select-none py-3 pr-1.5 text-right ${METRICS}`}>
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
      </div>
      <pre
        ref={preRef}
        aria-hidden
        className={`pointer-events-none absolute bottom-0 left-9 right-0 top-0 m-0 overflow-hidden p-3 whitespace-pre ${METRICS} [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:!p-0 [&_code]:!font-mono`}
        dangerouslySetInnerHTML={{ __html: highlighted }}
      />
      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
        onKeyDown={onKeyDown}
        readOnly={readOnly}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        wrap="off"
        className={`caret-ink absolute bottom-0 left-9 right-0 top-0 resize-none overflow-auto bg-transparent p-3 whitespace-pre text-transparent outline-none read-only:opacity-60 ${METRICS}`}
      />
    </div>
  );
}
