import { hueName, type RuleMeta } from '@clear-a11y/core';
import {
  colorDifferences,
  lookKey,
  nonColorCues,
  withoutBox,
  words,
  type ColorChannel,
  type ItemStyle,
} from '../lib/color-cues.js';
import { markerWords } from '../lib/required-words.js';

export const requiredColorOnlyRule: RuleMeta = {
  id: 'states/required-color-only',
  engine: 'engine-states',
  wcag: ['1.4.1'],
  tier: 'likely',
  title: 'Required field marked by colour alone',
  description:
    'The labels of required fields differ from the labels of optional fields only by colour (for example, required labels are red): no asterisk, no "required" or "optional" text, no icon and no other change in shape. People who cannot tell the colours apart cannot see which fields they must fill in.',
  fix: 'Mark required fields with text or a symbol as well as colour: "(required)" or an asterisk explained above the form, or "(optional)" on the fields that are not required. Add the required attribute (or aria-required="true") to the field.',
};

/** One visible field label in a form, as the engine read it. */
export interface RequiredLabel {
  selector: string;
  /** The label text, for the message. */
  name: string;
  /** The field is `required` or `aria-required="true"`. */
  required: boolean;
  /** The field is `aria-invalid="true"`: a red label may be an error, not a required marker. */
  invalid: boolean;
  /**
   * Everything a sighted user may read as a marker: the label's text, its ::before and ::after
   * content and the visible text the field's aria-describedby points at.
   */
  text: string;
  /** The nearest `lang` (on the label or an ancestor), '' or absent when none. */
  lang?: string;
  style: ItemStyle;
}

/**
 * Pure: the text marks the field as required or optional: an asterisk, or a marker word in the
 * label's language (`lang`; see `markerWords`): "required" or "optional", and in French, German,
 * Spanish, Dutch, Italian, Portuguese and Polish their usual words ("obligatoire", "Pflichtfeld",
 * "opcional", "verplicht", "facoltativo", "obrigatório", "wymagane"...).
 */
export function hasMarkerText(text: string, lang?: string): boolean {
  if (text.includes('*') || text.includes('∗')) return true;
  const known = markerWords(lang);
  return words(text).some((w) => known.has(w));
}

export interface RequiredColorOnlyHit {
  selector: string;
  name: string;
  channels: ColorChannel[];
  /** The colour of the required label and of the optional labels it is compared with. */
  color: string;
  referenceColor: string;
}

/**
 * Pure check for states/required-color-only (F81). In one form, the labels of required fields are
 * compared with the most common look of the optional fields' labels. A required label is reported
 * when it has no marker text, nothing but colour sets it apart (see `nonColorCues`), and its text or
 * background is a nameable colour (red, orange, blue...) that the optional labels don't have.
 *
 * Nothing is reported when the form has no optional field, when any optional label says so in text
 * ("optional", or the word in the label's language, such as "facultatif" or "freiwillig"), when
 * the optional labels don't share one look, or when fewer than half of the unmarked required
 * labels have the colour (then colour isn't what marks them). No lightness
 * exemption: the meaning ("red means required") depends on knowing the colour, which Understanding
 * 1.4.1 says needs another cue whatever the contrast. `likely`: the field may also be marked in a
 * way the engine can't read (an instruction elsewhere on the page that doesn't rely on colour).
 */
export function detectRequiredColorOnly(input: readonly RequiredLabel[]): RequiredColorOnlyHit[] {
  const labels = input.map((l) => ({ ...l, style: withoutBox(l.style) }));
  const optional = labels.filter((l) => !l.required);
  const required = labels.filter((l) => l.required && !l.invalid && !hasMarkerText(l.text, l.lang));
  if (optional.length === 0 || required.length === 0) return [];
  if (optional.some((l) => hasMarkerText(l.text, l.lang))) return [];
  const counts = new Map<string, { n: number; style: ItemStyle }>();
  for (const l of optional) {
    const key = lookKey(l.style);
    const c = counts.get(key);
    if (c) c.n++;
    else counts.set(key, { n: 1, style: l.style });
  }
  const ref = [...counts.values()].reduce((a, b) => (b.n > a.n ? b : a));
  if (ref.n * 2 < optional.length) return [];
  const refHues = new Set([hueName(ref.style.color), hueName(ref.style.background)]);
  const out: RequiredColorOnlyHit[] = [];
  for (const l of required) {
    if (nonColorCues(l.style, ref.style).length > 0) continue;
    const channels = colorDifferences(l.style, ref.style)
      .map((d) => d.channel)
      .filter((c) => c === 'text' || c === 'background');
    if (channels.length === 0) continue;
    const hue = channels.includes('text') ? hueName(l.style.color) : hueName(l.style.background);
    if (!hue || refHues.has(hue)) continue;
    out.push({
      selector: l.selector,
      name: l.name,
      channels,
      color: channels.includes('text') ? l.style.color : l.style.background,
      referenceColor: channels.includes('text') ? ref.style.color : ref.style.background,
    });
  }
  return out.length * 2 >= required.length ? out : [];
}
