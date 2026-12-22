import type { RuleMeta } from '@clear-a11y/core';

export const fakeHeadingRule: RuleMeta = {
  id: 'at/fake-heading',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'needs-review',
  title: 'Text styled as a heading but not marked up as one',
  description:
    'A short line of bold or large text sits on its own above a block of ordinary text, so it looks like a heading, but it is a <div>, <p> or <span>. Screen reader users who move from heading to heading skip past it and never learn the section is there.',
  fix: 'If the text introduces the content after it, make it a real heading (<h2> to <h6>, at the level that fits the outline) and style the heading with CSS. If it is not a heading, keep it as text.',
};

/** Computed text style of a block: the lightest weight and the smallest size of its text. */
export interface TextStyle {
  /** Number of characters of text, whitespace collapsed. */
  length: number;
  /** CSS font-weight (400 normal, 700 bold). */
  weight: number;
  /** Font size in CSS pixels. */
  size: number;
}

export interface FakeHeadingInput extends TextStyle {
  /** The block's text, whitespace collapsed. */
  text: string;
  /** Lines the text is shown on, split by `<br>` (a heading is one line). */
  lines: number;
  /** The block contains a link, button or form field. */
  interactive: boolean;
  /**
   * The block labels a form control or a group of them through `aria-labelledby` (the label of a
   * custom combobox, the legend of a radio group): a form label, not a section title.
   */
  labelsControl?: boolean;
  /** The block is a table cell itself (`<td>`, `<th>`, a cell role): cells have their own rules. */
  inCell?: boolean;
  /**
   * The tables the block sits in, innermost first; empty or left out outside tables. Text in a
   * data table is a cell's content; text in a table used only for layout (old sites lay out the
   * whole page in tables) is page content like any other.
   */
  tables?: TableFacts[];
  /** Font size of most of the page's text (by characters), in CSS pixels. */
  bodySize: number;
  /** The next visible block of text after it, or null when nothing follows. */
  next: TextStyle | null;
}

/** What a table's markup says about it. */
export interface TableFacts {
  /** `role="presentation"` or `role="none"`. */
  presentation: boolean;
  /** An explicit `table`, `grid` or `treegrid` role. */
  dataRole: boolean;
  /** Header cells (`<th>` or `scope`), a `<thead>`, a caption or a summary. */
  headers: boolean;
}

/**
 * A table used for layout: it says so (`role="presentation"`), or it has none of a data table's
 * markup (no table role, header cells, `<thead>`, caption or summary).
 */
export function isLayoutTable(t: TableFacts): boolean {
  return t.presentation || (!t.dataRole && !t.headers);
}

/** Bold starts here (CSS `font-weight: 600` is semibold). */
export const BOLD = 600;
/** Text this much bigger than the page's body text reads as a heading. */
export const LARGER = 1.25;
/** Longer than this, it reads as a sentence, not a heading. */
export const MAX_HEADING_CHARS = 80;
const MAX_HEADING_WORDS = 12;
/** A currency: a symbol, an ISO code or a word for one. With an amount, the text is a price. */
const CURRENCY =
  /\p{Sc}|\b(?:USD|EUR|GBP|JPY|CHF|CAD|AUD|INR|euros?|dollars?|pounds?|pence|cents?|yen|francs?|rupees?|kron(?:a|or|er|ur))\b/iu;

/**
 * Pure analysis for at/fake-heading: short text, all of it bold or clearly larger than the page's
 * body text, followed by plainer text that is longer than it. Text ending like a sentence or a
 * label (`.` `,` `;` `:` `!`), text that is mostly digits, an amount with a currency, text broken
 * over lines with `<br>` and text holding a link or a control is left out: those are sentences,
 * form labels, contact details, prices and buttons, not section titles. Text that labels a form
 * control or a group of them (`aria-labelledby`) is a form label too, like `<label>` and `<legend>`.
 * Table cells and text in data tables are left to the table rules; a paragraph or `<div>` inside
 * a layout table (W3C BAD's `p.headline`) is checked like any other.
 */
export function detectFakeHeading(input: FakeHeadingInput): boolean {
  const text = input.text.trim();
  if (text.length < 2 || text.length > MAX_HEADING_CHARS) return false;
  if (text.split(/\s+/).length > MAX_HEADING_WORDS) return false;
  if (/[.,;:!]$/.test(text) || !/\p{L}/u.test(text)) return false;
  // Mostly digits: a phone number, a price or a date, not a section title.
  const chars = text.replace(/\s/g, '');
  if ((chars.match(/\d/g)?.length ?? 0) > chars.length * 0.25) return false;
  // An amount with a currency is a price shown large ("12 euros a month"), not a section title.
  if (/\d/.test(text) && CURRENCY.test(text)) return false;
  if (input.lines > 1 || input.interactive || input.labelsControl || !input.next) return false;
  // A cell, or text in a data table, is table content; text in a layout table is page content.
  if (input.inCell || (input.tables ?? []).some((t) => !isLayoutTable(t))) return false;
  const next = input.next;
  if (next.length <= text.length) return false;
  const bold = input.weight >= BOLD && next.weight < BOLD && input.size >= next.size;
  const larger =
    input.size >= input.bodySize * LARGER &&
    input.size >= next.size * LARGER &&
    input.weight >= next.weight;
  return bold || larger;
}
