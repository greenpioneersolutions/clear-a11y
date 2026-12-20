import { z } from 'zod';

/**
 * A small structured copy of the element a tester logged, plus its nearest meaningful ancestor,
 * with computed styles inlined. It is captured on the live page (snapshot-capture.ts), sanitized
 * here in Node before it is saved, and rendered as a fixture draft (missed.ts).
 *
 * The page is untrusted and may be a private site: sanitizing replaces all text with placeholders,
 * removes URLs, scripts, classes and data attributes, renames ids, and keeps only attributes and
 * styles that shape what assistive technology and the screen show.
 */
export interface SnapshotText {
  text: string;
}

export interface SnapshotElement {
  /** Local name: "button", "svg", "linearGradient". */
  tag: string;
  /** Attributes in document order. */
  attrs: Array<[string, string]>;
  /** Computed styles that differ from the browser default (or the parent, for inherited ones). */
  style?: Record<string, string>;
  /** The element the tester marked. */
  target?: boolean;
  children: SnapshotNode[];
}

export type SnapshotNode = SnapshotElement | SnapshotText;

export interface ElementSnapshot {
  version: 1;
  /** The page's `lang`, when it has a valid-looking one. */
  lang?: string;
  root: SnapshotElement;
  /** True when the capture or the sanitizer cut the tree short. */
  truncated?: boolean;
  /** What the first sanitizing pass removed (kept, so later passes can still report it). */
  removed?: SanitizeReport;
}

const SnapshotTextSchema = z.object({ text: z.string().max(20_000) });

export const SnapshotElementSchema: z.ZodType<SnapshotElement> = z.lazy(() =>
  z.object({
    tag: z.string().min(1).max(100),
    attrs: z.array(z.tuple([z.string().max(200), z.string().max(20_000)])).max(200),
    style: z.record(z.string().max(100), z.string().max(2_000)).optional(),
    target: z.boolean().optional(),
    children: z.array(z.union([SnapshotTextSchema, SnapshotElementSchema])).max(2_000),
  }),
);

export const ElementSnapshotSchema = z.object({
  version: z.literal(1),
  lang: z.string().max(100).optional(),
  root: SnapshotElementSchema,
  truncated: z.boolean().optional(),
  removed: z
    .object({
      removedElements: z.number().int().nonnegative(),
      removedScripts: z.number().int().nonnegative(),
      removedEventHandlers: z.number().int().nonnegative(),
      removedClasses: z.number().int().nonnegative(),
      removedInlineStyles: z.number().int().nonnegative(),
      removedDataAttributes: z.number().int().nonnegative(),
      removedUrls: z.number().int().nonnegative(),
      removedOtherAttributes: z.number().int().nonnegative(),
      renamedCustomElements: z.number().int().nonnegative(),
      danglingReferences: z.number().int().nonnegative(),
      truncated: z.boolean(),
    })
    .optional(),
});

/** The id the marked element gets in a draft, so the expected entry can point at `#missed-issue`. */
export const TARGET_ID = 'missed-issue';
export const TARGET_SELECTOR = `#${TARGET_ID}`;

/** Most element nodes a draft keeps. */
export const MAX_SNAPSHOT_ELEMENTS = 300;
const MAX_DEPTH = 40;

/** A grey box, so images keep their size without loading anything from the audited site. */
export const PLACEHOLDER_IMAGE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3Crect width='1' height='1' fill='%23ccc'/%3E%3C/svg%3E";
/** A square, in place of SVG path data (logos can identify a site). */
const PLACEHOLDER_PATH = 'M0 0h24v24H0z';

const LOREM =
  'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua'.split(
    ' ',
  );

/** Elements removed with everything inside them. */
const DROPPED_TAGS = new Set([
  'script',
  'noscript',
  'style',
  'link',
  'meta',
  'base',
  'template',
  'object',
  'embed',
  'applet',
  'frame',
  'frameset',
  'portal',
  // Obsolete raw-text elements: their content isn't parsed as markup, and `plaintext` swallows
  // the rest of the draft.
  'plaintext',
  'xmp',
  'noembed',
  'noframes',
]);

/** Attributes whose value is text people read or hear: replaced by placeholder text. */
const TEXT_ATTRS = new Set([
  'alt',
  'title',
  'placeholder',
  'value',
  'label',
  'summary',
  'abbr',
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
  'aria-placeholder',
  'aria-keyshortcuts',
  'aria-braillelabel',
  'aria-brailleroledescription',
]);

/** Attributes holding one or more ids: mapped to the draft's ids. */
const IDREF_ATTRS = new Set([
  'for',
  'form',
  'list',
  'headers',
  'popovertarget',
  'aria-labelledby',
  'aria-describedby',
  'aria-controls',
  'aria-owns',
  'aria-flowto',
  'aria-details',
  'aria-errormessage',
  'aria-activedescendant',
]);

/** Attributes kept when their value is a short token (no URL, no email, no markup). */
const TOKEN_ATTRS = new Set([
  'role',
  'tabindex',
  'type',
  'lang',
  'dir',
  'scope',
  'colspan',
  'rowspan',
  'span',
  'autocomplete',
  'inputmode',
  'enterkeyhint',
  'accesskey',
  'width',
  'height',
  'size',
  'maxlength',
  'minlength',
  'min',
  'max',
  'step',
  'rows',
  'cols',
  'start',
  'reversed',
  'open',
  'hidden',
  'disabled',
  'checked',
  'selected',
  'required',
  'readonly',
  'multiple',
  'inert',
  'contenteditable',
  'draggable',
  'spellcheck',
  'translate',
  'popover',
  'autofocus',
  'novalidate',
  'controls',
  'autoplay',
  'muted',
  'loop',
  'playsinline',
  'kind',
  'srclang',
  'viewbox',
  'focusable',
  'fill',
  'stroke',
  'stroke-width',
  'preserveaspectratio',
  'cx',
  'cy',
  'r',
  'x',
  'y',
  'rx',
  'ry',
]);

const TOKEN_VALUE = /^[A-Za-z0-9 _.:,;%()#+-]{0,80}$/;
/**
 * `scheme://`, `//host` or `www.`. Every `scheme://` contains `//`, so matching `//` alone finds the
 * same values without a scheme pattern that would rescan runs of letters from every position.
 */
const URL_LIKE = /\/\/|www\./i;
/** `url(#id)`, the only `url()` kept (an SVG paint server or clip path in the same draft). */
const LOCAL_URL_REF = /^url\(#([A-Za-z0-9_.:-]{1,80})\)$/;
const TAG_NAME = /^[A-Za-z][A-Za-z0-9-]{0,63}$/;
const ATTR_NAME = /^[A-Za-z_:][A-Za-z0-9_.:-]{0,63}$/;
const STYLE_NAME = /^-?[a-z][a-z-]{0,63}$/;
const STYLE_VALUE = /^[^;{}<>"'\\]{0,200}$/;
const LANG_VALUE = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8}){0,4}$/;

const isText = (n: SnapshotNode): n is SnapshotText => 'text' in n;

/**
 * True when some whitespace-free run looks like `name@host.tld` (text, `@`, then text with a dot
 * that is neither its first nor its last character). Scans by hand in linear time: values come
 * from the page, and a backtracking pattern takes quadratic time on long runs.
 */
export function looksLikeEmail(value: string): boolean {
  const stop = (c: string) => c === '@' || /\s/.test(c);
  let partStart = 0; // start of the current run of non-stop characters
  let prevPart = false; // the run before the `@` that ended the last run was non-empty
  for (let i = 0; i <= value.length; i++) {
    const c = value[i];
    if (c !== undefined && !stop(c)) continue;
    const part = value.slice(partStart, i);
    if (prevPart) {
      const dot = part.indexOf('.', 1);
      if (dot !== -1 && dot < part.length - 1) return true;
    }
    prevPart = c === '@' && part.length > 0;
    partStart = i + 1;
  }
  return false;
}

/** One placeholder word of the given length, capitalized when the original was. */
function placeholderWord(word: string, index: number): string {
  if (/^\d+$/.test(word)) return '0'.repeat(word.length);
  const base = LOREM[index % LOREM.length] as string;
  let out = base;
  while (out.length < word.length) out += base;
  out = out.slice(0, word.length);
  return /^\p{Lu}/u.test(word) ? out.charAt(0).toUpperCase() + out.slice(1) : out;
}

/**
 * Replaces text with placeholder words of the same lengths, so the layout stays close and nothing
 * from the page is kept: no names, URLs, emails or numbers. Runs of whitespace become one space.
 */
export function placeholderText(text: string): string {
  let i = 0;
  return text
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => (w ? placeholderWord(w, i++) : w))
    .join(' ');
}

/** What the sanitizer removed or changed, for the draft's notes. Counts only, never values. */
export interface SanitizeReport {
  removedElements: number;
  removedScripts: number;
  removedEventHandlers: number;
  removedClasses: number;
  removedInlineStyles: number;
  removedDataAttributes: number;
  removedUrls: number;
  removedOtherAttributes: number;
  renamedCustomElements: number;
  /** IDREFs that point at elements outside the draft. */
  danglingReferences: number;
  truncated: boolean;
}

export interface SanitizeResult {
  snapshot: ElementSnapshot;
  report: SanitizeReport;
}

function sanitizeStyle(style: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!style) return out;
  for (const [key, raw] of Object.entries(style)) {
    if (!STYLE_NAME.test(key) || key === 'content') continue;
    let value = raw.replace(/\s+/g, ' ').trim();
    if (key === 'font-family') {
      const v = value.toLowerCase();
      value = v.includes('monospace')
        ? 'monospace'
        : /(^|[,\s])serif\b/.test(v) && !v.includes('sans-serif')
          ? 'serif'
          : 'sans-serif';
    }
    if (/url\(/i.test(value) || URL_LIKE.test(value)) value = 'none';
    if (!STYLE_VALUE.test(value) || looksLikeEmail(value)) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Sanitizes a snapshot. Pure, deterministic and idempotent (sanitizing twice gives the same
 * result). The marked element gets id `missed-issue`.
 */
export function sanitizeSnapshot(input: ElementSnapshot): SanitizeResult {
  const report: SanitizeReport = {
    removedElements: 0,
    removedScripts: 0,
    removedEventHandlers: 0,
    removedClasses: 0,
    removedInlineStyles: 0,
    removedDataAttributes: 0,
    removedUrls: 0,
    removedOtherAttributes: 0,
    renamedCustomElements: 0,
    danglingReferences: 0,
    truncated: input.truncated === true,
  };

  // Pass 1: ids in the tree, in document order, so references keep pointing at the same element.
  const ids = new Map<string, string>();
  const present = new Set<string>();
  const collect = (el: SnapshotElement, depth: number) => {
    if (depth > MAX_DEPTH) return;
    const id = el.attrs.find(([n]) => n.toLowerCase() === 'id')?.[1];
    if (el.target) ids.set(id ?? '\u0000target', TARGET_ID);
    if (id !== undefined) {
      present.add(id);
      if (!ids.has(id)) ids.set(id, `id-${ids.size + 1}`);
    }
    for (const c of el.children) if (!isText(c)) collect(c, depth + 1);
  };
  collect(input.root, 0);
  // Re-number so the target's mapping doesn't leave a gap: id-1, id-2, ... in document order.
  let n = 0;
  for (const [key, value] of ids) if (value !== TARGET_ID) ids.set(key, `id-${++n}`);
  const mapId = (id: string) => {
    if (!present.has(id)) report.danglingReferences++;
    const known = ids.get(id);
    if (known) return known;
    const made = `id-${ids.size + 1}`;
    ids.set(id, made);
    return made;
  };

  const names = new Map<string, string>();
  const customTags = new Map<string, string>();
  let elements = 0;

  const walk = (el: SnapshotElement, depth: number): SnapshotElement | undefined => {
    const tag = TAG_NAME.test(el.tag) ? el.tag : '';
    if (!tag || DROPPED_TAGS.has(tag.toLowerCase())) {
      if (tag.toLowerCase() === 'script') report.removedScripts++;
      else report.removedElements++;
      return undefined;
    }
    if (depth > MAX_DEPTH || elements >= MAX_SNAPSHOT_ELEMENTS) {
      report.truncated = true;
      return undefined;
    }
    elements++;
    let outTag = tag;
    if (tag.includes('-') && !/^custom-element-\d+$/.test(tag)) {
      // Custom element names often carry a product or company name.
      const known = customTags.get(tag);
      if (known) outTag = known;
      else {
        outTag = `custom-element-${customTags.size + 1}`;
        customTags.set(tag, outTag);
        report.renamedCustomElements++;
      }
    }
    const lower = outTag.toLowerCase();

    const attrs: Array<[string, string]> = [];
    let hasId = false;
    for (const [rawName, rawValue] of el.attrs) {
      if (!ATTR_NAME.test(rawName)) {
        report.removedOtherAttributes++;
        continue;
      }
      const name = rawName.toLowerCase();
      const value = rawValue;
      if (name === 'id') {
        attrs.push(['id', ids.get(value) ?? mapId(value)]);
        hasId = true;
      } else if (name.startsWith('on')) report.removedEventHandlers++;
      else if (name === 'class') report.removedClasses++;
      else if (name === 'style') report.removedInlineStyles++;
      else if (name.startsWith('data-')) report.removedDataAttributes++;
      else if (name === 'href' || name === 'xlink:href') {
        if (lower === 'a' || lower === 'area') {
          const frag = /^#(.+)$/.exec(value.trim());
          const v = value.trim();
          attrs.push([
            'href',
            frag && present.has(frag[1] as string) ? `#${mapId(frag[1] as string)}` : '#',
          ]);
          if (v !== '#' && !frag) report.removedUrls++;
        } else report.removedUrls++;
      } else if (name === 'src') {
        if (value !== PLACEHOLDER_IMAGE) report.removedUrls++;
        if (
          lower === 'img' ||
          (lower === 'input' && el.attrs.some(([k, v]) => k === 'type' && v === 'image'))
        )
          attrs.push(['src', PLACEHOLDER_IMAGE]);
      } else if (name === 'd' && lower === 'path') attrs.push(['d', PLACEHOLDER_PATH]);
      else if (name === 'name') {
        const known = names.get(value) ?? `field-${names.size + 1}`;
        names.set(value, known);
        attrs.push(['name', known]);
      } else if (TEXT_ATTRS.has(name)) attrs.push([name, placeholderText(value)]);
      else if (IDREF_ATTRS.has(name)) {
        const refs = value.split(/\s+/).filter(Boolean);
        if (refs.length) attrs.push([name, refs.map(mapId).join(' ')]);
      } else if (name === 'lang') {
        if (LANG_VALUE.test(value) || value === '') attrs.push([name, value]);
        else report.removedOtherAttributes++;
      } else if (TOKEN_ATTRS.has(name) || (name.startsWith('aria-') && !TEXT_ATTRS.has(name))) {
        const localRef = LOCAL_URL_REF.exec(value.trim());
        if (/url\(/i.test(value)) {
          // SVG `fill="url(#gradient)"`: keep it pointing at the renamed element. Any other url()
          // loads something (and names a file) from the audited site.
          if (localRef && present.has(localRef[1] as string))
            attrs.push([name, `url(#${mapId(localRef[1] as string)})`]);
          else report.removedUrls++;
        } else if (TOKEN_VALUE.test(value) && !URL_LIKE.test(value) && !looksLikeEmail(value))
          attrs.push([
            name === 'viewbox'
              ? 'viewBox'
              : name === 'preserveaspectratio'
                ? 'preserveAspectRatio'
                : name,
            value,
          ]);
        else report.removedOtherAttributes++;
      } else if (
        [
          'srcset',
          'action',
          'formaction',
          'poster',
          'data',
          'cite',
          'background',
          'longdesc',
          'ping',
          'manifest',
          'codebase',
        ].includes(name)
      )
        report.removedUrls++;
      else report.removedOtherAttributes++;
    }
    if (el.target && !hasId) attrs.unshift(['id', TARGET_ID]);

    const children: SnapshotNode[] = [];
    for (const c of el.children) {
      if (isText(c)) {
        const text = placeholderText(c.text);
        if (text) children.push({ text });
      } else {
        const out = walk(c, depth + 1);
        if (out) children.push(out);
      }
    }
    const style = sanitizeStyle(el.style);
    return {
      tag: outTag,
      attrs,
      ...(Object.keys(style).length ? { style } : {}),
      ...(el.target ? { target: true } : {}),
      children,
    };
  };

  const root = walk(input.root, 0) ?? { tag: 'div', attrs: [], children: [] };
  const lang = input.lang && LANG_VALUE.test(input.lang) ? input.lang : undefined;
  return {
    snapshot: {
      version: 1,
      ...(lang ? { lang } : {}),
      root,
      ...(report.truncated ? { truncated: true } : {}),
      removed: input.removed ?? report,
    },
    report,
  };
}

/** Parses a stored snapshot (untrusted JSON) and sanitizes it. Undefined when it isn't one. */
export function readSnapshot(data: unknown): SanitizeResult | undefined {
  const parsed = ElementSnapshotSchema.safeParse(data);
  return parsed.success ? sanitizeSnapshot(parsed.data as ElementSnapshot) : undefined;
}

/** True when the tree contains the marked element. */
export function hasTarget(el: SnapshotElement): boolean {
  return el.target === true || el.children.some((c) => !isText(c) && hasTarget(c));
}

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

const escapeText = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, '&quot;');

/** Renders a (sanitized) snapshot as indented HTML. Escapes everything; never emits scripts. */
export function renderSnapshot(el: SnapshotElement, indent = ''): string {
  const style = el.style
    ? Object.entries(el.style)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ')
    : '';
  const attrs = [
    ...el.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`),
    ...(style ? [` style="${escapeAttr(style)}"`] : []),
  ].join('');
  const open = `${indent}<${el.tag}${attrs}>`;
  if (VOID.has(el.tag.toLowerCase())) return open;
  if (!el.children.length) return `${open}</${el.tag}>`;
  if (el.children.every(isText)) {
    return `${open}${escapeText(el.children.map((c) => (c as SnapshotText).text).join(''))}</${el.tag}>`;
  }
  const inner = el.children
    .map((c) =>
      isText(c)
        ? c.text.trim()
          ? `${indent}  ${escapeText(c.text.trim())}`
          : ''
        : renderSnapshot(c, `${indent}  `),
    )
    .filter(Boolean)
    .join('\n');
  return `${open}\n${inner}\n${indent}</${el.tag}>`;
}
