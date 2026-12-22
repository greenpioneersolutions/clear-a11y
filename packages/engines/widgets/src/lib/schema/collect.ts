import type { SchemaNode } from './types.js';

/** At most this many elements are read from a page; larger pages are checked as `truncated`. */
export const MAX_SCHEMA_NODES = 30_000;

export interface SchemaSnapshot {
  nodes: SchemaNode[];
  truncated: boolean;
}

/**
 * Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope.
 * Lists the document's elements in tree order with the attributes the widget schema check reads.
 * Only elements a finding can name get a selector (building one costs a query per element): those
 * with a relationship attribute and those whose id a relationship attribute refers to.
 */
export function collectSchemaNodes(max: number): SchemaSnapshot {
  const h = window.__clearA11y!;
  const ATTRS = [
    'id',
    'role',
    'type',
    'href',
    'list',
    'multiple',
    'size',
    'aria-haspopup',
    'aria-controls',
    'aria-owns',
    'aria-activedescendant',
  ];
  const RELATIONS = ['aria-haspopup', 'aria-controls', 'aria-owns', 'aria-activedescendant'];
  const referenced = new Set<string>();
  for (const el of Array.from(
    document.querySelectorAll('[aria-controls], [aria-owns], [aria-activedescendant]'),
  )) {
    for (const name of RELATIONS)
      for (const id of (el.getAttribute(name) ?? '').split(/\s+/)) if (id) referenced.add(id);
  }
  const SKIP = new Set(['script', 'style', 'template', 'noscript', 'head']);
  const nodes: SchemaNode[] = [];
  const index = new Map<Element, number>();
  let truncated = false;
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) =>
      SKIP.has((n as Element).localName) ||
      (n as Element).parentElement?.namespaceURI === 'http://www.w3.org/2000/svg'
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (
    let el = walker.currentNode as Element | null;
    el;
    el = walker.nextNode() as Element | null
  ) {
    if (nodes.length >= max) {
      truncated = true;
      break;
    }
    const attrs: Record<string, string> = {};
    for (const name of ATTRS) {
      const v = el.getAttribute(name);
      if (v !== null) attrs[name] = v;
    }
    let text = false;
    for (const c of Array.from(el.childNodes)) {
      if (c.nodeType === Node.TEXT_NODE && (c.textContent ?? '').trim()) {
        text = true;
        break;
      }
    }
    index.set(el, nodes.length);
    nodes.push({
      tag: el.localName,
      parent: el.parentElement ? (index.get(el.parentElement) ?? -1) : -1,
      attrs,
      ...(text ? { text } : {}),
      ...(el.localName.includes('-') ? { opaque: true } : {}),
      selector:
        RELATIONS.some((n) => n in attrs) ||
        (attrs['id'] !== undefined && referenced.has(attrs['id']))
          ? h.selector(el)
          : '',
    });
  }
  return { nodes, truncated };
}
