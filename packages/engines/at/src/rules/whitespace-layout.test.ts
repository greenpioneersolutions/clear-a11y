import { cellsOf, detectWhitespaceColumns, whitespaceLayoutRule } from './whitespace-layout.js';

describe('at/whitespace-layout', () => {
  it('has rule metadata', () => {
    expect(whitespaceLayoutRule.id).toBe('at/whitespace-layout');
    expect(whitespaceLayoutRule.wcag).toEqual(['1.3.1', '1.3.2']);
    expect(whitespaceLayoutRule.tier).toBe('needs-review');
  });

  it('splits a line into cells at runs of spaces and at tabs', () => {
    expect(cellsOf('Small mug   8 oz   $5')).toEqual({
      starts: [0, 12, 19],
      cells: ['Small mug', '8 oz', '$5'],
    });
    expect(cellsOf('  indented text')).toEqual({ starts: [2], cells: ['indented text'] });
    expect(cellsOf('Name\tSize')).toEqual({ starts: [0, 8], cells: ['Name', 'Size'] });
    expect(cellsOf('A\u00a0\u00a0\u00a0B')).toEqual({ starts: [0, 4], cells: ['A', 'B'] });
    expect(cellsOf('')).toEqual({ starts: [], cells: [] });
  });

  it('finds a table drawn with spaces (F34)', () => {
    const found = detectWhitespaceColumns([
      'Opening times',
      'Day         Opens   Closes',
      'Monday      9am     5pm',
      'Saturday    10am    4pm',
      'Sunday      Closed',
    ]);
    expect(found).toMatchObject({ kind: 'table', start: 1, rows: 4, columns: [12, 20] });
    expect(found?.cells[1]).toEqual(['Monday', '9am', '5pm']);
  });

  it('finds columns of prose made with spaces (F33)', () => {
    const found = detectWhitespaceColumns([
      'The library opens at nine on weekdays     Members can borrow up to ten books',
      'and at ten on Saturdays. It is closed     at a time, for three weeks, and can',
      'on Sundays and on public holidays.        renew them online or by phone.',
    ]);
    expect(found).toMatchObject({ kind: 'columns', rows: 3, columns: [42] });
  });

  it('finds columns lined up with tabs, and allows one character of drift', () => {
    expect(detectWhitespaceColumns(['Tea\t£2', 'Coffee\t£3', 'Juice\t£4'])?.columns).toEqual([8]);
    expect(
      detectWhitespaceColumns(['Tea      2.00', 'Coffee  12.00', 'Cake     3.50'])?.columns,
    ).toEqual([8]);
  });

  it('leaves prose, short blocks and unaligned gaps alone', () => {
    expect(detectWhitespaceColumns(['One line of text.', 'Another line.', 'A third.'])).toBeNull();
    expect(detectWhitespaceColumns(['Day    Opens', 'Monday 9am'])).toBeNull();
    expect(
      detectWhitespaceColumns(['Name  Jane', 'Address    1 High Street', 'Phone        0123']),
    ).toBeNull();
    // Gaps between symbols (a drawing or a divider) are not cells with words.
    expect(detectWhitespaceColumns(['--  --  --', '**  **  **', '==  ==  =='])).toBeNull();
    expect(detectWhitespaceColumns([])).toBeNull();
  });

  it('stays fast on long and adversarial text', () => {
    const started = performance.now();
    const line = `a${' '.repeat(50)}b${'\t'.repeat(5_000)}c${' '.repeat(5_000)}`;
    expect(detectWhitespaceColumns(Array.from({ length: 10_000 }, () => line))).not.toBeNull();
    expect(detectWhitespaceColumns(['x '.repeat(100_000)])).toBeNull();
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
