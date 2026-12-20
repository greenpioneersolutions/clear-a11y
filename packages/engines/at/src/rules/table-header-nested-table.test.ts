import {
  detectNestedTableInHeader,
  tableHeaderNestedTableRule,
} from './table-header-nested-table.js';

describe('at/table-header-nested-table', () => {
  it('has rule metadata', () => {
    expect(tableHeaderNestedTableRule.id).toBe('at/table-header-nested-table');
    expect(tableHeaderNestedTableRule.wcag).toEqual(['1.3.1']);
    expect(tableHeaderNestedTableRule.tier).toBe('likely');
  });

  it('finds a header cell holding a table', () => {
    expect(detectNestedTableInHeader({ header: true, nestedTables: 1 })).toBe(true);
  });

  it('leaves a table nested in a data cell, and plain header cells, alone', () => {
    expect(detectNestedTableInHeader({ header: false, nestedTables: 1 })).toBe(false);
    expect(detectNestedTableInHeader({ header: true, nestedTables: 0 })).toBe(false);
  });
});
