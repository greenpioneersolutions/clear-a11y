/**
 * The website's brand tokens as data (#215). `tokens.css` holds the same values as CSS custom
 * properties, which is what pages and components use; this file exists so the contrast test and
 * the design-system page can read them. `tokens.test.ts` fails when the two differ.
 *
 * Colours carry meaning: the four finding tiers and the focus ring are the product's own, used the
 * same way everywhere. Never use a tier colour for decoration.
 */

export type ThemeName = 'light' | 'dark';

/** Every colour token, without the `--ca-color-` prefix. */
export const COLOR_NAMES = [
  'bg',
  'surface',
  'ink',
  'muted',
  'line',
  'line-strong',
  'focus',
  'on-focus',
  'focus-tint',
  'violation',
  'violation-tint',
  'likely',
  'likely-tint',
  'review',
  'review-tint',
  'resolved',
  'resolved-tint',
] as const;

export type ColorName = (typeof COLOR_NAMES)[number];

export const palette: Record<ThemeName, Record<ColorName, string>> = {
  light: {
    bg: '#ffffff',
    surface: '#f2f5f9',
    ink: '#0f1d35',
    muted: '#48566b',
    line: '#d3dae4',
    'line-strong': '#6b788c',
    focus: '#1457d6',
    'on-focus': '#ffffff',
    'focus-tint': '#e5edfc',
    violation: '#c0222b',
    'violation-tint': '#fdeced',
    likely: '#9a5800',
    'likely-tint': '#fdf1dc',
    review: '#00716d',
    'review-tint': '#ddf4f2',
    resolved: '#157a3c',
    'resolved-tint': '#e2f4e8',
  },
  dark: {
    bg: '#0b1322',
    surface: '#131e32',
    ink: '#edf1f7',
    muted: '#a8b3c5',
    line: '#27354d',
    'line-strong': '#7887a0',
    focus: '#80b0ff',
    'on-focus': '#0b1322',
    'focus-tint': '#182c4f',
    violation: '#ff8a85',
    'violation-tint': '#3a1a22',
    likely: '#f3b34c',
    'likely-tint': '#35280f',
    review: '#4fd0c4',
    'review-tint': '#0f302f',
    resolved: '#6bd396',
    'resolved-tint': '#132f22',
  },
};

/** What each colour is for, shown on the design-system page. */
export const COLOR_ROLES: Record<ColorName, string> = {
  bg: 'Page background.',
  surface: 'Bands, panels and figures that sit on the page.',
  ink: 'Text, headings and the focus path line.',
  muted: 'Secondary text: captions, sources, dates.',
  line: 'Dividers and card edges. Decoration only, never the only edge of a control.',
  'line-strong': 'Edges of controls and fields.',
  focus: 'The brand colour: links, the focus ring and the last stop of the focus path.',
  'on-focus': 'Text on a solid focus-blue fill.',
  'focus-tint': 'A quiet background for brand notes, such as the disclosure line.',
  violation: 'Violation findings only. Red.',
  'violation-tint': 'Background behind a violation badge.',
  likely: 'Likely findings only. Amber.',
  'likely-tint': 'Background behind a likely badge.',
  review: 'Needs-review findings only. Teal.',
  'review-tint': 'Background behind a needs-review badge.',
  resolved: 'Resolved findings only: fixed and proved by a retest. Green.',
  'resolved-tint': 'Background behind a resolved badge.',
};

/** The four finding tiers, in the order they are shown. `token` names their colour. */
export const TIERS = [
  { id: 'violation', label: 'Violation', token: 'violation', meaning: 'Certain. Can fail CI.' },
  { id: 'likely', label: 'Likely', token: 'likely', meaning: 'Strong signal. Check it.' },
  { id: 'needs-review', label: 'Needs review', token: 'review', meaning: 'A person decides.' },
  {
    id: 'resolved',
    label: 'Resolved',
    token: 'resolved',
    meaning: 'Fixed, and a retest proves it.',
  },
] as const;

export type TierId = (typeof TIERS)[number]['id'];

/**
 * Type scale in rem, after the classic scale in Bringhurst's The Elements of Typographic Style
 * (14, 16, 18, 21, 24, 36, 48, 72 px at a 16 px root). All rem, so text follows the reader's text
 * size (WCAG 1.4.4); components step between sizes with container queries, never with vw.
 */
export const typeScale = {
  sm: '0.875rem',
  base: '1rem',
  md: '1.125rem',
  lg: '1.3125rem',
  xl: '1.5rem',
  '2xl': '2.25rem',
  '3xl': '3rem',
  display: '4.5rem',
} as const;

/** Spacing on a 4 px grid, in rem. */
export const space = {
  1: '0.25rem',
  2: '0.5rem',
  3: '0.75rem',
  4: '1rem',
  5: '1.5rem',
  6: '2rem',
  7: '3rem',
  8: '4rem',
  9: '6rem',
} as const;

/** Radius by size of thing: small marks, cards, large panels, and pills for controls and stops. */
export const radius = {
  sm: '0.375rem',
  md: '0.75rem',
  lg: '1.25rem',
  pill: '999px',
} as const;

export type PairKind = 'text' | 'large-text' | 'non-text' | 'focus-ring';

/** A foreground and background token pair and the contrast ratio it needs (WCAG 1.4.3, 1.4.11). */
export interface ContrastPair {
  fg: ColorName;
  bg: ColorName;
  kind: PairKind;
  /** Where the pair is used, for the failure message and the design-system page. */
  use: string;
}

/** Minimum contrast ratio by kind: 4.5:1 for text, 3:1 for large text, UI parts and focus rings. */
export const MIN_RATIO: Record<PairKind, number> = {
  text: 4.5,
  'large-text': 3,
  'non-text': 3,
  'focus-ring': 3,
};

const GROUNDS = ['bg', 'surface'] as const;
const TIER_TOKENS = ['violation', 'likely', 'review', 'resolved'] as const;
const TINTS = [
  'violation-tint',
  'likely-tint',
  'review-tint',
  'resolved-tint',
  'focus-tint',
] as const;

/** Every pair the components draw. Checked in both themes by `tokens.test.ts`. */
export const CONTRAST_PAIRS: ContrastPair[] = [
  ...GROUNDS.flatMap((ground): ContrastPair[] => [
    { fg: 'ink', bg: ground, kind: 'text', use: 'Body text and headings' },
    { fg: 'muted', bg: ground, kind: 'text', use: 'Captions, sources and dates' },
    { fg: 'focus', bg: ground, kind: 'text', use: 'Links' },
    ...TIER_TOKENS.map((t): ContrastPair => ({
      fg: t,
      bg: ground,
      kind: 'text',
      use: 'Tier label text',
    })),
    { fg: 'line-strong', bg: ground, kind: 'non-text', use: 'Edges of controls' },
    ...TIER_TOKENS.map((t): ContrastPair => ({
      fg: t,
      bg: ground,
      kind: 'non-text',
      use: 'Tier marks and stops',
    })),
    { fg: 'ink', bg: ground, kind: 'non-text', use: 'Focus path line and stops' },
    { fg: 'focus', bg: ground, kind: 'focus-ring', use: 'Focus ring next to the page' },
  ]),
  ...TINTS.flatMap((tint): ContrastPair[] => [
    { fg: 'ink', bg: tint, kind: 'text', use: 'Text on a tinted badge or note' },
    { fg: 'muted', bg: tint, kind: 'text', use: 'Secondary text on a tinted note' },
    { fg: 'focus', bg: tint, kind: 'text', use: 'Link in a tinted note' },
    { fg: 'focus', bg: tint, kind: 'focus-ring', use: 'Focus ring next to a tinted note' },
  ]),
  ...TIER_TOKENS.map((t): ContrastPair => ({
    fg: t,
    bg: `${t}-tint`,
    kind: 'text',
    use: 'Tier badge text',
  })),
  { fg: 'on-focus', bg: 'focus', kind: 'text', use: 'Primary button text' },
];

/** `#rrggbb` to channels 0..255. Throws on anything else, so a typo in a token fails the test. */
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Not a #rrggbb colour: ${hex}`);
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}
