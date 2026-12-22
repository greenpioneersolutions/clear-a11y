/**
 * Why an element is wider than a 320 CSS px viewport, and how to fix it (SC 1.4.10; WCAG
 * techniques C31, C32, C37 and C38). Pure: the probe measures the element and its parent, the
 * engine reads the winning declarations from the browser (`matched-styles.ts`), this module
 * decides what to name.
 */
import { describeDeclaration, type DeclaredValue, type NamedDeclaration } from './clip-cause.js';

/** Properties read for a reflow culprit and for its parent. */
export const REFLOW_PROPERTIES = [
  'width',
  'min-width',
  'white-space',
  'text-wrap-mode',
  'display',
  'flex-wrap',
  'grid-template-columns',
] as const;
export type ReflowProperty = (typeof REFLOW_PROPERTIES)[number];
export type ReflowDeclarations = Partial<Record<ReflowProperty, DeclaredValue>>;
/** A winning declaration with its property name. */
export type ReflowDeclaration = DeclaredValue & { property: ReflowProperty };

/** How a box lays out its children, as far as reflow is concerned. */
export type ReflowLayout = 'flex-row-nowrap' | 'grid' | 'other';

/** Computed facts about a culprit, measured by the probe at 320 CSS px. */
export interface CulpritStyle {
  /** Computed `width` and `min-width`, such as `600px` and `auto`. */
  width: string;
  minWidth: string;
  /** Its text doesn't wrap (`white-space: nowrap` or `pre`, or `text-wrap-mode: nowrap`). */
  nowrap: boolean;
  /** Image-like: an image, video, canvas, SVG, frame or object. */
  media: boolean;
  /** A form field or its label: WCAG technique C38 fits. */
  formField: boolean;
  /** Its own layout: a flex row that doesn't wrap makes its children push it wider. */
  layout: ReflowLayout;
  /** The composed parent below `<body>`, when it lays its children out in a row or grid. */
  parent?: { id: number; selector: string; layout: ReflowLayout };
}

export type ReflowCauseKind = 'media' | 'fixed-width' | 'nowrap' | 'flex-row' | 'grid-columns';

export interface ReflowCause {
  kind: ReflowCauseKind;
  /** The declarations behind it, on the element or (for a flex row or grid) on its parent. */
  declarations: ReflowDeclaration[];
  /** A fix written for the cause. */
  fix: string;
}

const ABSOLUTE_UNITS = new Set(['px', 'pt', 'pc', 'cm', 'mm', 'q', 'in', 'em', 'rem', 'ch', 'ex']);

/**
 * True for a length that doesn't shrink with the viewport: a number with an absolute or
 * font-relative unit and no percentage anywhere (`600px`, `40rem`; not `100%`,
 * `calc(100% - 2rem)`, `min(100%, 600px)`, `auto` or `0`). Parsed by hand, bounded by length.
 */
export function isRigidLength(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.slice(0, 200).toLowerCase();
  if (v.includes('%') || v.includes('vw') || v.includes('fit-content')) return false;
  let found = false;
  let i = 0;
  while (i < v.length) {
    const ch = v.charCodeAt(i);
    if (ch < 48 || ch > 57) {
      i++;
      continue;
    }
    // A number: digits and dots, then its unit letters.
    let j = i;
    let nonZero = false;
    while (j < v.length) {
      const c = v.charCodeAt(j);
      if (c >= 49 && c <= 57) nonZero = true;
      else if (c !== 48 && c !== 46) break;
      j++;
    }
    let k = j;
    while (k < v.length && v.charCodeAt(k) >= 97 && v.charCodeAt(k) <= 122) k++;
    // Part of a name such as `h1` or `translate3d`: the number follows a letter.
    const prev = i > 0 ? v.charCodeAt(i - 1) : 0;
    const inName = (prev >= 97 && prev <= 122) || prev === 45;
    if (!inName && nonZero && ABSOLUTE_UNITS.has(v.slice(j, k))) found = true;
    i = k > i ? k : i + 1;
  }
  return found;
}

const isNowrap = (v: string | undefined): boolean => {
  const value = (v ?? '').toLowerCase();
  return value.includes('nowrap') || value === 'pre';
};

const named = (property: ReflowProperty, d: DeclaredValue | undefined): ReflowDeclaration[] =>
  d ? [{ ...d, property }] : [];

/** `display: flex` (set by `.row` in shop.css line 3); same wording as the clipping causes. */
export const describeReflowDeclaration = (d: ReflowDeclaration): string =>
  // The wording reads only the property's name, which any CSS property has.
  describeDeclaration(d as unknown as NamedDeclaration);

/**
 * The cause behind an element that makes the page scroll sideways at 320 CSS px, most specific
 * first: an image or video without `max-width: 100%` (C37); a fixed `width` or `min-width` (C38
 * for form fields); text that doesn't wrap; a flex row that doesn't wrap, on the element or its
 * parent (C31); grid columns that don't stack (C32). Undefined when nothing explains it (a long
 * word, or a size that comes from the layout).
 */
export function reflowCause(
  style: CulpritStyle,
  declared: ReflowDeclarations = {},
  parentDeclared: ReflowDeclarations = {},
): ReflowCause | undefined {
  // Computed widths are always px, so only a declared width tells a fixed one from a fluid one.
  const width = isRigidLength(declared.width?.value) ? named('width', declared.width) : [];
  const minWidth = isRigidLength(declared['min-width']?.value)
    ? named('min-width', declared['min-width'])
    : [];
  const sizes = [...width, ...minWidth];
  const say = (ds: ReflowDeclaration[]) =>
    ds.length ? `It comes from ${ds.map(describeReflowDeclaration).join(' and ')}. ` : '';

  if (style.media) {
    return {
      kind: 'media',
      declarations: sizes,
      fix: `${say(sizes)}Give it \`max-width: 100%\` and \`height: auto\`, so it scales down with the screen and keeps its shape (WCAG technique C37).`,
    };
  }
  // A computed min-width is px when the page set one (`auto` otherwise).
  if (sizes.length || isRigidLength(style.minWidth)) {
    const first = sizes[0];
    const swap = first
      ? first.property === 'width'
        ? `Replace \`width: ${first.value}\` with \`max-width: ${first.value}\` (and \`width: 100%\` if it should fill the row)`
        : `Remove \`min-width: ${first.value}\`, or reset it in a media query for narrow screens`
      : `Remove its fixed minimum width (computed \`min-width: ${style.minWidth}\`)`;
    return {
      kind: 'fixed-width',
      declarations: sizes,
      fix: `${say(sizes)}${swap}, so it shrinks to fit a 320 CSS px screen${style.formField ? ' (WCAG technique C38)' : ''}.`,
    };
  }
  if (style.nowrap) {
    const wrap = isNowrap(declared['white-space']?.value)
      ? named('white-space', declared['white-space'])
      : named('text-wrap-mode', declared['text-wrap-mode']);
    return {
      kind: 'nowrap',
      declarations: wrap,
      fix: `${say(wrap)}Let the text wrap onto more lines at narrow widths (remove \`nowrap\`, or reset it in a media query), and add \`overflow-wrap: anywhere\` for long words and URLs.`,
    };
  }
  const flexOn =
    style.layout === 'flex-row-nowrap'
      ? { selector: undefined, declared }
      : style.parent?.layout === 'flex-row-nowrap'
        ? { selector: style.parent.selector, declared: parentDeclared }
        : undefined;
  if (flexOn) {
    const ds = [
      ...named('display', flexOn.declared.display),
      ...named('flex-wrap', flexOn.declared['flex-wrap']),
    ];
    const where = flexOn.selector ? `\`${flexOn.selector}\`` : 'it';
    return {
      kind: 'flex-row',
      declarations: ds,
      fix: `${say(ds)}${flexOn.selector ? `Its parent ${where} is` : 'It is'} a flex row that doesn't wrap, so its items stay side by side however narrow the screen. Add \`flex-wrap: wrap\` to ${where}, so the items move onto new lines (WCAG technique C31).`,
    };
  }
  if (style.parent?.layout === 'grid') {
    const ds = named('grid-template-columns', parentDeclared['grid-template-columns']);
    return {
      kind: 'grid-columns',
      declarations: ds,
      fix: `${say(ds)}Its parent \`${style.parent.selector}\` is a grid whose columns don't fit 320 CSS px. Stack them in a media query for narrow screens, or let them wrap with \`grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr))\` (WCAG technique C32).`,
    };
  }
  return undefined;
}
