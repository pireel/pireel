import parse from 'css-tree/parser';
import generate from 'css-tree/generator';
import walk from 'css-tree/walker';
import type { CssNode, StyleSheet } from 'css-tree';
import { hashSection } from './stable-json';

export interface SharedComponentSheet {
  key: string;
  css: string;
}
export interface ComponentStyleResult {
  html: string;
  warnings: string[];
  sheets?: SharedComponentSheet[];
}
export const SHARED_SHEET_ATTRIBUTE = 'data-hf-sheet';
export const sharedSheetPlaceholder = (key: string): string => `<!--hf-sheet:${key}-->`;
const cache = new Map<string, ComponentStyleResult>();
const MAX_CACHE_ENTRIES = 32;

const PLAIN_SELECTOR_PARTS = new Set(['TypeSelector', 'ClassSelector', 'IdSelector', 'AttributeSelector', 'PseudoClassSelector', 'PseudoElementSelector', 'Combinator']);

function anchoredToRoot(sheet: StyleSheet): boolean {
  let anchored = true;
  sheet.children.forEach((node) => {
    if (node.type !== 'Rule' || node.prelude.type !== 'SelectorList') { anchored = false; return; }
    node.block.children.forEach((child) => { if (child.type !== 'Declaration') anchored = false; });
    node.prelude.children.forEach((selector) => {
      if (selector.type !== 'Selector') { anchored = false; return; }
      let rooted = false;
      selector.children.forEach((part) => {
        if (!PLAIN_SELECTOR_PARTS.has(part.type)) anchored = false;
        else if (part.type === 'Combinator' && part.name !== ' ' && part.name !== '>') anchored = false;
        else if ((part.type === 'PseudoClassSelector' || part.type === 'PseudoElementSelector') && part.children) anchored = false;
        else if (part.type === 'PseudoClassSelector' && part.name.toLowerCase() === 'scope') rooted = true;
      });
      if (!rooted) anchored = false;
    });
  });
  return anchored;
}

export function compileComponentStyles(html: string, componentId: string, options: { share?: boolean } = {}): ComponentStyleResult {
  const key = `${options.share ? 'shared' : 'own'}\0${componentId}\0${html}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const warnings: string[] = [];
  const sheets: SharedComponentSheet[] = [];
  const anchor = `([id=${JSON.stringify(componentId)}])`;
  const scopedHtml = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_tag, attributes: string, css: string) => {
    try {
      const recovered = new Map<CssNode, string>();
      const sheet = parse(css, { onParseError: (error, node) => recovered.set(node, error.message) }) as StyleSheet;
      const ancestors: CssNode[] = [];
      const discarded = new Set<CssNode>();
      walk(sheet, {
        enter(node: CssNode) {
          const warning = recovered.get(node);
          if (warning && ancestors.at(-1)?.type !== 'Block') {
            let owner: CssNode | undefined;
            for (let i = ancestors.length - 1; i >= 0; i -= 1) {
              const parent = ancestors[i]!;
              if (parent.type === 'Rule' || parent.type === 'Atrule') { owner = parent; break; }
            }
            discarded.add(owner ?? node);
            warnings.push(`CSS rule omitted during rendering: ${warning}`);
          }
          ancestors.push(node);
        },
        leave() { ancestors.pop(); },
      });
      walk(sheet, { visit: 'Rule', leave(rule, item, list) {
        if ((discarded.has(rule) || rule.block.children.isEmpty) && item && list) list.remove(item);
      } });
      walk(sheet, { visit: 'Atrule', leave(rule, item, list) {
        if (discarded.has(rule) && item && list) list.remove(item);
      } });
      walk(sheet, { visit: 'Raw', leave(node, item, list) {
        if (discarded.has(node) && item && list) list.remove(item);
      } });
      if (sheet.children.isEmpty) return '';
      const wrapper = parse(`@scope ${anchor}{}`) as StyleSheet;
      const scope = wrapper.children.first;
      if (scope?.type !== 'Atrule' || !scope.block) throw new Error('Unable to construct component scope');
      const existing = sheet.children.size === 1 ? sheet.children.first : undefined;
      if (existing?.type === 'Atrule' && existing.name === 'scope' && existing.prelude && existing.block && scope.prelude
        && generate(existing.prelude) === generate(scope.prelude)) sheet.children = existing.block.children as StyleSheet['children'];
      walk(sheet, { visit: 'IdSelector', enter(node, item) {
        if (node.name === componentId && item) {
          item.data = { type: 'PseudoClassSelector', name: 'scope', children: null };
        }
      } });
      walk(sheet, { visit: 'AttributeSelector', enter(node, item) {
        if (node.name.name === 'id' && node.matcher === '=' && node.value && (node.value.type === 'String' ? node.value.value : node.value.name) === componentId && !node.flags && item) {
          item.data = { type: 'PseudoClassSelector', name: 'scope', children: null };
        }
      } });
      if (sheet.children.isEmpty) return '';
      if (anchoredToRoot(sheet)) {
        const portable = generate(sheet);
        const shared = options.share && !attributes.trim() && !/url\(/i.test(portable) ? hashSection(portable).replaceAll('.', '-') : null;
        walk(sheet, { visit: 'PseudoClassSelector', enter(node, item) {
          if (node.name.toLowerCase() === 'scope' && !node.children && item) {
            item.data = shared
              ? { type: 'AttributeSelector', name: { type: 'Identifier', name: SHARED_SHEET_ATTRIBUTE }, matcher: '~=', value: { type: 'String', value: shared }, flags: null }
              : { type: 'AttributeSelector', name: { type: 'Identifier', name: 'id' }, matcher: '=', value: { type: 'String', value: componentId }, flags: null };
          }
        } });
        if (shared) {
          if (!sheets.some((entry) => entry.key === shared)) sheets.push({ key: shared, css: generate(sheet) });
          return sharedSheetPlaceholder(shared);
        }
        return `<style${attributes}>${generate(sheet)}</style>`;
      }
      scope.block.children = sheet.children;
      return `<style${attributes}>${generate(wrapper)}</style>`;
    } catch (error) {
      const detail = error as { reason?: string; message?: string; line?: number; column?: number };
      warnings.push(`CSS stylesheet omitted during rendering: ${detail.reason ?? detail.message ?? 'invalid stylesheet'}${detail.line ? ` at ${detail.line}:${detail.column ?? 1}` : ''}`);
      return '';
    }
  });
  const result: ComponentStyleResult = options.share ? { html: scopedHtml, warnings, sheets } : { html: scopedHtml, warnings };
  if (html.length <= 64_000) {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(key, result);
  }
  return result;
}
