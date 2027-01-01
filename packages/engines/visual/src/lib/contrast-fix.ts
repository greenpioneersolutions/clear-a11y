import type { DeclaredValue } from './clip-cause.js';
import type { ColorSource } from './matched-styles.js';
import type { ContrastCandidate } from './probe.js';
import type { ColorSuggestion } from './suggest-color.js';

export interface ContrastFixInput {
  /** The ratio to reach. */
  threshold: number;
  part?: ContrastCandidate['part'];
  /** Content that is only symbols. */
  symbols?: boolean;
  /** The nearest passing color of the same hue, when there is one. */
  suggestion?: ColorSuggestion;
  /** The author rule that sets the color, when CDP could name it. */
  source?: ColorSource;
  /** The lowest ratio measured on a glyph pixel (named for gradient text). */
  worst?: number;
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Pure: `--brand-muted` from a value such as `var(--brand-muted, #999)`. */
export function customProperty(value: string): string | undefined {
  const m = /var\(\s*(--[\w-]{1,80})/.exec(value.slice(0, 200));
  return m?.[1];
}

/** Pure: "`.hero p { color: var(--muted) }` in site.css line 12", inherited or not. */
export function describeSource(source: DeclaredValue & { property: string }): string {
  const rule = `\`${cut(source.selector, 120)} { ${source.property}: ${cut(source.value, 80)}${source.important ? ' !important' : ''} }\``;
  const where = source.source ? ` in ${source.source}` : '';
  return source.selector === 'style attribute'
    ? `the element's style attribute (\`${source.property}: ${cut(source.value, 80)}\`)`
    : `${rule}${where}`;
}

/**
 * Pure: the fix text of a contrast finding (#188): what to change (the text, placeholder,
 * generated text or symbol color), the nearest color of the same hue with a contrast ratio of at
 * least the threshold, and the CSS rule (and custom property) that sets the color now. Without a
 * suggestion it says that no color of that hue works over the whole background. Never claims the
 * page will pass: the ratio is the measured one for this element only.
 */
export function contrastFix(input: ContrastFixInput): string {
  const { threshold, part, symbols, suggestion, source } = input;
  const short =
    part === 'placeholder'
      ? 'placeholder color'
      : part === 'before' || part === 'after'
        ? `color of the \`::${part}\` text`
        : symbols
          ? 'symbol color'
          : 'text color';
  const what = part === 'placeholder' ? `${short} (a \`::placeholder\` rule)` : short;
  const letters = symbols ? 'the symbol' : 'the letters';
  const parts: string[] = [];
  if (part === 'gradient') {
    parts.push(
      `Use gradient colors that each have a contrast ratio of at least ${threshold}:1 against what is behind the letters${input.worst !== undefined ? ` (the faintest part measured ${input.worst}:1)` : ''}, or give the text one solid color that does.`,
    );
  } else if (suggestion?.withoutOpacity !== undefined) {
    parts.push(
      suggestion.direction === 'same'
        ? `No ${short} reaches ${threshold}:1 at the opacity it is faded to (${suggestion.withoutOpacity}). Remove the opacity: the color itself (${suggestion.hex}) then has a contrast ratio of ${suggestion.ratio}:1 against what is behind ${letters} (behind 90% of the measured pixels), at least the ${threshold}:1 needed.`
        : `No ${short} reaches ${threshold}:1 at the opacity it is faded to (${suggestion.withoutOpacity}). Remove the opacity and use a color with a contrast ratio of at least ${threshold}:1 against what is behind ${letters}: the nearest with the same hue is ${suggestion.hex}, ${suggestion.ratio}:1 behind 90% of the measured pixels.`,
    );
  } else if (suggestion?.direction === 'same') {
    parts.push(
      `Make the ${what} fully opaque: ${suggestion.hex} without transparency has a contrast ratio of ${suggestion.ratio}:1 against what is behind ${letters} (behind 90% of the measured pixels), at least the ${threshold}:1 needed.`,
    );
  } else if (suggestion) {
    parts.push(
      `Change the ${what} to one with a contrast ratio of at least ${threshold}:1 against what is behind ${letters}. The nearest color with the same hue is ${suggestion.hex}, ${suggestion.direction} than now: ${suggestion.ratio}:1 behind 90% of the measured pixels.`,
    );
  } else {
    parts.push(
      `No ${short} of the same hue reaches ${threshold}:1 behind all of ${letters}: the background behind them is too uneven, or the element is faded with opacity. Put a solid or semi-opaque backing behind the text, remove the opacity, or move the text to a calmer part of the background.`,
    );
  }
  if (source) {
    const token = customProperty(source.value);
    parts.push(
      `The color is ${source.inherited ? 'inherited from' : 'set by'} ${describeSource(source)}.${token ? ` It comes from the custom property ${token}: change the token if it is meant for text on this background, or set a different color in this rule.` : ''}`,
    );
  }
  return parts.join(' ');
}

export interface BoundaryFixInput {
  /** What people call the control: `form field`, `custom checkbox`... */
  what: string;
  /** The cue whose color is changed: the border, or a `box-shadow` ring drawn as one. */
  part: 'border' | 'ring';
  /** The color of the page right next to the control, `#rrggbb`. */
  outside: string;
  /** The nearest passing color of the same hue, when there is one. */
  suggestion?: ColorSuggestion;
  /** The author declaration that sets the color, when CDP could name it. */
  source?: DeclaredValue & { property: string };
}

/**
 * Pure (#194 item 5): the fix text of a control-boundary finding: the nearest border (or ring)
 * color of the same hue with a contrast ratio of at least 3:1 against the page next to the
 * control, and the CSS rule (and custom property) that sets the color now. Never claims the page
 * will pass: the ratio is the measured one for this control only.
 */
export function boundaryFix(input: BoundaryFixInput): string {
  const { what, outside, suggestion, source } = input;
  const cue = input.part === 'ring' ? 'box-shadow ring' : 'border';
  const parts: string[] = [];
  if (suggestion?.direction === 'same') {
    parts.push(
      `Make the ${cue} color fully opaque: ${suggestion.hex} without transparency has a contrast ratio of ${suggestion.ratio}:1 against the background next to the ${what} (${outside}), at least the 3:1 needed.`,
    );
  } else if (suggestion) {
    parts.push(
      `Change the ${cue} color to one with a contrast ratio of at least 3:1 against the background next to the ${what} (${outside}). The nearest color with the same hue is ${suggestion.hex}, ${suggestion.direction} than now: ${suggestion.ratio}:1.`,
    );
  } else {
    parts.push(
      `Give the ${what} a ${cue} or a fill with a contrast ratio of at least 3:1 against the background next to it (${outside}).`,
    );
  }
  if (source) {
    const token = customProperty(source.value);
    parts.push(
      `The ${cue} color is set by ${describeSource(source)}.${token ? ` It comes from the custom property ${token}: change the token if it is meant for control boundaries on this background, or set a different color in this rule.` : ''}`,
    );
  }
  return parts.join(' ');
}
