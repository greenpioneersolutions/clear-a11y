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
import { detectHintNotAssociated, hintNotAssociatedRule } from '../rules/hint-not-associated.js';
import { cssContentText, cssGeneratedContentRule } from '../rules/css-generated-content.js';
import { atFinding, quote } from './findings.js';
import { runTableChecks } from './table-checks.js';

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

interface RawField {
  selector: string;
  role: string;
  label: string;
  describedBy: string;
  /** Text blocks near the field, in its own group and outside its label. */
  candidates: Array<{ text: string; selector: string; associated: boolean }>;
}

interface RawPseudo {
  selector: string;
  pseudo: '::before' | '::after';
  content: string;
  fontFamily: string;
}

/**
 * Structure that exists only in styling (1.3.1): text styled as a heading, lines styled as a
 * list, header rows made of data cells, hints not linked to their field, and text inserted with
 * CSS; then table structure (`table-checks.ts`). Each page read collects facts; the rule files
 * decide.
 */
export async function runStructureChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const findings: Finding[] = [];

  // at/fake-heading
  const blocks = await ctx.page.evaluate((max: number): RawFakeHeading[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const SKIP =
      'h1, h2, h3, h4, h5, h6, [role=heading], label, legend, caption, figcaption, [role=table], [role=grid], [role=treegrid], ul, ol, dl, menu, [role=list], [role=listitem], button, a, summary, select, textarea, pre, code, nav, header, footer, [role=navigation], [role=banner], [role=contentinfo], [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [aria-hidden=true], [inert], script, style, template, noscript';
    const INTERACTIVE =
      'a[href], button, input, select, textarea, [tabindex], [role=link], [role=button]';
    /** Form controls and groups of them: text they name through aria-labelledby is a form label. */
    const LABELLED_FORM =
      'input, select, textarea, fieldset, [role=combobox], [role=listbox], [role=textbox], [role=searchbox], [role=spinbutton], [role=slider], [role=checkbox], [role=switch], [role=radio], [role=radiogroup], [role=group]';
    const labelsControl = (el: Element): boolean =>
      !!el.id &&
      Array.from(document.querySelectorAll(`[aria-labelledby~="${CSS.escape(el.id)}"]`)).some((c) =>
        c.matches(LABELLED_FORM),
      );
    const isBlock = (el: Element) => {
      const d = getComputedStyle(el).display;
      return d !== 'none' && d !== 'contents' && !d.startsWith('inline');
    };
    /** Table cells: the table rules read them. Text in a block inside a layout table's cell is read. */
    const CELL = 'td, th, [role=cell], [role=gridcell], [role=rowheader], [role=columnheader]';
    /** The tables around an element, innermost first, and what their markup says. */
    const tablesOf = (el: Element) => {
      const out: Array<{ presentation: boolean; dataRole: boolean; headers: boolean }> = [];
      for (
        let t = el.closest('table');
        t && out.length < 10;
        t = t.parentElement?.closest('table') ?? null
      ) {
        const role = t.getAttribute('role') ?? '';
        out.push({
          presentation: /^\s*(presentation|none)\b/.test(role),
          dataRole: /^\s*(table|grid|treegrid)\b/.test(role),
          headers:
            !!t.tHead ||
            !!clean(t.caption?.textContent) ||
            !!clean(t.getAttribute('summary')) ||
            Array.from(t.rows).some((r) =>
              Array.from(r.cells).some((c) => c.tagName === 'TH' || c.hasAttribute('scope')),
            ),
        });
      }
      return out;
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
      if (el.closest(SKIP) || el.matches(CELL)) continue;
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
        labelsControl: labelsControl(el),
        inCell: el.matches(CELL),
        tables: tablesOf(el),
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

  // at/hint-not-associated
  const fields = await ctx.page.evaluate((): RawField[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const FIELDS =
      'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]):not([type=checkbox]):not([type=radio]), select, textarea';
    const NOT_HINT =
      'label, legend, button, a, select, option, textarea, [role=alert], [role=status], [aria-live], [aria-hidden=true], script, style, template, noscript';
    // The group never reaches these, and stops at (but may be) a form, fieldset or search box.
    const STOP = 'body, main, [role=main], header, nav, footer, dialog, [role=dialog]';
    const BOUNDARY = 'form, fieldset, [role=search], [role=group], [role=form]';
    const isBlock = (el: Element) => {
      const d = getComputedStyle(el).display;
      return d !== 'none' && d !== 'contents' && !d.startsWith('inline');
    };
    const out: RawField[] = [];
    const all = Array.from(document.querySelectorAll<HTMLElement>(FIELDS))
      .filter((f) => h.isVisible(f) && !f.closest('[aria-hidden=true], [inert]'))
      .slice(0, 100);
    for (const field of all) {
      // The field's own group: the largest ancestor holding no other field, at most three levels
      // up, never past a form or fieldset.
      let group = field.parentElement;
      if (!group || group.matches(STOP) || group.querySelectorAll(FIELDS).length > 1) continue;
      for (
        let up = 1;
        up < 3 &&
        !group.matches(BOUNDARY) &&
        group.parentElement &&
        !group.parentElement.matches(STOP) &&
        group.parentElement.querySelectorAll(FIELDS).length === 1;
        up++
      )
        group = group.parentElement;
      const labels = Array.from((field as HTMLInputElement).labels ?? []);
      const refs =
        `${field.getAttribute('aria-describedby') ?? ''} ${field.getAttribute('aria-labelledby') ?? ''}`
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id))
          .filter((el): el is HTMLElement => !!el);
      const fr = field.getBoundingClientRect();
      // Blocks holding text in the group: the nearest block around each text node.
      const blocks = new Set<HTMLElement>();
      // A menu's options are its own text, not hints.
      const walker = document.createTreeWalker(group, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) =>
          n.parentElement?.closest('select, datalist, script, style, template')
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT,
      });
      for (let n = walker.nextNode(); n && blocks.size < 10; n = walker.nextNode()) {
        if (!n.textContent?.trim()) continue;
        let el = n.parentElement;
        while (el && el !== group && !isBlock(el)) el = el.parentElement;
        if (el) blocks.add(el);
      }
      const candidates: RawField['candidates'] = [];
      for (const el of blocks) {
        if (el.contains(field) || el.closest(NOT_HINT) || el.querySelector('label, legend'))
          continue;
        if (labels.some((l) => l.contains(el))) continue;
        if (/error/i.test(`${el.id} ${el.getAttribute('class') ?? ''}`) || !h.isVisible(el))
          continue;
        // Close to the field: within about three lines above or below it.
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const gapY = Math.max(fr.top - r.bottom, r.top - fr.bottom, 0);
        const gapX = Math.max(fr.left - r.right, r.left - fr.right, 0);
        if (gapY > 120 || gapX > 400) continue;
        candidates.push({
          text: clean(el.innerText),
          selector: h.selector(el),
          associated: refs.some((ref) => ref.contains(el) || el.contains(ref)),
        });
      }
      if (candidates.length === 0) continue;
      out.push({
        selector: h.selector(field),
        role:
          field instanceof HTMLSelectElement
            ? field.multiple || field.size > 1
              ? 'listbox'
              : 'combobox'
            : (({ number: 'spinbutton', search: 'searchbox' } as Record<string, string>)[
                (field as HTMLInputElement).type
              ] ?? 'textbox'),
        label: clean(labels.map((l) => l.innerText).join(' ')),
        describedBy: field.getAttribute('aria-describedby') ?? '',
        candidates,
      });
    }
    return out;
  });
  for (const field of fields) {
    const hint = field.candidates.find((c) =>
      detectHintNotAssociated({ hint: c.text, associated: c.associated }),
    );
    if (!hint) continue;
    findings.push(
      atFinding(ctx, hintNotAssociatedRule, {
        selector: field.selector,
        role: field.role,
        ...(field.label ? { name: field.label } : {}),
        confidence: 0.65,
        message: `The hint ${quote(hint.text)} sits next to ${field.label ? `the ${quote(field.label, 40)} field` : 'this field'}, but the field doesn't reference it (${field.describedBy ? `aria-describedby="${field.describedBy}" points elsewhere` : 'no aria-describedby'}). Screen reader users moving between fields don't hear it.`,
        question: `Does ${quote(hint.text)} explain what to enter in this field? If yes, the field needs aria-describedby pointing to it.`,
        evidence: {
          data: { hint: hint.text, hintSelector: hint.selector, describedBy: field.describedBy },
        },
      }),
    );
    if (findings.filter((f) => f.ruleId === hintNotAssociatedRule.id).length >= MAX_FINDINGS) break;
  }

  // at/css-generated-content
  const pseudos = await ctx.page.evaluate((max: number): RawPseudo[] => {
    const h = window.__clearA11y!;
    const out: RawPseudo[] = [];
    // Hidden subtrees aren't walked and don't use up the element budget.
    const tree = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) =>
        (n as Element).matches('[aria-hidden=true], [inert], script, style, template, noscript') ||
        getComputedStyle(n as Element).display === 'none'
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    let seen = 0;
    for (let n = tree.nextNode(); n && seen < max; n = tree.nextNode(), seen++) {
      if (out.length >= 200) break;
      const el = n as Element;
      for (const pseudo of ['::before', '::after'] as const) {
        const cs = getComputedStyle(el, pseudo);
        const content = cs.content;
        // Only a string with a letter or digit in it can hold words. Most elements have none, and
        // empty strings (clearfix, arrows, shapes) would fill the budget.
        if (!content || !/["'][^"']*[\p{L}\p{N}]/u.test(content)) continue;
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (!h.isVisible(el)) break;
        out.push({ selector: h.selector(el), pseudo, content, fontFamily: cs.fontFamily });
      }
    }
    return out;
  }, MAX_ELEMENTS);
  // One finding per distinct text: a rule applied to many elements is one thing to fix.
  const byText = new Map<string, RawPseudo[]>();
  for (const p of pseudos) {
    const words = cssContentText(p);
    if (words) byText.set(words, [...(byText.get(words) ?? []), p]);
  }
  for (const [words, els] of [...byText.entries()].slice(0, MAX_FINDINGS)) {
    const first = els[0]!;
    findings.push(
      atFinding(ctx, cssGeneratedContentRule, {
        selector: first.selector,
        confidence: 0.6,
        message: `CSS inserts the text ${quote(words)} with ${first.pseudo}${els.length > 1 ? ` on ${els.length} elements` : ''}. It isn't in the HTML, so it is lost when styles are turned off or replaced, and some assistive technology doesn't read it.`,
        question: `Does ${quote(words)} carry meaning people need (not just decoration)? If yes, it belongs in the HTML.`,
        evidence: {
          data: {
            text: words,
            pseudo: first.pseudo,
            content: first.content,
            elements: els.slice(0, 10).map((e) => e.selector),
          },
        },
      }),
    );
  }

  // at/row-header-not-marked, at/table-header-empty, at/table-header-corner-empty,
  // at/table-header-nested-table, at/column-header-no-cells, at/layout-table-header-markup
  findings.push(...(await runTableChecks(ctx)));

  return findings;
}
