import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  findLinearizationBreak,
  layoutTableReadingOrderRule,
  linearizationMessage,
  type LayoutCell,
} from '../rules/layout-table-reading-order.js';
import { detectSpacedWord, spacedLettersRule } from '../rules/spaced-letters.js';
import { detectWhitespaceColumns, whitespaceLayoutRule } from '../rules/whitespace-layout.js';
import { readingOrderRule } from '../rules/reading-order.js';
import { atFinding, quote } from './findings.js';
import { itemBoxesOf } from './order-shots.js';
import { findFloatColumnBreaks, type FloatCell } from './float-columns.js';
import { runPlacementChecks } from './placement-checks.js';

/** Max findings per rule per page: the pattern usually repeats, and one example is enough to act on. */
const MAX_FINDINGS = 10;
/** Text nodes read per page, so huge pages stay fast. */
const MAX_TEXT_NODES = 20_000;
/** Elements whose float is read per page, and floated boxes kept. */
const MAX_ELEMENTS = 20_000;
const MAX_FLOATS = 300;

interface RawText {
  selector: string;
  text: string;
}

interface RawBlock {
  selector: string;
  html: string;
  /** `pre`: shown with its spaces kept (`<pre>`, `white-space: pre`); `nbsp`: no-break spaces. */
  how: 'pre' | 'nbsp';
  lines: string[];
}

interface RawTable {
  selector: string;
  html: string;
  presentation: boolean;
  rows: LayoutCell[][];
}

/**
 * Meaningful sequence (1.3.2) in the text itself, read from the DOM: words spelled with spaces
 * between their letters (F32), columns and tables made of spaces (F33, F34), layout tables
 * whose row-by-row reading breaks a sentence or a numbered sequence (F49), and columns built from
 * floats row by row, so a heading's text is read after the next column's heading (F1). One page
 * read collects candidates; the rule files and `float-columns.ts` decide. Then
 * `placement-checks.ts` reads text drawn inside a box it isn't in the DOM, and right-to-left
 * text laid out in another order than it is written (H34, H56).
 */
export async function runSequenceChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page.evaluate(
    ({
      max,
      maxElements,
      maxFloats,
    }: {
      max: number;
      maxElements: number;
      maxFloats: number;
    }): { texts: RawText[]; blocks: RawBlock[]; tables: RawTable[]; floats: FloatCell[] } => {
      const h = window.__clearA11y!;
      const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      /** Code, keys, maths and hidden or editable text: spacing there is not layout. */
      const CODE =
        'code, kbd, samp, var, tt, script, style, template, noscript, textarea, svg, math, [aria-hidden=true], [inert], [contenteditable]:not([contenteditable=false])';
      /** Code blocks drawn by highlighters (Expressive Code, Shiki, Prism, highlight.js). */
      const HIGHLIGHTED =
        '.expressive-code, [data-language], [class*="language-"], .shiki, .hljs, .highlight';
      /** Four single characters in a row, one space apart: the cheap test before the real one. */
      const SPACED = /\S[ \u00a0\u2009\u202f]\S[ \u00a0\u2009\u202f]\S[ \u00a0\u2009\u202f]\S/u;
      /** Two spaces in a row, or a tab: a possible gap between columns. */
      const GAP = /[ \t]{2}|\t/;
      const preformatted = (el: Element) => {
        const ws = getComputedStyle(el).whiteSpace;
        return ws === 'pre' || ws === 'pre-wrap' || ws === 'break-spaces';
      };
      const isBlock = (el: Element) => {
        const d = getComputedStyle(el).display;
        return d !== 'none' && d !== 'contents' && !d.startsWith('inline');
      };

      const texts: RawText[] = [];
      const blockEls = new Set<HTMLElement>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(), i = 0; n && i < max; n = walker.nextNode(), i++) {
        const value = n.textContent ?? '';
        const parent = n.parentElement;
        if (!parent || value.trim().length < 7) continue;
        const spaced = texts.length < 50 && SPACED.test(value);
        // Source formatting puts runs of spaces in most text nodes; they only show where the
        // text keeps its spaces, or as no-break spaces.
        const gap =
          blockEls.size < 30 &&
          (value.includes('\u00a0\u00a0') || (GAP.test(value) && preformatted(parent)));
        if (!spaced && !gap) continue;
        if (parent.closest(CODE) || !h.isVisible(parent)) continue;
        if (spaced) {
          // A name given in ARIA on a named role is read instead of the letters.
          const named = parent.closest('[aria-label], [aria-labelledby]');
          if (!named || (/^(div|span|p)$/i.test(named.tagName) && !named.hasAttribute('role')))
            texts.push({ selector: h.selector(parent), text: value.slice(0, 500) });
        }
        if (gap) {
          let block: HTMLElement | null = parent;
          while (block && block !== document.body && !isBlock(block)) block = block.parentElement;
          if (block && block !== document.body) blockEls.add(block);
        }
      }

      const blocks: RawBlock[] = [];
      for (const el of blockEls) {
        if (el.closest(HIGHLIGHTED) || el.querySelector('code, samp, kbd')) continue;
        // ASCII art with a text alternative is read by that alternative.
        if (el.closest('[role=img]') || el.matches('[aria-label], [aria-labelledby]')) continue;
        const pre = preformatted(el);
        const text = el.innerText;
        if (!pre && !text.includes('\u00a0\u00a0')) continue;
        blocks.push({
          selector: h.selector(el),
          html: h.snippet(el),
          how: pre ? 'pre' : 'nbsp',
          lines: text
            .split('\n')
            .slice(0, 60)
            .map((l) => l.slice(0, 300)),
        });
      }

      const tables: RawTable[] = [];
      /** Fields a user types into or picks from: a layout table can split them from their text. */
      const TEXT_FIELD =
        'input:not([type=hidden], [type=radio], [type=checkbox], [type=submit], [type=button], [type=reset], [type=image], [type=file], [type=range], [type=color]), select, textarea';
      /** No label, ARIA name, title or placeholder: only the text near it says what it is for. */
      const unnamed = (f: HTMLElement) =>
        !(f as HTMLInputElement).labels?.length &&
        !clean(f.getAttribute('aria-label')) &&
        !f.hasAttribute('aria-labelledby') &&
        !clean(f.getAttribute('title')) &&
        !clean(f.getAttribute('placeholder'));
      for (const t of Array.from(document.querySelectorAll('table')).slice(0, 50)) {
        if (!h.isVisible(t) || t.closest('[aria-hidden=true], [inert]')) continue;
        const presentation = /^\s*(presentation|none)\b/.test(t.getAttribute('role') ?? '');
        const rows = Array.from(t.rows).slice(0, 40);
        const own = rows.flatMap((r) => Array.from(r.cells));
        // Data tables say so: header cells, a caption or a summary.
        const marked =
          own.some((c) => c.tagName === 'TH' || c.hasAttribute('scope')) ||
          !!clean(t.caption?.textContent) ||
          !!clean(t.getAttribute('summary'));
        if (!presentation && marked) continue;
        if (rows.length < 2 || !rows.some((r) => r.cells.length >= 2)) continue;
        tables.push({
          selector: h.selector(t),
          html: h.snippet(t),
          presentation,
          rows: rows.map((r) =>
            Array.from(r.cells)
              .slice(0, 20)
              .map((c) => {
                const text = clean(c.innerText);
                const r = c.getBoundingClientRect();
                return {
                  text: text.slice(0, 400),
                  truncated: text.length > 400,
                  fields: Array.from(c.querySelectorAll<HTMLElement>(TEXT_FIELD)).filter(
                    (f) => h.isVisible(f) && unnamed(f),
                  ).length,
                  colspan: Math.max(1, c.colSpan || 1),
                  rowspan: Math.max(1, c.rowSpan || 1),
                  rect: { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height },
                };
              }),
          ),
        });
      }
      // Floated boxes with text, for columns made of floats (F1). Floats inside flex and grid
      // containers are ignored by CSS; navigation, menus, dialogs and popups are not a reading
      // sequence.
      const floats: FloatCell[] = [];
      const FLOAT_SKIP =
        'nav, [role=navigation], dialog, [role=dialog], [role=alertdialog], [role=menu], [role=menubar], [role=listbox], [role=tooltip], [popover]';
      const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]';
      const CONTROL =
        'a[href], button, input, select, textarea, [role=button], [role=link], [role=menuitem], [role=tab]';
      const selectors = new Map<Element, string>();
      const sel = (el: Element) => {
        let s = selectors.get(el);
        if (s === undefined) selectors.set(el, (s = h.selector(el)));
        return s;
      };
      const all = document.body.getElementsByTagName('*');
      for (let i = 0; i < all.length && i < maxElements && floats.length < maxFloats; i++) {
        const el = all[i]!;
        if (getComputedStyle(el).float === 'none') continue;
        const parent = el.parentElement;
        if (!parent) continue;
        const pd = getComputedStyle(parent).display;
        if (pd.includes('flex') || pd.includes('grid')) continue;
        if (el.closest(CODE) || el.closest(FLOAT_SKIP) || !h.isVisible(el)) continue;
        const text = clean((el as HTMLElement).innerText).slice(0, 300);
        const r = el.getBoundingClientRect();
        if (!text || r.width < 4 || r.height < 4) continue;
        const headings = el.matches(HEADING) ? [] : Array.from(el.querySelectorAll(HEADING));
        const heading =
          el.matches(HEADING) ||
          (headings.length > 0 &&
            clean(headings.map((x) => (x as HTMLElement).innerText).join(' ')) === text);
        // The smallest size and lightest weight of its text (as at/fake-heading reads them, so a
        // bold label at the start of a sentence doesn't make it a heading), and whether any text
        // sits outside links and buttons.
        let size = Infinity;
        let weight = Infinity;
        let content = false;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(), n = 0; t && n < 50; t = walker.nextNode()) {
          const host = t.parentElement;
          if (!host || !(t.textContent ?? '').trim()) continue;
          n++;
          const cs = getComputedStyle(host);
          size = Math.min(size, parseFloat(cs.fontSize) || 16);
          weight = Math.min(weight, parseInt(cs.fontWeight, 10) || 400);
          const control = host.closest(CONTROL);
          if (!control || !el.contains(control)) content = true;
        }
        const grand = parent.parentElement ?? parent;
        floats.push({
          selector: sel(el),
          row: sel(parent),
          section: sel(grand),
          rect: { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height },
          text,
          heading,
          content,
          size: Number.isFinite(size) ? size : 16,
          weight: Number.isFinite(weight) ? weight : 400,
          direction: getComputedStyle(parent).direction === 'rtl' ? 'rtl' : 'ltr',
        });
      }
      return { texts, blocks, tables, floats };
    },
    { max: MAX_TEXT_NODES, maxElements: MAX_ELEMENTS, maxFloats: MAX_FLOATS },
  );

  const findings: Finding[] = [];

  // at/spaced-letters (F32): one finding per word, the first place it appears.
  const words = new Set<string>();
  for (const t of raw.texts) {
    const found = detectSpacedWord(t.text);
    if (!found || words.has(found.word.toLowerCase())) continue;
    words.add(found.word.toLowerCase());
    findings.push(
      atFinding(ctx, spacedLettersRule, {
        selector: t.selector,
        name: found.word,
        confidence: 0.75,
        // The spaced form stays in the evidence: quoted in the message, it would be spaced text
        // again wherever the finding is shown.
        message: `${quote(found.word)} is typed with a space between each of its letters. Screen readers read it one letter at a time, so the word is lost.`,
        fix: `Write ${quote(found.word)} as one word and spread its letters with CSS letter-spacing.`,
        evidence: { data: { text: found.text, word: found.word } },
      }),
    );
    if (words.size >= MAX_FINDINGS) break;
  }

  // at/whitespace-layout (F33, F34)
  let blocks = 0;
  for (const b of raw.blocks) {
    const found = detectWhitespaceColumns(b.lines);
    if (!found) continue;
    const lines = b.lines.slice(found.start, found.start + found.rows);
    const what = found.kind === 'table' ? 'a table' : 'columns of text';
    findings.push(
      atFinding(ctx, whitespaceLayoutRule, {
        selector: b.selector,
        confidence: found.kind === 'table' ? 0.6 : 0.5,
        message: `${found.rows} lines of ${b.how === 'pre' ? 'preformatted text' : 'text spaced with no-break spaces'} line up into ${found.columns.length + 1} columns with spaces, like ${what}. A screen reader reads each line straight across (${quote(lines[0] ?? '', 60)}), without the columns.`,
        question:
          found.kind === 'table'
            ? 'Is this text a table, with values that belong to the columns above them? If yes, it should be a <table> with header cells.'
            : 'Is this text laid out in side-by-side columns that are meant to be read one column at a time?',
        evidence: {
          html: b.html,
          data: {
            kind: found.kind,
            lines,
            columns: found.columns,
            cells: found.cells.slice(0, 10),
          },
        },
      }),
    );
    if (++blocks >= MAX_FINDINGS) break;
  }

  // at/layout-table-reading-order (F49)
  let tables = 0;
  for (const t of raw.tables) {
    const found = findLinearizationBreak(t.rows);
    if (!found) continue;
    const itemBoxes = found.boxes ? itemBoxesOf(found.boxes) : undefined;
    findings.push(
      atFinding(ctx, layoutTableReadingOrderRule, {
        selector: t.selector,
        role: t.presentation ? 'presentation' : 'table',
        confidence: found.kind === 'steps' ? 0.6 : found.kind === 'lead-in' ? 0.45 : 0.5,
        message: linearizationMessage(found),
        question:
          'Read the cells in the order below, row by row. Does the content still make sense in that order?',
        evidence: {
          html: t.html,
          data: {
            kind: found.kind,
            linearReading: found.linear.slice(0, 30),
            ...(found.kind === 'lead-in' || found.kind === 'field'
              ? { from: found.from, between: found.between, to: found.to }
              : {}),
            ...(found.columnOrder ? { columnOrder: found.columnOrder } : {}),
            // Each cell's box in row-by-row order, for the numbers the report draws on the crop.
            ...(itemBoxes ? { itemBoxes } : {}),
          },
        },
      }),
    );
    if (++tables >= MAX_FINDINGS) break;
  }

  // at/reading-order (F1): columns made of floats, read row by row.
  for (const g of findFloatColumnBreaks(raw.floats).slice(0, MAX_FINDINGS)) {
    const b = g.breaks[0]!;
    const next = b.between[0]!;
    const reading = g.cells.map((c) => c.text.slice(0, 120));
    const columns = g.columns.flat().map((c) => c.text.slice(0, 120));
    const floatBoxes = itemBoxesOf(g.cells.map((c) => c.rect));
    findings.push(
      atFinding(ctx, readingOrderRule, {
        selector: g.selector,
        confidence: 0.6,
        message: `These floated boxes are shown as ${g.columns.length} columns, each with a heading over its own text, like ${quote(b.heading.text, 50)} over ${quote(b.content.text, 40)}. A screen reader reads the boxes row by row, so after ${quote(b.heading.text, 50)} it reads ${quote(next.text, 50)} from another column before the text under the heading.`,
        question:
          'A screen reader reads these columns mixed together, row by row. Is each column meant to be read top to bottom, its heading and then its text?',
        evidence: {
          announcement: reading.slice(0, 12).join(' / '),
          data: {
            reorderedBy: 'float (columns built row by row)',
            direction: g.cells[0]?.direction ?? 'ltr',
            spokenOrder: reading.slice(0, 30),
            visualOrder: columns.slice(0, 30),
            ...(floatBoxes ? { itemBoxes: floatBoxes } : {}),
            columns: g.columns.length,
            headingsSplit: g.breaks.slice(0, 10).map((x) => ({
              heading: x.heading.text.slice(0, 120),
              text: x.content.text.slice(0, 120),
              readBetween: x.between.slice(0, 5).map((c) => c.text.slice(0, 120)),
            })),
          },
        },
      }),
    );
  }

  // Text drawn inside a box it isn't read with, and right-to-left text laid out out of order.
  findings.push(...(await runPlacementChecks(ctx)));

  return findings;
}
