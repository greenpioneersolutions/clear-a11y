import { toCsv } from './export.js';

describe('toCsv', () => {
  it('writes the header and rows with CRLF endings', () => {
    expect(toCsv([{ a: 'x', b: 1 }], ['a', 'b'])).toBe('a,b\r\nx,1\r\n');
  });

  it('writes only the header for no rows', () => {
    expect(toCsv([], ['a', 'b'])).toBe('a,b\r\n');
  });

  it('writes null and missing cells as empty', () => {
    expect(toCsv([{ a: null }], ['a', 'b'])).toBe('a,b\r\n,\r\n');
  });

  it('quotes commas, quotes and newlines and doubles inner quotes', () => {
    const csv = toCsv(
      [{ a: 'x,y', b: 'say "hi"', c: 'l1\nl2', d: 'l1\r\nl2' }],
      ['a', 'b', 'c', 'd'],
    );
    expect(csv).toBe('a,b,c,d\r\n"x,y","say ""hi""","l1\nl2","l1\r\nl2"\r\n');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx', ' =1+1', '  @SUM(A1)'])(
    'guards a string starting with %j',
    (v) => {
      const out = toCsv([{ a: v }], ['a']).split('\r\n')[1] ?? '';
      // A guarded value that also holds a CR is quoted; strip quotes to compare.
      expect(out.replace(/^"|"$/g, '')).toBe(`'${v}`);
    },
  );

  it('does not prefix numbers, including negatives', () => {
    expect(toCsv([{ a: -1, b: 0, c: 2.5 }], ['a', 'b', 'c'])).toBe('a,b,c\r\n-1,0,2.5\r\n');
  });

  it('does not prefix ordinary strings', () => {
    expect(toCsv([{ a: 'acme/web' }], ['a'])).toBe('a\r\nacme/web\r\n');
  });

  it('guards before quoting when the value also needs quotes', () => {
    expect(toCsv([{ a: '=a,b' }], ['a'])).toBe('a\r\n"\'=a,b"\r\n');
  });
});
