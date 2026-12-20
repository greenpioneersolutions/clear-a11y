import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  findLinearizationBreak,
  layoutTableReadingOrderRule,
  type LayoutCell,
} from '../rules/layout-table-reading-order.js';
import { detectSpacedWord, spacedLettersRule } from '../rules/spaced-letters.js';
import { detectWhitespaceColumns, whitespaceLayoutRule } from '../rules/whitespace-layout.js';
import { atFinding, quote } from './findings.js';

/** Max findings per rule per page: the pattern usually repeats, and one example is enough to act on. */
const MAX_FINDINGS = 10;
/** Text nodes read per page, so huge pages stay fast. */
const MAX_TEXT_NODES = 20_000;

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
 * between their letters (F32), columns and tables made of spaces (F33, F34), and layout tables
 * whose row-by-row reading breaks a sentence or a numbered sequence (F49). One page read
 * collects candidates; the rule files decide.
 */
export async function runSequenceChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page.evaluate(
    (max: number): { texts: RawText[]; blocks: RawBlock[]; tables: RawTable[] } => {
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
              .map((c) => ({
                text: clean(c.innerText).slice(0, 400),
                colspan: Math.max(1, c.colSpan || 1),
                rowspan: Math.max(1, c.rowSpan || 1),
              })),
          ),
        });
      }
      return { texts, blocks, tables };
    },
    MAX_TEXT_NODES,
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
    const linear = found.linear.slice(0, 8).map((s) => quote(s, 40));
    const message =
      found.kind === 'sentence'
        ? `Read row by row, as a screen reader reads a table, the text ${quote(found.from ?? '', 50)} is followed by ${quote(found.between ?? '', 40)} before it goes on in the cell below (${quote(found.to ?? '', 40)}).`
        : `This table's numbered cells run down its columns (${found
            .columnOrder!.slice(0, 4)
            .map((s) => quote(s, 30))
            .join(
              ', ',
            )}), but a screen reader reads a table row by row: ${linear.slice(0, 4).join(', ')}.`;
    findings.push(
      atFinding(ctx, layoutTableReadingOrderRule, {
        selector: t.selector,
        role: t.presentation ? 'presentation' : 'table',
        confidence: found.kind === 'steps' ? 0.6 : 0.5,
        message: `${message} The layout only makes sense read down the columns.`,
        question:
          'Read the cells in the order below, row by row. Does the content still make sense in that order?',
        evidence: {
          html: t.html,
          data: {
            kind: found.kind,
            linearReading: found.linear.slice(0, 30),
            ...(found.columnOrder ? { columnOrder: found.columnOrder } : {}),
          },
        },
      }),
    );
    if (++tables >= MAX_FINDINGS) break;
  }

  return findings;
}
