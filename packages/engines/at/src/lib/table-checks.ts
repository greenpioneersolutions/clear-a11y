import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  columnHeaderNoCellsRule,
  findColumnHeadersWithoutCells,
} from '../rules/column-header-no-cells.js';
import {
  detectLayoutTableHeaderMarkup,
  headerFacts,
  layoutTableHeaderMarkupRule,
  layoutTableMarkup,
  type LayoutTableFacts,
  type LayoutTableInput,
} from '../rules/layout-table-header-markup.js';
import {
  detectUnmarkedRowHeaders,
  rowHeaderNotMarkedRule,
} from '../rules/row-header-not-marked.js';
import {
  findEmptyCornerHeader,
  tableHeaderCornerEmptyRule,
  type CornerCell,
} from '../rules/table-header-corner-empty.js';
import { findEmptyHeaders, tableHeaderEmptyRule } from '../rules/table-header-empty.js';
import {
  detectNestedTableInHeader,
  tableHeaderNestedTableRule,
} from '../rules/table-header-nested-table.js';
import { atFinding, quote } from './findings.js';
import { assignedDataCells, placeCells } from './table-grid.js';

/** Max findings per rule per page: the pattern usually repeats, and one example is enough to act on. */
const MAX_FINDINGS = 10;

interface RawCell extends CornerCell {
  /** Selector and markup, read for header cells only (the cells a finding can point at). */
  selector: string;
  html: string;
  /** CSS font-weight of its text (lightest, if mixed). */
  weight: number;
  /** Computed background of the cell, or of its row or row group when the cell is clear. */
  background: string;
  /** Visible tables inside the cell. */
  nestedTables: number;
}

interface RawTable {
  selector: string;
  html: string;
  /** An HTML `<table>`; false for a table or grid built from ARIA roles. */
  native: boolean;
  /** `role="presentation"` or `role="none"`. */
  presentation: boolean;
  /** The table holds another table (layout, for the row header check). */
  containsTable: boolean;
  /** Any header cell, or a `<td scope>`. */
  hasHeaders: boolean;
  /** Visible rows, top to bottom; capped. */
  rows: RawCell[][];
  /** For each row: outside `<thead>` and `<tfoot>`. */
  body: boolean[];
  /** Facts for the layout table check (HTML tables only). */
  layout: LayoutTableFacts | null;
}

/**
 * Table structure (1.3.1) the browser's own model gets wrong or leaves empty: a first column of
 * row names made of data cells (F91), header cells with no text or holding a table, ARIA column
 * headers with no cells, and layout tables that carry data table markup (F46). One page read
 * collects each table's cells; the rule files decide.
 */
export async function runTableChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const tables = await ctx.page.evaluate((): RawTable[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const TABLES = 'table, [role=table], [role=grid], [role=treegrid]';
    const CONTROL =
      'input:not([type=hidden]), select, textarea, button, [role=button], [role=checkbox], [role=radio], [role=switch], [role=combobox], [role=textbox], [role=link], a[href]';
    const CLEAR = new Set(['transparent', 'rgba(0, 0, 0, 0)']);
    const MAX_ROWS = 100;
    const MAX_CELLS = 1000;
    /** Cells read per page, so pages full of big tables stay fast. */
    let budget = 4000;
    const roleOf = (el: Element) =>
      (el.getAttribute('role') ?? '').trim().split(/\s+/)[0]!.toLowerCase();
    const shown = (el: Element) => {
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const int = (v: string | null, fallback: number) => {
      const n = parseInt(v ?? '', 10);
      return Number.isFinite(n) && n >= 1 ? n : fallback;
    };
    /** Text as assistive technology gets it: labels, alt text and visible or clipped text. */
    const textOf = (el: Element): string => {
      const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
      const byRef = clean(ids.map((id) => document.getElementById(id)?.textContent).join(' '));
      if (byRef) return byRef;
      const label = clean(el.getAttribute('aria-label'));
      if (label) return label;
      let out = '';
      const walk = (node: Node) => {
        for (const child of Array.from(node.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE) {
            out += child.textContent ?? '';
            continue;
          }
          if (!(child instanceof Element)) continue;
          if (child.matches('[aria-hidden=true], script, style, template, noscript')) continue;
          if (!shown(child)) continue;
          const own = clean(child.getAttribute('aria-label'));
          if (own) out += ` ${own} `;
          else if (child.matches('img, area, input[type=image]'))
            out += ` ${child.getAttribute('alt') ?? ''} `;
          else {
            walk(child);
            out += ' ';
          }
        }
      };
      walk(el);
      const text = clean(out) || clean(el.getAttribute('title'));
      if (text) return text;
      // Words inserted with CSS reach the accessible name too.
      for (const e of [el, ...Array.from(el.querySelectorAll('*')).slice(0, 20)]) {
        for (const pseudo of ['::before', '::after']) {
          const content = getComputedStyle(e, pseudo).content;
          if (/["'][^"']*[\p{L}\p{N}]/u.test(content)) return clean(content.replace(/["']/g, ''));
        }
      }
      return '';
    };
    const backgroundOf = (cell: Element, table: Element) => {
      for (let el: Element | null = cell; el && el !== table; el = el.parentElement) {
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
    const visibleTables = (cell: Element) =>
      Array.from(cell.querySelectorAll(TABLES)).filter((t) => h.isVisible(t)).length;

    const out: RawTable[] = [];
    const all = Array.from(document.querySelectorAll(TABLES)).filter(
      (t) => h.isVisible(t) && !t.closest('[aria-hidden=true], [inert]'),
    );
    for (const t of all.slice(0, 50)) {
      if (budget <= 0) break;
      const native = t instanceof HTMLTableElement;
      const presentation = native && /^(presentation|none)$/.test(roleOf(t));
      // Rows and cells that belong to this table, not to a table inside it.
      const rowEls: Element[] = native
        ? Array.from(t.rows)
        : Array.from(t.querySelectorAll('[role=row]')).filter(
            (r) => r.parentElement?.closest(TABLES) === t,
          );
      const rows: RawCell[][] = [];
      const body: boolean[] = [];
      let cells = 0;
      let hasHeaders = false;
      for (const rowEl of rowEls.filter(shown).slice(0, MAX_ROWS)) {
        if (cells >= MAX_CELLS || cells >= budget) break;
        const cellEls: Element[] =
          rowEl instanceof HTMLTableRowElement
            ? Array.from(rowEl.cells)
            : Array.from(
                rowEl.querySelectorAll(
                  '[role=cell], [role=gridcell], [role=columnheader], [role=rowheader]',
                ),
              ).filter((c) => c.parentElement?.closest('[role=row]') === rowEl);
        const kinds = cellEls.filter(shown).map((c) => {
          const role = roleOf(c);
          const header =
            role === 'columnheader' ||
            role === 'rowheader' ||
            (c.tagName === 'TH' && !/^(cell|gridcell|presentation|none)$/.test(role));
          return { c, role, header };
        });
        const section = rowEl.parentElement?.tagName ?? '';
        const allHeaders = kinds.length > 0 && kinds.every((k) => k.header);
        const row: RawCell[] = kinds.map(({ c, role, header }) => {
          const scope = (c.getAttribute('scope') ?? '').toLowerCase();
          if (header || (c.tagName === 'TD' && scope)) hasHeaders = true;
          const axis: 'col' | 'row' =
            role === 'columnheader' || scope === 'col' || scope === 'colgroup'
              ? 'col'
              : role === 'rowheader' || scope === 'row' || scope === 'rowgroup'
                ? 'row'
                : section === 'THEAD' || allHeaders
                  ? 'col'
                  : 'row';
          const cell = c as HTMLTableCellElement;
          const colIndex = int(c.getAttribute('aria-colindex'), 0);
          return {
            kind: header ? 'header' : 'data',
            axis,
            text: textOf(c),
            control: !!c.querySelector(CONTROL),
            colspan: native
              ? Math.max(1, cell.colSpan || 1)
              : int(c.getAttribute('aria-colspan'), 1),
            rowspan: native
              ? Math.max(1, cell.rowSpan || 1)
              : int(c.getAttribute('aria-rowspan'), 1),
            ...(colIndex ? { colIndex } : {}),
            selector: header ? h.selector(c) : '',
            html: header ? h.snippet(c) : '',
            weight: native ? weightOf(c) : 400,
            background: native ? backgroundOf(c, t) : 'transparent',
            nestedTables: header ? visibleTables(c) : 0,
            axHidden: header && !!c.closest('[aria-hidden=true]'),
          };
        });
        cells += row.length;
        rows.push(row);
        body.push(section !== 'THEAD' && section !== 'TFOOT');
      }

      budget -= cells;
      let layout: LayoutTableFacts | null = null;
      if (native) {
        const caption = (t as HTMLTableElement).caption;
        layout = {
          presentation,
          caption: !!caption && shown(caption) && !!clean(caption.textContent),
          summary: !!clean(t.getAttribute('summary')),
          formControls: !!t.querySelector('input:not([type=hidden]), select, textarea'),
          spacerImages: Array.from(t.querySelectorAll('img')).some((img) => {
            if (clean(img.getAttribute('alt'))) return false;
            const r = img.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.width <= 10 || r.height <= 10);
          }),
          nestedTable: !!t.querySelector(TABLES),
          blockContent:
            !!t.querySelector('h1, h2, h3, h4, h5, h6, ul, ol, dl, blockquote, form') ||
            t.querySelectorAll('p').length >= 2,
        };
      }
      out.push({
        selector: h.selector(t),
        html: h.snippet(t),
        native,
        presentation,
        containsTable: !!t.querySelector(TABLES),
        hasHeaders,
        rows,
        body,
        layout,
      });
    }
    return out;
  });

  const findings: Finding[] = [];
  const add = (f: Finding) => {
    if (findings.filter((x) => x.ruleId === f.ruleId).length < MAX_FINDINGS) findings.push(f);
  };
  for (const t of tables) {
    // at/layout-table-header-markup (F46)
    if (t.layout) {
      const layout: LayoutTableInput = { ...t.layout, ...headerFacts(t.rows) };
      const why = detectLayoutTableHeaderMarkup(layout);
      if (why) {
        const markup = layoutTableMarkup(layout);
        const signals = layoutSignals(layout);
        const reason =
          why === 'presentation'
            ? 'its role is presentation'
            : why === 'single-cell'
              ? 'it has a single cell'
              : signals.join(', ');
        add(
          atFinding(ctx, layoutTableHeaderMarkupRule, {
            selector: t.selector,
            role: 'table',
            confidence: why === 'presentation' ? 0.6 : 0.5,
            message: `This table looks like layout (${reason}), but it has ${markup.join(', ')}. Screen readers may announce it as a data table, with rows, columns and headers that mean nothing here.`,
            question: `Is this table only used to lay out the page, not to show data in rows and columns? If yes, it shouldn't use ${markup.join(', ')}: lay it out with CSS, or give it role="presentation" and use a heading for its title.`,
            evidence: { html: t.html, data: { reason: why, markup, signals } },
          }),
        );
      }
    }
    if (t.presentation) continue;

    // at/row-header-not-marked (F91, rows)
    if (t.native && !t.containsTable) {
      const rows = t.rows.filter((_, i) => t.body[i]).slice(0, 40);
      const why = detectUnmarkedRowHeaders({
        hasHeaders: t.hasHeaders,
        rows: rows.map((r) => r.map((c) => ({ ...c, header: c.kind === 'header' }))),
      });
      if (why) {
        const names = rows
          .filter((r) => r.length >= 3 && r[0]!.text && r[0]!.kind === 'data')
          .map((r) => r[0]!.text)
          .slice(0, 5);
        add(
          atFinding(ctx, rowHeaderNotMarkedRule, {
            selector: t.selector,
            role: 'table',
            confidence: 0.7,
            message: `This table's first column (${names.map((n) => quote(n, 30)).join(', ')}) ${why === 'bold' ? 'is bold' : 'has its own background color'}, so it reads as the name of each row, but its cells are <td>, not <th>. Screen reader users moving down a column hear each value without the row it belongs to.`,
            evidence: { html: t.html, data: { reason: why, rowHeaders: names } },
          }),
        );
      }
    }

    const placed = placeCells(t.rows);
    for (const p of placed) {
      if (p.cell.kind !== 'header') continue;
      // at/table-header-nested-table
      if (detectNestedTableInHeader({ header: true, nestedTables: p.cell.nestedTables })) {
        add(
          atFinding(ctx, tableHeaderNestedTableRule, {
            selector: p.cell.selector,
            role: p.cell.axis === 'col' ? 'columnheader' : 'rowheader',
            confidence: 0.75,
            message: `This header cell (${quote(p.cell.text, 40)}) holds a table. A header is read with every cell it labels, so screen readers repeat the inner table or cut it short, and the inner table's cells lose their place in the outer one.`,
            evidence: {
              html: p.cell.html,
              data: { table: t.selector, nestedTables: p.cell.nestedTables },
            },
          }),
        );
      }
    }

    // at/table-header-empty
    for (const p of findEmptyHeaders(placed)) {
      const cells = assignedDataCells(placed, p);
      const sample = cells
        .map((c) => c.cell.text)
        .filter(Boolean)
        .slice(0, 3);
      const axis = p.cell.axis === 'col' ? 'column' : 'row';
      add(
        atFinding(ctx, tableHeaderEmptyRule, {
          selector: p.cell.selector,
          role: p.cell.axis === 'col' ? 'columnheader' : 'rowheader',
          confidence: 0.75,
          message: `This ${axis} header has no text, but ${cells.length} data cell${cells.length === 1 ? '' : 's'} ${p.cell.axis === 'col' ? 'below' : 'beside'} it${sample.length ? ` (${sample.map((s) => quote(s, 30)).join(', ')})` : ''} use it as their header. Screen readers announce those cells with no ${axis} name.`,
          evidence: {
            html: p.cell.html,
            data: { table: t.selector, axis: p.cell.axis, cells: cells.length },
          },
        }),
      );
    }

    // at/table-header-corner-empty (asks: whether an empty corner fails is debatable)
    const corner = findEmptyCornerHeader(placed);
    if (corner) {
      add(
        atFinding(ctx, tableHeaderCornerEmptyRule, {
          selector: corner.cell.selector,
          role: corner.cell.axis === 'col' ? 'columnheader' : 'rowheader',
          confidence: 0.5,
          message:
            "This table's top-left cell is a header cell (<th>) with no text, above the table's row headers. It labels no data, but some screen readers announce it as a blank header with each row header, so the table seems to have a header with no name.",
          question:
            'The top-left cell of this table is an empty header cell, so screen readers may announce a blank header for the row headers below it. Should it be a data cell (<td>), or a header with text?',
          evidence: { html: corner.cell.html, data: { table: t.selector, axis: corner.cell.axis } },
        }),
      );
    }

    // at/column-header-no-cells (ARIA tables; axe checks <table>)
    if (!t.native) {
      for (const p of findColumnHeadersWithoutCells(placed)) {
        add(
          atFinding(ctx, columnHeaderNoCellsRule, {
            selector: p.cell.selector,
            role: 'columnheader',
            ...(p.cell.text ? { name: p.cell.text } : {}),
            confidence: 0.75,
            message: `The column header ${quote(p.cell.text || '(no text)', 40)} has no cell under it: the rows below have fewer cells than the header row. Screen readers can't pair any cell with this header, and cells may be announced under the wrong one.`,
            evidence: { html: p.cell.html, data: { table: t.selector, column: p.col + 1 } },
          }),
        );
      }
    }
  }
  return findings;
}

/** The layout signals a table shows, in words, for the message. */
function layoutSignals(l: LayoutTableInput): string[] {
  return [
    ...(l.headerCells > 0 && l.headersAreTitles ? ['its <th> is a title, alone in its row'] : []),
    ...(l.formControls ? ['form fields'] : []),
    ...(l.spacerImages ? ['spacer images'] : []),
    ...(l.nestedTable ? ['a table inside it'] : []),
    ...(l.blockContent ? ['headings, lists or paragraphs in its cells'] : []),
  ];
}
