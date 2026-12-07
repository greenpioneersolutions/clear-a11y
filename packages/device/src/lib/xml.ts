/**
 * A minimal XML element parser for Appium page source: elements, attributes and nesting. Text
 * content, comments, processing instructions and CDATA are skipped (page source keeps everything
 * in attributes). No dependency, no entity expansion beyond the five predefined entities and
 * numeric references, so a hostile page source cannot expand into anything large.
 */
export interface XmlElement {
  name: string;
  attributes: Record<string, string>;
  children: XmlElement[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e.startsWith('#x')) return safeCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith('#')) return safeCodePoint(parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? '';
  });
}

function safeCodePoint(n: number): string {
  return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
}

const TAG = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTR = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Sections that hold no elements, by their opening and closing text. */
const SPECIAL_SECTIONS: readonly (readonly [open: string, close: string])[] = [
  ['<?', '?>'],
  ['<!--', '-->'],
  ['<![CDATA[', ']]>'],
  ['<!DOCTYPE', '>'],
];

/**
 * Removes processing instructions, comments, CDATA sections and the doctype in one pass with
 * indexOf (no regex backtracking on hostile input). An unterminated section runs to the end.
 */
export function stripSpecialSections(xml: string): string {
  let out = '';
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      out += xml.slice(i);
      break;
    }
    out += xml.slice(i, lt);
    const section = SPECIAL_SECTIONS.find(
      ([open]) => xml.slice(lt, lt + open.length).toUpperCase() === open.toUpperCase(),
    );
    if (!section) {
      out += '<';
      i = lt + 1;
      continue;
    }
    const end = xml.indexOf(section[1], lt + section[0].length);
    i = end === -1 ? xml.length : end + section[1].length;
  }
  return out;
}

/** Parses the document and returns its root element. Throws on an empty or unbalanced document. */
export function parseXml(xml: string): XmlElement {
  const body = stripSpecialSections(xml);
  const stack: XmlElement[] = [];
  let root: XmlElement | undefined;
  for (const m of body.matchAll(TAG)) {
    const [, closing, name, rawAttrs, selfClosing] = m;
    if (closing) {
      const open = stack.pop();
      if (!open || open.name !== name) throw new Error(`Malformed XML: unexpected </${name}>`);
      continue;
    }
    const attributes: Record<string, string> = {};
    for (const a of rawAttrs.matchAll(ATTR)) attributes[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
    const el: XmlElement = { name, attributes, children: [] };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(el);
    else if (!root) root = el;
    else throw new Error('Malformed XML: more than one root element');
    if (!selfClosing) stack.push(el);
  }
  if (!root) throw new Error('Malformed XML: no root element');
  if (stack.length)
    throw new Error(`Malformed XML: <${stack[stack.length - 1].name}> is not closed`);
  return root;
}
