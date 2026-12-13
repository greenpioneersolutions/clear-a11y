import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  detectFakeHeading,
  fakeHeadingRule,
  type FakeHeadingInput,
} from '../rules/fake-heading.js';
import { detectFakeList, fakeListRule } from '../rules/fake-list.js';
import {
  detectUnmarkedHeaderRow,
  tableHeaderNotMarkedRule,
  type UnmarkedHeaderRowInput,
} from '../rules/table-header-not-marked.js';
import { atFinding, quote } from './findings.js';

/** Max elements read per page, so huge pages stay fast. */
const MAX_ELEMENTS = 3000;
/** Max findings per rule per page: the pattern usually repeats, and one example is enough to act on. */
const MAX_FINDINGS = 10;

interface RawFakeHeading extends FakeHeadingInput {
  selector: string;
  html: string;
}

interface RawLines {
  selector: string;
  html: string;
  /** Lines as a sighted reader sees them; null where a nested block breaks the run. */
  lines: Array<string | null>;
}

interface RawTable extends UnmarkedHeaderRowInput {
  selector: string;
  html: string;
}

/**
 * Structure that exists only in styling (1.3.1): text styled as a heading, lines styled as a
 * list, header rows made of data cells, hints not linked to their field, and text inserted with
 * CSS. Each page read collects facts; the rule files decide.
 */
export async function runStructureChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const findings: Finding[] = [];

  // at/fake-heading
  const blocks = await ctx.page.evaluate((max: number): RawFakeHeading[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const SKIP =
      'h1, h2, h3, h4, h5, h6, [role=heading], label, legend, caption, figcaption, table, [role=table], [role=grid], ul, ol, dl, menu, [role=list], [role=listitem], button, a, summary, select, textarea, pre, code, nav, header, footer, [role=navigation], [role=banner], [role=contentinfo], [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [aria-hidden=true], [inert], script, style, template, noscript';
    const INTERACTIVE =
      'a[href], button, input, select, textarea, [tabindex], [role=link], [role=button]';
    const isBlock = (el: Element) => {
      const d = getComputedStyle(el).display;
      return d !== 'none' && d !== 'contents' && !d.startsWith('inline');
    };
    /** Text style of an element: lightest weight and smallest size over its visible text nodes. */
    const styleOf = (el: Element) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let weight = Infinity;
      let size = Infinity;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const parent = n.parentElement;
        if (!parent || !n.textContent?.trim() || !h.isVisible(parent)) continue;
        const cs = getComputedStyle(parent);
        weight = Math.min(weight, Number(cs.fontWeight) || 400);
        size = Math.min(size, parseFloat(cs.fontSize) || 16);
      }
      const length = clean((el as HTMLElement).innerText).length;
      return Number.isFinite(weight) ? { length, weight, size } : null;
    };
    /** Font size of most of the page's text, by characters. */
    const sizes = new Map<number, number>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(), i = 0; n && i < max * 4; n = walker.nextNode(), i++) {
      const parent = n.parentElement;
      const t = clean(n.textContent);
      if (!parent || !t || parent.closest('script, style, template, noscript')) continue;
      if (!h.isVisible(parent)) continue;
      const size = parseFloat(getComputedStyle(parent).fontSize) || 16;
      sizes.set(size, (sizes.get(size) ?? 0) + t.length);
    }
    const bodySize = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 16;

    // Elements in document order. Navigation, page headers and footers and hidden subtrees can't
    // hold a heading candidate, so they are not walked and don't use up the element budget.
    const PRUNE =
      'script, style, template, noscript, svg, nav, header, footer, [role=navigation], [role=banner], [role=contentinfo], [aria-hidden=true], [inert]';
    const all: Element[] = [];
    const tree = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) =>
        (n as Element).matches(PRUNE) || getComputedStyle(n as Element).display === 'none'
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    for (let n = tree.nextNode(); n && all.length < max; n = tree.nextNode())
      all.push(n as Element);
    // A leaf block has only inline content, so it is one run of text. Mark every ancestor of a
    // visible block as not a leaf.
    const blocks = all.filter((el) => isBlock(el) && h.isVisible(el));
    const notLeaf = new Set<Element>();
    for (const el of blocks) {
      for (let p = el.parentElement; p && !notLeaf.has(p); p = p.parentElement) notLeaf.add(p);
    }
    const leaves = blocks.filter((el) => !notLeaf.has(el));

    const out: RawFakeHeading[] = [];
    for (let i = 0; i < leaves.length && out.length < 50; i++) {
      const el = leaves[i]!;
      if (el.closest(SKIP)) continue;
      // Moved off screen or shrunk to a pixel (skip-link targets, screen-reader-only text).
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.right + scrollX <= 0 || r.bottom + scrollY <= 0)
        continue;
      const raw = (el as HTMLElement).innerText.trim();
      const text = clean(raw);
      if (!text || text.length > 80) continue;
      const own = styleOf(el);
      // Only bold or large text can look like a heading; the rule file makes the decision.
      if (!own || (own.weight < 600 && own.size < bodySize * 1.25)) continue;
      // The next block of text in reading order. It must start below this one (not beside it, as
      // in a label and value row), and a real heading after it means this is not the heading.
      let next: ReturnType<typeof styleOf> = null;
      const following = leaves.slice(i + 1, i + 6).find((b) => (b.textContent ?? '').trim() !== '');
      if (
        following &&
        !following.closest('h1, h2, h3, h4, h5, h6, [role=heading]') &&
        following.getBoundingClientRect().top >= r.bottom - 2
      )
        next = styleOf(following);
      out.push({
        selector: h.selector(el),
        html: h.snippet(el),
        text,
        lines: raw.split('\n').filter((l) => l.trim()).length,
        ...own,
        interactive: !!el.querySelector(INTERACTIVE) || el.matches(INTERACTIVE),
        bodySize,
        next,
      });
    }
    return out;
  }, MAX_ELEMENTS);
  for (const b of blocks.filter((x) => detectFakeHeading(x)).slice(0, MAX_FINDINGS)) {
    findings.push(
      atFinding(ctx, fakeHeadingRule, {
        selector: b.selector,
        name: b.text,
        confidence: 0.6,
        message: `${quote(b.text)} is styled like a heading (${b.weight >= 600 ? 'bold' : `${Math.round(b.size)}px, larger than the ${Math.round(b.bodySize)}px body text`}) above the text after it, but it isn't marked up as one. Screen reader users moving by heading skip it.`,
        question: `Is ${quote(b.text)} a heading for the content after it? If yes, it needs to be marked up as a heading (h2 to h6).`,
        evidence: {
          html: b.html,
          data: { text: b.text, fontWeight: b.weight, fontSize: b.size, bodySize: b.bodySize },
        },
      }),
    );
  }

  // at/fake-list
  const containers = await ctx.page.evaluate((max: number): RawLines[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const SKIP =
      'ul, ol, li, dl, menu, [role=list], [role=listitem], [role=listbox], [role=menu], [role=menubar], [role=tree], [role=grid], table, pre, code, textarea, select, script, style, template, noscript, [aria-hidden=true], [inert], [contenteditable]:not([contenteditable=false])';
    const MARK = /^\s*([•◦▪▫●○■□‣⁃*\-–—]|\d{1,2}[.)])/u;
    const isBlock = (el: Element) => {
      const d = getComputedStyle(el).display;
      return d !== 'none' && d !== 'contents' && !d.startsWith('inline');
    };
    // Lists, tables, code and hidden subtrees can't hold a fake list, so they are not walked and
    // don't use up the element budget.
    const all: Element[] = [];
    const tree = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) =>
        (n as Element).matches(SKIP) || getComputedStyle(n as Element).display === 'none'
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    for (let n = tree.nextNode(); n && all.length < max; n = tree.nextNode())
      all.push(n as Element);
    const out: RawLines[] = [];
    for (const el of all) {
      if (out.length >= 30) break;
      if (!isBlock(el) || !h.isVisible(el)) continue;
      const lines: Array<string | null> = [];
      // Text nodes keep source line breaks, which don't render: only <br> and blocks end a line.
      let buf = '';
      const flush = () => {
        for (const part of buf.split('\n')) {
          const t = clean(part);
          if (t) lines.push(t);
        }
        buf = '';
      };
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType === Node.TEXT_NODE) {
          buf += (n.textContent ?? '').replace(/\n/g, ' ');
          continue;
        }
        if (!(n instanceof HTMLElement)) continue;
        if (n.tagName === 'BR') {
          flush();
          continue;
        }
        if (!h.isVisible(n)) continue;
        if (!isBlock(n)) {
          buf += n.innerText;
          continue;
        }
        flush();
        const t = n.innerText.trim();
        // A nested block of several lines is read as a container of its own.
        if (n.matches(SKIP) || t.includes('\n')) lines.push(null);
        else if (clean(t)) lines.push(clean(t));
      }
      flush();
      if (lines.filter((l) => l !== null && MARK.test(l)).length < 2) continue;
      out.push({ selector: h.selector(el), html: h.snippet(el), lines });
    }
    return out;
  }, MAX_ELEMENTS);
  for (const c of containers.slice(0, 50)) {
    const run = detectFakeList(c.lines);
    if (!run) continue;
    const items = c.lines.slice(run.start, run.start + run.count) as string[];
    findings.push(
      atFinding(ctx, fakeListRule, {
        selector: c.selector,
        confidence: 0.75,
        message: `${run.count} lines start with ${quote(run.marker)} (${quote(items[0]!, 40)}, ${quote(items[1]!, 40)}…), so they look like a list, but they aren't marked up as one. Screen readers don't announce a list or how many items it has.`,
        evidence: {
          html: c.html,
          data: { marker: run.marker, count: run.count, items: items.slice(0, 5) },
        },
      }),
    );
    if (findings.filter((f) => f.ruleId === fakeListRule.id).length >= MAX_FINDINGS) break;
  }

  // at/table-header-not-marked
  const tables = await ctx.page.evaluate((): RawTable[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const CLEAR = new Set(['transparent', 'rgba(0, 0, 0, 0)']);
    const backgroundOf = (cell: Element) => {
      // The cell's own color, else its row's, else its row group's: what the cell shows.
      for (let el: Element | null = cell; el && el.tagName !== 'TABLE'; el = el.parentElement) {
        const bg = getComputedStyle(el).backgroundColor;
        if (!CLEAR.has(bg)) return bg;
      }
      return 'transparent';
    };
    const weightOf = (cell: Element) => {
      let weight = Infinity;
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.textContent?.trim() && n.parentElement)
          weight = Math.min(weight, Number(getComputedStyle(n.parentElement).fontWeight) || 400);
      }
      return Number.isFinite(weight) ? weight : Number(getComputedStyle(cell).fontWeight) || 400;
    };
    const look = (cell: HTMLTableCellElement) => ({
      text: clean(cell.innerText),
      weight: weightOf(cell),
      background: backgroundOf(cell),
    });
    return (
      Array.from(document.querySelectorAll('table'))
        .filter((t) => h.isVisible(t) && !t.closest('[aria-hidden=true], [inert]'))
        // Presentation tables and tables holding tables are layout, not data.
        .filter((t) => !/^\s*(presentation|none)\b/.test(t.getAttribute('role') ?? ''))
        .filter((t) => !t.querySelector('table') && t.rows.length >= 2)
        .slice(0, 50)
        .map((t) => {
          const rows = Array.from(t.rows);
          return {
            selector: h.selector(t),
            html: h.snippet(t),
            hasHeaders: rows.some((r) =>
              Array.from(r.cells).some(
                (c) =>
                  c.tagName === 'TH' ||
                  c.hasAttribute('scope') ||
                  /^(columnheader|rowheader)$/.test(c.getAttribute('role') ?? ''),
              ),
            ),
            firstRowInThead: rows[0]!.parentElement?.tagName === 'THEAD',
            first: Array.from(rows[0]!.cells).map(look),
            body: rows.slice(1, 21).flatMap((r) => Array.from(r.cells).map(look)),
            bodyRows: rows.length - 1,
          };
        })
    );
  });
  for (const t of tables) {
    const why = detectUnmarkedHeaderRow(t);
    if (!why) continue;
    const names = t.first.map((c) => c.text).filter(Boolean);
    const how = {
      thead: 'is in <thead>',
      bold: 'is bold',
      background: 'has its own background color',
    }[why];
    findings.push(
      atFinding(ctx, tableHeaderNotMarkedRule, {
        selector: t.selector,
        role: 'table',
        confidence: why === 'thead' ? 0.8 : 0.7,
        message: `This table's first row (${names.map((n) => quote(n, 30)).join(', ')}) ${how}, so it reads as the column headers, but its cells are <td> and the table has no <th>. Screen readers read each value without the column it belongs to.`,
        evidence: { html: t.html, data: { reason: why, headers: names } },
      }),
    );
    if (findings.filter((f) => f.ruleId === tableHeaderNotMarkedRule.id).length >= MAX_FINDINGS)
      break;
  }

  return findings;
}
