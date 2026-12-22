/**
 * Elements in the Svelte compiler's legacy AST (`parse()` in Svelte 4 and 5 without `modern`),
 * which both versions write in the same shape. Works on plain objects, so it tests without Svelte.
 */
import { COMPUTED, type AstNode, type AttributeValue, type ElementInfo } from '../element.js';

/** Node types that are elements or components in the template. */
const ELEMENT_TYPES = new Set([
  'Element',
  'InlineComponent',
  'Slot',
  'Title',
  'Head',
  'Body',
  'Window',
  'Document',
  'Options',
]);

const isDomTag = (tag: string) => /^[a-z][a-z0-9]*$/.test(tag);

/** Keys never followed: positions and expressions hold no template elements. */
const SKIP_KEYS = new Set(['parent', 'expression', 'loc', 'name_loc', 'tag', 'context', 'key']);

const isNode = (v: unknown): v is AstNode =>
  !!v && typeof v === 'object' && typeof (v as AstNode).start === 'number';

/**
 * Innermost element or component whose range holds `index`. Walks every child list (`children`,
 * `else`, `pending`, `then`, `catch`), with a visited set against shared nodes.
 */
export function svelteElementAt(root: AstNode | undefined, index: number): AstNode | undefined {
  let found: AstNode | undefined;
  const seen = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length) {
    const v = stack.pop();
    if (!v || typeof v !== 'object' || seen.has(v)) continue;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) stack.push(item);
      continue;
    }
    const node = v as AstNode;
    if (isNode(node)) {
      const end = typeof node.end === 'number' ? node.end : node.start;
      if (index < node.start || index >= end) continue;
      if (
        ELEMENT_TYPES.has(String(node.type)) &&
        (!found || node.start >= found.start) &&
        (!found || end <= (found.end as number))
      )
        found = node;
    }
    for (const [key, child] of Object.entries(node)) {
      if (SKIP_KEYS.has(key) || key === 'attributes') continue;
      if (child && typeof child === 'object') stack.push(child);
    }
  }
  return found;
}

function attributeValue(value: unknown): AttributeValue {
  if (value === true) return true;
  const parts = Array.isArray(value) ? (value as AstNode[]) : [value as AstNode];
  let text = '';
  for (const p of parts) {
    if (p?.type !== 'Text') return COMPUTED;
    text += String(p.data ?? p.raw ?? '');
  }
  return text;
}

/**
 * Info for a legacy-AST element. Spread props (`{...rest}`) and actions (`use:tooltip`, which can
 * set any attribute when the element mounts) count as attributes source can't see.
 */
export function fromSvelteElement(node: AstNode): ElementInfo {
  const tag = String(node.name ?? '');
  const attributes: Record<string, AttributeValue> = {};
  let hasSpread = false;
  for (const attr of (node.attributes ?? []) as AstNode[]) {
    const name = String(attr.name ?? '');
    switch (attr.type) {
      case 'Attribute':
        attributes[name] = attributeValue(attr.value);
        break;
      case 'Spread':
      case 'Action':
        hasSpread = true;
        break;
      case 'EventHandler':
        attributes[`on:${name}`] = true;
        break;
      case 'Binding':
        if (name !== 'this') attributes[name] = COMPUTED;
        break;
      default:
        break;
    }
  }
  return {
    tag,
    attributes,
    hasSpread,
    isDomElement: node.type === 'Element' && isDomTag(tag),
    syntax: 'svelte',
  };
}

/** Offset just past the element's start tag (`<img src="a.png">`), at most `text.length`. */
export function startTagEnd(node: AstNode, text: string): number {
  let from = Number(node.start) + 1;
  for (const attr of (node.attributes ?? []) as AstNode[])
    if (typeof attr.end === 'number' && attr.end > from) from = attr.end;
  const close = text.indexOf('>', from);
  return close < 0 ? text.length : close + 1;
}
