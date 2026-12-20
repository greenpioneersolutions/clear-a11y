import type { RuleMeta } from '@clear-a11y/core';
import { altTextSuspicion } from './alt-text-suspicious.js';

export const complexImageNoLongDescriptionRule: RuleMeta = {
  id: 'at/complex-image-no-long-description',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'Chart, diagram or map with only a short alt text',
  description:
    'An image that looks like a chart, graph, diagram or map (from its alt text, title or file name) has a short text alternative and nothing near it that describes it in full: no aria-describedby or aria-details, no longer figcaption, no data table, no expandable details and no link to a description or the data. Screen reader users get a label for the image but not the information it shows.',
  fix: 'Keep the short alt text, and give the full information in text: a data table or a paragraph next to the image, a figcaption, an aria-describedby pointing at the description, or a link to a page with the description or the data (WCAG technique G92).',
};

/** Words that name a complex image: one whose information doesn't fit in a short alt. */
const COMPLEX_KINDS: readonly [kind: string, pattern: RegExp][] = [
  ['flowchart', /\bflow ?charts?\b/],
  ['org chart', /\b(org|organi[sz]ation(al)?) ?charts?\b/],
  ['infographic', /\binfographics?\b/],
  ['chart', /\b(bar|pie|line|area|column|bubble|donut|doughnut|gantt|radar|waterfall)? ?charts?\b/],
  ['graph', /\bgraphs?\b/],
  ['plot', /\b(scatter|box|dot|line|bar) ?plots?\b/],
  ['histogram', /\bhistograms?\b/],
  ['diagram', /\b(venn |sankey |network |sequence |block |wiring |circuit )?diagrams?\b/],
  ['schematic', /\bschematics?\b/],
  ['floor plan', /\bfloor ?plans?\b/],
  ['heat map', /\bheat ?maps?\b/],
  ['map', /\b(tree ?)?maps?\b/],
];

/** Small pictures that name a chart or map are icons and logos, not the chart itself. */
const NOT_COMPLEX = /\b(logo|icon|emoji|avatar|button)s?\b/;

/** Words a text alternative uses when it says where the long description is (technique G74). */
const POINTS_TO_DESCRIPTION =
  /\b(described|explained|detailed|summari[sz]ed|shown|listed) (below|above|in (the )?(text|table|caption))\b|\b(see|in) the (table|text|data|description) (below|above|that follows)\b|\bdata (below|above)\b/;

/** Link text (or file type) that leads to a long description or the data. */
const DESCRIPTION_LINK =
  /\b(long description|description|text (version|alternative|description)|accessible (version|table|text)|(underlying |raw |the |chart |graph )?data|transcript|view (as )?(a )?table|table (view|version)|in full|full details|csv|xlsx?)\b/;
const DATA_FILE = /\.(csv|tsv|xlsx?|ods|json)(?:[?#]|$)/i;

/** Text next to the image that talks about it ("The chart shows...", technique G74). */
const REFERS_TO_IMAGE =
  /\b(the|this|above|following|previous) (chart|graph|diagram|map|figure|image|infographic|flowchart|plot|histogram)\b/;
/** Text next to the image that refers to it counts as its description from this many words. */
export const NEARBY_DESCRIPTION_WORDS = 15;

/**
 * A short alt names the image rather than describing it ("Sales chart 2025"): under this many
 * words, with fewer than two numbers. Alt text with numbers gives the data or its trend.
 */
export const SHORT_ALT_WORDS = 10;
/** When only the file name says it's a chart, the alt must be even shorter to count as a label. */
export const SHORT_ALT_WORDS_FILE_ONLY = 6;
/** The alt, caption and description together, from this many words, describe the image. */
export const LONG_DESCRIPTION_WORDS = 25;

export interface NearbyLink {
  text: string;
  href: string;
}

export interface ComplexImageInput {
  /** The image's text alternative (alt, aria-label, aria-labelledby or SVG <title>). */
  alt: string;
  /** The image's src, whose file name can say what it is (`sales-chart.png`). */
  src?: string;
  /** The image's title attribute or tooltip. */
  title?: string;
  /** Text of the elements `aria-describedby` points at. */
  describedBy?: string;
  /** Text of the image's figure caption. */
  figcaption?: string;
  /** `aria-details` points at an element on the page. */
  hasAriaDetails?: boolean;
  /** The image has a `longdesc` attribute. */
  hasLongdesc?: boolean;
  /** A data table sits in the image's figure or right next to it. */
  hasNearbyTable?: boolean;
  /** An expandable `<details>` sits in the image's figure or right next to it. */
  hasNearbyDetails?: boolean;
  /** Links in the image's figure or right next to it. */
  nearbyLinks?: readonly NearbyLink[];
  /** Text of the elements right before and after the image (or its figure). */
  nearbyText?: readonly string[];
}

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const words = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

/** File name words: `/img/Sales_Chart-2025.png` -> `sales chart 2025`. */
function fileWords(src: string | undefined): string {
  if (!src || src.startsWith('data:')) return '';
  const last = (src.split(/[?#]/)[0] ?? '').split('/').filter(Boolean).pop() ?? '';
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // keep the raw name
  }
  return name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .toLowerCase();
}

export interface ComplexImageKind {
  /** chart, graph, diagram, map, ... */
  kind: string;
  /** Where the word came from: the alt text or title (strong), or only the file name (weaker). */
  from: 'text' | 'file';
}

const kindIn = (text: string) => COMPLEX_KINDS.find(([, pattern]) => pattern.test(text))?.[0];

/** The kind of complex image the alt text, title or file name names, or undefined. */
export function complexImageKind(
  input: Pick<ComplexImageInput, 'alt' | 'src' | 'title'>,
): ComplexImageKind | undefined {
  const text = `${clean(input.alt)} \n ${clean(input.title)}`.toLowerCase();
  if (NOT_COMPLEX.test(text)) return undefined;
  const fromText = kindIn(text);
  if (fromText) return { kind: fromText, from: 'text' };
  const fromFile = kindIn(fileWords(input.src));
  return fromFile ? { kind: fromFile, from: 'file' } : undefined;
}

/** True when the alt text names the image rather than describing it. */
export function isShortAlt(alt: string, maxWords = SHORT_ALT_WORDS): boolean {
  const text = clean(alt);
  const numbers = text.match(/\d+(?:[.,]\d+)*/g)?.length ?? 0;
  return words(text) < maxWords && numbers < 2;
}

/** The alt, caption and description together, each counted once. */
function describingText(input: ComplexImageInput): string {
  return [...new Set([clean(input.alt), clean(input.figcaption), clean(input.describedBy)])]
    .filter(Boolean)
    .join(' ');
}

/** What already gives the image a long description, or undefined when nothing does. */
export function longDescriptionSource(input: ComplexImageInput): string | undefined {
  if (input.hasLongdesc) return 'longdesc';
  if (input.hasAriaDetails) return 'aria-details';
  if (input.hasNearbyTable) return 'data table';
  if (input.hasNearbyDetails) return 'details';
  const link = (input.nearbyLinks ?? []).find(
    (l) => DESCRIPTION_LINK.test(clean(l.text).toLowerCase()) || DATA_FILE.test(l.href),
  );
  if (link) return 'link';
  const alt = clean(input.alt);
  if (POINTS_TO_DESCRIPTION.test(alt.toLowerCase())) return 'text the alt points to';
  if (words(describingText(input)) >= LONG_DESCRIPTION_WORDS) return 'text';
  const near = (input.nearbyText ?? [])
    .map(clean)
    .find((t) => REFERS_TO_IMAGE.test(t.toLowerCase()) && words(t) >= NEARBY_DESCRIPTION_WORDS);
  if (near) return 'text that refers to the image';
  return undefined;
}

export interface ComplexImageResult {
  /** chart, graph, diagram, map, ... */
  kind: string;
  /** Where the kind came from: the alt text or title, or only the file name. */
  from: 'text' | 'file';
  /** Words in the alt, caption and description together. */
  words: number;
}

/**
 * Pure analysis for at/complex-image-no-long-description: a chart, graph, diagram or map whose
 * alt text only names it (short, no data) and that has no long description near it. Undefined
 * when the image isn't complex, has no text alternative (decorative, or a missing alt that other
 * rules report), has an alt that is a file name, URL or placeholder (at/alt-text-suspicious
 * reports it), has an alt that gives its content, or already has a long description.
 */
export function detectComplexImageNoLongDescription(
  input: ComplexImageInput,
): ComplexImageResult | undefined {
  const alt = clean(input.alt);
  if (!alt || altTextSuspicion({ alt, src: input.src ?? '' })) return undefined;
  const kind = complexImageKind(input);
  if (!kind) return undefined;
  if (!isShortAlt(alt, kind.from === 'file' ? SHORT_ALT_WORDS_FILE_ONLY : SHORT_ALT_WORDS))
    return undefined;
  if (longDescriptionSource(input)) return undefined;
  return { ...kind, words: words(describingText(input)) };
}
