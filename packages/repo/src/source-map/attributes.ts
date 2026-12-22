/**
 * The source-location attribute convention. A dev build (or a tiny Babel/SWC/Vite plugin) can tag
 * rendered elements with where they were written; Clear A11Y then reports runtime findings at that
 * file and line. Recognized, in order of preference:
 *
 *   data-clear-a11y-src="src/components/Card.tsx:12[:5]"        (Clear A11Y convention)
 *   data-source-file="src/components/Card.tsx" data-source-line="12" [data-source-column="5"]
 *   data-inspector-relative-path="src/components/Card.tsx" data-inspector-line="12"
 *     [data-inspector-column="5"]                                (react-dev-inspector)
 *
 * The nearest ancestor-or-self carrying one of them wins (see `sourceAttributesProbe`).
 */

export const SOURCE_ATTRIBUTE = 'data-clear-a11y-src';

export const SOURCE_ATTRIBUTE_PAIRS: ReadonlyArray<
  readonly [file: string, line: string, column: string]
> = [
  ['data-source-file', 'data-source-line', 'data-source-column'],
  ['data-inspector-relative-path', 'data-inspector-line', 'data-inspector-column'],
];

/** Every attribute name the convention uses (what a page probe collects). */
export const SOURCE_ATTRIBUTE_NAMES: readonly string[] = [
  SOURCE_ATTRIBUTE,
  ...SOURCE_ATTRIBUTE_PAIRS.flat(),
];

export interface SourceRef {
  file: string;
  line: number;
  column?: number;
}

const positiveInt = (s: string | undefined): number | undefined => {
  if (!s || !/^\d+$/.test(s.trim())) return undefined;
  const n = Number(s);
  return n > 0 ? n : undefined;
};

/** "src/App.tsx:12" or "src/App.tsx:12:5" (also Windows paths like "C:\\app\\src\\App.tsx:12:5"). */
export function parseSourceRef(value: string): SourceRef | undefined {
  const m = /^(.+?):(\d+)(?::(\d+))?$/.exec(value.trim());
  if (!m) return undefined;
  const line = positiveInt(m[2]);
  if (!m[1] || !line) return undefined;
  const column = positiveInt(m[3]);
  return { file: m[1], line, ...(column ? { column } : {}) };
}

/** Source reference from a set of element attributes, or undefined when none is usable. */
export function sourceRefFromAttributes(
  attrs: Readonly<Record<string, string | undefined>>,
): SourceRef | undefined {
  const combined = attrs[SOURCE_ATTRIBUTE];
  if (combined) {
    const ref = parseSourceRef(combined);
    if (ref) return ref;
  }
  for (const [fileAttr, lineAttr, colAttr] of SOURCE_ATTRIBUTE_PAIRS) {
    const file = attrs[fileAttr]?.trim();
    const line = positiveInt(attrs[lineAttr]);
    if (!file || !line) continue;
    const column = positiveInt(attrs[colAttr]);
    return { file, line, ...(column ? { column } : {}) };
  }
  return undefined;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Longest snippet read for its first tag: snippets are short; this bounds the scan on any input. */
export const MAX_SNIPPET_CHARS = 4_096;

// Character checks without a regex per character: the scan can visit each of up to
// MAX_SNIPPET_CHARS characters once per `<`, so these run millions of times on hostile input.
const isSpace = (c: string | undefined) =>
  c === ' ' ||
  c === '\t' ||
  c === '\n' ||
  c === '\r' ||
  c === '\f' ||
  c === '\v' ||
  (c !== undefined && c > '~' && /\s/.test(c));
const isAsciiLetter = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isNameStart = (c: string | undefined) => c !== undefined && isAsciiLetter(c);
const isTagNameChar = (c: string | undefined) =>
  c !== undefined &&
  (isAsciiLetter(c) || (c >= '0' && c <= '9') || c === '_' || c === ':' || c === '-');

/**
 * The attributes of a start tag at `at` (the `<`), or undefined when no well-formed start tag
 * begins there. A hand-written scan, not a regex, so it can't backtrack: each attribute needs
 * whitespace before it, a value is `"…"`, `'…'` or unquoted text up to whitespace or `>`, and the
 * tag ends with `>` or `/>`. Later duplicates win.
 */
function startTagAt(html: string, at: number): Array<[string, string]> | undefined {
  const n = html.length;
  let j = at + 1;
  if (!isNameStart(html[j])) return undefined;
  while (j < n && isTagNameChar(html[j])) j++;
  const attrs: Array<[string, string]> = [];
  for (;;) {
    const gap = j;
    while (j < n && isSpace(html[j])) j++;
    if (html[j] === '>' || (html[j] === '/' && html[j + 1] === '>')) return attrs;
    if (j === gap || j >= n) return undefined;
    const nameStart = j;
    while (j < n && !isSpace(html[j]) && html[j] !== '=' && html[j] !== '>' && html[j] !== '/') j++;
    if (j === nameStart) return undefined;
    const name = html.slice(nameStart, j);
    let k = j;
    while (k < n && isSpace(html[k])) k++;
    if (html[k] !== '=') {
      attrs.push([name, '']);
      continue;
    }
    k++;
    while (k < n && isSpace(html[k])) k++;
    const quote = html[k];
    const close = quote === '"' || quote === "'" ? html.indexOf(quote, k + 1) : -1;
    const after = html[close + 1];
    // A quoted value is followed by whitespace, `>` or `/>`; otherwise it is read unquoted.
    if (
      close !== -1 &&
      (isSpace(after) || after === '>' || (after === '/' && html[close + 2] === '>'))
    ) {
      attrs.push([name, html.slice(k + 1, close)]);
      j = close + 1;
      continue;
    }
    // Unquoted, also a quote that is never closed or not followed by a separator (as the old
    // pattern read it): up to whitespace or `>`.
    const valueStart = k;
    while (k < n && !isSpace(html[k]) && html[k] !== '>') k++;
    if (k === valueStart) return undefined;
    attrs.push([name, html.slice(valueStart, k)]);
    j = k;
  }
}

/** Attributes of the first tag in an HTML snippet (a finding's `evidence.html`). */
export function attributesFromHtml(html: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!html) return out;
  const text = html.length > MAX_SNIPPET_CHARS ? html.slice(0, MAX_SNIPPET_CHARS) : html;
  for (let at = text.indexOf('<'); at !== -1; at = text.indexOf('<', at + 1)) {
    const attrs = startTagAt(text, at);
    if (!attrs) continue;
    for (const [name, raw] of attrs)
      out[name.toLowerCase()] = raw.replace(
        /&(amp|lt|gt|quot|apos);/g,
        (_, e: string) => ENTITIES[e] ?? _,
      );
    return out;
  }
  return out;
}

/**
 * Runs IN THE PAGE (pass it to Playwright's `locator.evaluate`): collects the source attributes of
 * the nearest ancestor-or-self that has any. Self-contained on purpose (Playwright serializes it),
 * so it repeats the attribute names instead of importing them.
 */
export function sourceAttributesProbe(el: Element): Record<string, string> | null {
  const names = [
    'data-clear-a11y-src',
    'data-source-file',
    'data-source-line',
    'data-source-column',
    'data-inspector-relative-path',
    'data-inspector-line',
    'data-inspector-column',
  ];
  for (let n: Element | null = el; n; n = n.parentElement) {
    const found: Record<string, string> = {};
    for (const name of names) {
      const v = n.getAttribute(name);
      if (v !== null) found[name] = v;
    }
    if (Object.keys(found).length) return found;
  }
  return null;
}
