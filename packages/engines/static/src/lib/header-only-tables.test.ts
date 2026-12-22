import { createFinding, type Finding } from '@clear-a11y/core';
import {
  headerOnlyTableSelectors,
  isHeaderOnlyTable,
  settleHeaderOnlyTables,
  type TableCellsRead,
} from './header-only-tables.js';

const finding = (selector: string, ruleId = 'static/th-has-data-cells'): Finding =>
  createFinding({
    ruleId,
    wcag: ['1.3.1'],
    tier: 'needs-review',
    confidence: 0.5,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' },
    target: { selector },
    message: 'Table headers in a data table must refer to data cells',
    evidence: { data: { axeRule: ruleId.slice('static/'.length) } },
    question: 'Does it pass?',
  });

describe('header-only tables (static/th-has-data-cells, ACT a25f45)', () => {
  it("lists axe's th-has-data-cells questions outside shadow roots and frames", () => {
    expect(
      headerOnlyTableSelectors([
        finding('table'),
        finding('table'),
        finding('#t2'),
        finding('#x', 'static/td-headers-attr'),
        finding('my-grid >>> table'),
      ]),
    ).toEqual(['table', '#t2']);
  });

  it('finds tables with header cells and no data cell', () => {
    expect(isHeaderOnlyTable({ headers: 3, data: 0 })).toBe(true);
    expect(isHeaderOnlyTable({ headers: 1, data: 1 })).toBe(false);
    expect(isHeaderOnlyTable({ headers: 0, data: 0 })).toBe(false);
    expect(isHeaderOnlyTable(null)).toBe(false);
  });

  it('drops the question on a header-only table and keeps it on tables with data', () => {
    const reads = new Map<string, TableCellsRead | null>([
      ['#orders', { headers: 3, data: 0 }],
      ['#events', { headers: 1, data: 1 }],
      ['#gone', null],
    ]);
    const out = settleHeaderOnlyTables(
      [
        finding('#orders'),
        finding('#events'),
        finding('#gone'),
        finding('#orders', 'static/td-headers-attr'),
      ],
      reads,
    );
    expect(out.map((f) => [f.ruleId, f.target.selector])).toEqual([
      ['static/th-has-data-cells', '#events'],
      ['static/th-has-data-cells', '#gone'],
      ['static/td-headers-attr', '#orders'],
    ]);
  });
});
