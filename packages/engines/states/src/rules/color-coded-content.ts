import { hueName, type HueName, type RuleMeta } from '@clear-a11y/core';
import {
  colorDifferences,
  colorWordsIn,
  lookKey,
  nonColorCues,
  words,
  withoutBox,
  type ItemStyle,
} from '../lib/color-cues.js';
import { colorWord, controlNoun, instructionVerb, type ControlKind } from '../lib/color-words.js';

export type { ControlKind } from '../lib/color-words.js';

export const colorCodedContentRule: RuleMeta = {
  id: 'states/color-coded-content',
  engine: 'engine-states',
  // F13: instructions that only refer to colour fail 1.3.3 and 1.4.1.
  wcag: ['1.4.1', '1.3.3'],
  tier: 'needs-review',
  title: 'Content told apart by colour alone',
  description:
    'Text on the page refers to content by its colour, and only colour shows which content it means: a list whose items differ only by colour, explained by a sentence such as "the green ones are safe", or an instruction such as "press the green button". People who cannot tell the colours apart cannot use the information.',
  fix: 'Put the information in text as well as colour: label or group the items ("Safe to eat", "Poisonous"), add an icon or a pattern with a text alternative, or refer to the control by its name ("press Continue").',
};

/** One item of a list, as the engine read it. */
export interface CodedItem {
  selector: string;
  text: string;
  style: ItemStyle;
}

export interface CodedListInput {
  items: CodedItem[];
  /** Visible text just before and after the list (the sentence that explains the colours). */
  nearbyText: string;
  /**
   * The language of the list (its nearest `lang`), which picks the colour words that count. See
   * `colorWordLanguage`: English, French, German, Dutch, Spanish, Portuguese and Italian.
   */
  lang?: string;
}

export interface CodedGroup {
  color: string;
  hue: HueName;
  count: number;
  /** Up to three item texts. */
  samples: string[];
  selectors: string[];
}

export interface CodedListHit {
  /** The coloured groups the nearby text names. */
  groups: CodedGroup[];
  /** The colour names found in the nearby text that match a group. */
  named: HueName[];
}

/** More colour groups than this is decoration (syntax highlighting, tag clouds), not a code. */
const MAX_GROUPS = 6;

/**
 * Pure check for states/color-coded-content, the colour-coded list (GDS "colour alone is used to
 * convey content"). The list's items are grouped by look. Reported when:
 *
 * - there are 2 to 6 groups, and every group differs from the largest one only by colour (no
 *   underline, weight, icon, marker or other cue: see `nonColorCues`);
 * - a group's text or background colour has a name (red, green...) and the text just before or
 *   after the list uses that name in the list's language ("The green mushrooms are OK to eat",
 *   "Les champignons verts sont comestibles");
 * - the items of that group don't say the colour word themselves.
 *
 * Lightness doesn't help here: the reader has to know which colour is which, which Understanding
 * 1.4.1 says needs another cue whatever the contrast. `needs-review`: the engine finds the pattern,
 * a person (or the AI judge) decides whether the colour carries meaning that isn't also in text.
 */
export function detectColorCodedList(input: CodedListInput): CodedListHit | undefined {
  if (input.items.length < 2) return undefined;
  const groups = new Map<string, CodedItem[]>();
  for (const raw of input.items) {
    const item = { ...raw, style: withoutBox(raw.style) };
    const key = lookKey(item.style);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  if (groups.size < 2 || groups.size > MAX_GROUPS) return undefined;
  const sorted = [...groups.values()].sort((a, b) => b.length - a.length);
  const base = sorted[0]![0]!.style;
  for (const g of sorted.slice(1)) {
    const s = g[0]!.style;
    if (nonColorCues(s, base).length > 0) return undefined;
    if (colorDifferences(s, base).length === 0) return undefined;
  }
  const said = colorWordsIn(input.nearbyText, input.lang);
  if (said.size === 0) return undefined;
  const hits: CodedGroup[] = [];
  for (const g of sorted) {
    const s = g[0]!.style;
    const hue = hueName(s.color) ?? hueName(s.background);
    if (!hue || !said.has(hue)) continue;
    if (g.every((i) => colorWordsIn(i.text, input.lang).has(hue))) continue; // said in text
    hits.push({
      color: hueName(s.color) ? s.color : s.background,
      hue,
      count: g.length,
      samples: g.slice(0, 3).map((i) => i.text.slice(0, 60)),
      selectors: g.map((i) => i.selector),
    });
  }
  if (hits.length === 0) return undefined;
  return { groups: hits, named: [...new Set(hits.map((h) => h.hue))] };
}

export interface ColorInstruction {
  kind: ControlKind;
  hues: readonly HueName[];
  /** The words of the instruction, from the verb to the noun ("press the green button"). */
  phrase: string;
}

/** How many words after the action word the colour and the noun may start. */
const INSTRUCTION_REACH = 5;

/**
 * Pure: instructions in `text` that point at a control by its colour: an action word (click,
 * press, tap, select, choose, use...), then within five words a colour word next to a control noun
 * (button, link, tab, option): "Press the green button", "click the red links", "Klicken Sie auf
 * die grüne Schaltfläche". In French, Spanish, Portuguese and Italian the colour can follow the
 * noun: "Cliquez sur le bouton vert", "Pulse el botón rojo". `lang` (the text's nearest `lang`)
 * picks the word lists; see `colorWordLanguage`. Reads words, not patterns, and at most 2000
 * characters.
 */
export function findColorInstructions(text: string, lang?: string): ColorInstruction[] {
  const ws = words(text);
  const out: ColorInstruction[] = [];
  for (let i = 0; i < ws.length; i++) {
    if (!instructionVerb(ws[i]!, lang)) continue;
    for (let j = i + 1; j <= i + INSTRUCTION_REACH && j + 1 < ws.length; j++) {
      const first = ws[j]!;
      const second = ws[j + 1]!;
      const before = colorWord(first, lang);
      const beforeKind = before ? controlNoun(second, lang) : undefined;
      const after = before ? undefined : colorWord(second, lang);
      const afterKind = after ? controlNoun(first, lang, true) : undefined;
      const hues = beforeKind ? before : afterKind ? after : undefined;
      const kind = beforeKind ?? afterKind;
      if (hues && kind) {
        out.push({ kind, hues, phrase: ws.slice(i, j + 2).join(' ') });
        i = j + 1; // "haga clic en el botón verde": don't read it again from "clic"
        break;
      }
    }
  }
  return out;
}

/** A visible control and its colours, as the engine read it. */
export interface ColoredControl {
  selector: string;
  kind: ControlKind;
  /** Accessible name or visible text. */
  name: string;
  color: string;
  background: string;
}

/**
 * Pure: the controls an instruction refers to by colour alone: controls of the kind it names whose
 * text or background colour has a name the instruction uses, and whose name the instruction's text
 * doesn't also give ("press the green Continue button" names it).
 */
export function matchColorInstruction(
  instruction: ColorInstruction,
  text: string,
  controls: readonly ColoredControl[],
): ColoredControl[] {
  const said = ` ${words(text).join(' ')} `;
  return controls.filter((c) => {
    if (c.kind !== instruction.kind) return false;
    const hues = [hueName(c.color), hueName(c.background)];
    if (!instruction.hues.some((h) => hues.includes(h))) return false;
    const name = words(c.name).join(' ');
    return name === '' || !said.includes(` ${name} `);
  });
}
