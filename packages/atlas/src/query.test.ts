import { describe, expect, it } from 'vitest';
import {
  formatQuery,
  ftsMatchExpression,
  isEmptyQuery,
  MAX_QUERY_LENGTH,
  MAX_QUERY_TOKENS,
  parseQuery,
  type ParsedQuery,
} from './query.js';

const empty: ParsedQuery = {
  tiers: [],
  wcag: [],
  rules: [],
  statuses: [],
  scanned: [],
  sites: [],
  clients: [],
  text: [],
  warnings: [],
};

describe('parseQuery', () => {
  it('reads an empty query as matching everything', () => {
    expect(parseQuery('')).toEqual(empty);
    expect(parseQuery('   \t\n ')).toEqual(empty);
    expect(isEmptyQuery(parseQuery(''))).toBe(true);
    expect(isEmptyQuery(parseQuery('focus'))).toBe(false);
  });

  it('reads every filter token, with case-insensitive keys', () => {
    const q = parseQuery(
      'TIER:Violation wcag:1.4.3 rule:keyboard/focus-order-backward Status:Never-Scanned ' +
        'scanned:>90d site:Example.com client:swift-heron-41',
    );
    expect(q).toEqual({
      ...empty,
      tiers: ['violation'],
      wcag: ['1.4.3'],
      rules: ['keyboard/focus-order-backward'],
      statuses: ['never-scanned'],
      scanned: [{ op: '>', days: 90 }],
      sites: ['example.com'],
      clients: ['swift-heron-41'],
    });
  });

  it('ORs repeated keys and drops duplicates', () => {
    const q = parseQuery('tier:violation tier:likely tier:violation wcag:1.4.3 wcag:2.4.7');
    expect(q.tiers).toEqual(['violation', 'likely']);
    expect(q.wcag).toEqual(['1.4.3', '2.4.7']);
    expect(parseQuery('status:open status:not-rechecked status:fixed').statuses).toEqual([
      'open',
      'not-rechecked',
      'fixed',
    ]);
    expect(parseQuery('tier:needs-review').tiers).toEqual(['needs-review']);
  });

  it('reads rule prefixes ending in / or *', () => {
    expect(parseQuery('rule:keyboard/ rule:visual/* rule:static/color*').rules).toEqual([
      'keyboard/',
      'visual/',
      'static/color*',
    ]);
    expect(parseQuery('rule:Keyboard/Focus-Trap').rules).toEqual(['keyboard/focus-trap']);
  });

  it('reads scanned ages in days, both ways', () => {
    expect(parseQuery('scanned:<7d scanned:>90D').scanned).toEqual([
      { op: '<', days: 7 },
      { op: '>', days: 90 },
    ]);
  });

  it('reads a site as a host or an origin', () => {
    expect(
      parseQuery('site:example.com site:https://Example.com/ site:localhost:4173').sites,
    ).toEqual(['example.com', 'https://example.com', 'localhost:4173']);
  });

  it('reads quoted values and quoted phrases', () => {
    const q = parseQuery('client:"Swift Heron" "focus order" tier:"likely" plain');
    expect(q.clients).toEqual(['Swift Heron']);
    expect(q.tiers).toEqual(['likely']);
    expect(q.text).toEqual(['focus order', 'plain']);
    expect(parseQuery('"tier:violation"')).toEqual({ ...empty, text: ['tier:violation'] });
  });

  it('closes an unclosed quote at the end, with a warning', () => {
    const q = parseQuery('focus "order backward');
    expect(q.text).toEqual(['focus', 'order backward']);
    expect(q.warnings).toHaveLength(1);
    expect(parseQuery('client:"Swift').clients).toEqual(['Swift']);
  });

  it('splits a word at a quote', () => {
    expect(parseQuery('ab"cd ef"gh').text).toEqual(['ab', 'cd ef', 'gh']);
  });

  it('reads unknown keys as text without a warning', () => {
    const q = parseQuery('https://example.com/shop 10:30 :colon');
    expect(q.text).toEqual(['https://example.com/shop', '10:30', ':colon']);
    expect(q.warnings).toEqual([]);
  });

  it('reads invalid values as text, with a warning for each', () => {
    const q = parseQuery(
      'tier:bogus wcag:1.4 wcag:1.4.x rule:* rule:"a b" status:closed scanned:90d scanned:>0d ' +
        'scanned:>999999d site:"exa mple" site:ftp://example.com site:https://example.com/shop client:""',
    );
    expect(q.tiers).toEqual([]);
    expect(q.wcag).toEqual([]);
    expect(q.rules).toEqual([]);
    expect(q.statuses).toEqual([]);
    expect(q.scanned).toEqual([]);
    expect(q.sites).toEqual([]);
    expect(q.clients).toEqual([]);
    expect(q.text).toEqual([
      'tier:bogus',
      'wcag:1.4',
      'wcag:1.4.x',
      'rule:*',
      'rule:a b',
      'status:closed',
      'scanned:90d',
      'scanned:>0d',
      'scanned:>999999d',
      'site:exa mple',
      'site:ftp://example.com',
      'site:https://example.com/shop',
      'client:',
    ]);
    expect(q.warnings).toHaveLength(13);
    expect(q.warnings[0]).toMatch(/^"tier:bogus": tier must be violation, likely or needs-review/);
  });

  it('reads a wcag criterion without leading zeros', () => {
    expect(parseQuery('wcag:01.4.03').wcag).toEqual(['1.4.3']);
  });

  it(`reads at most ${MAX_QUERY_LENGTH} characters and ${MAX_QUERY_TOKENS} tokens`, () => {
    const long = parseQuery(`${'a'.repeat(MAX_QUERY_LENGTH)} tier:violation`);
    expect(long.tiers).toEqual([]);
    expect(long.text).toEqual(['a'.repeat(MAX_QUERY_LENGTH)]);
    expect(long.warnings).toEqual([expect.stringMatching(/longer than 1000 characters/)]);

    const words = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
    const many = parseQuery(words);
    expect(many.text).toHaveLength(MAX_QUERY_TOKENS);
    expect(many.text.at(-1)).toBe('w49');
    expect(many.warnings).toEqual([expect.stringMatching(/more than 50 terms/)]);
  });

  it('parses long adversarial input quickly and without throwing', () => {
    for (const bad of [
      '"'.repeat(100_000),
      ':'.repeat(100_000),
      'a:'.repeat(50_000),
      'tier:"'.repeat(20_000),
      ' '.repeat(100_000),
      '\u0000\uffff'.repeat(50_000),
    ]) {
      const q = parseQuery(bad);
      expect(q.text.length).toBeLessThanOrEqual(MAX_QUERY_TOKENS);
    }
    expect(parseQuery(undefined as unknown as string)).toEqual(empty);
  });
});

describe('formatQuery', () => {
  it('writes filters in a fixed order, then the text', () => {
    const q = parseQuery(
      'focus client:"Swift Heron" site:example.com scanned:<7d status:open rule:keyboard/ wcag:2.4.3 tier:likely',
    );
    expect(formatQuery(q)).toBe(
      'tier:likely wcag:2.4.3 rule:keyboard/ status:open scanned:<7d site:example.com client:"Swift Heron" focus',
    );
  });

  it('quotes text that would otherwise read as a token or as several words', () => {
    expect(formatQuery(parseQuery('"tier:violation" "focus order" https://example.com'))).toBe(
      '"tier:violation" "focus order" "https://example.com"',
    );
  });

  it('round-trips: parsing the canonical text gives the same query, without warnings', () => {
    for (const text of [
      '',
      'tier:violation',
      'TIER:Likely wcag:1.4.3 wcag:1.4.11 rule:keyboard/* rule:static/label status:fixed',
      'status:never-scanned scanned:>90d scanned:<7d site:https://example.com site:example.org',
      'client:"Swift Heron" client:c1 "focus order" focus-order 1.4.3 :x a:b',
      'tier:bogus "unclosed phrase',
      'ab"cd ef"gh NEAR( * - "',
    ]) {
      const q = parseQuery(text);
      const again = parseQuery(formatQuery(q));
      expect(again).toEqual({ ...q, warnings: [] });
      expect(formatQuery(again)).toBe(formatQuery(q));
    }
  });

  it('drops quotes from hand-built values', () => {
    expect(formatQuery({ ...empty, clients: ['a "b"'], text: ['say "hi"'] })).toBe(
      'client:"a b" "say hi"',
    );
  });
});

describe('ftsMatchExpression', () => {
  it('wraps each term as an FTS5 string prefix, doubling quotes', () => {
    expect(ftsMatchExpression(['focus', 'focus-order', '1.4.3', 'say "hi"'])).toEqual({
      match: '"focus"* "focus-order"* "1.4.3"* "say ""hi"""*',
      ignored: [],
    });
  });

  it('keeps FTS5 syntax as plain characters', () => {
    expect(ftsMatchExpression(['NEAR(a', 'b)', 'OR', '-x', 'col:y']).match).toBe(
      '"NEAR(a"* "b)"* "OR"* "-x"* "col:y"*',
    );
  });

  it('ignores terms with no letter or digit', () => {
    expect(ftsMatchExpression(['***', '-', 'ok', 'é'])).toEqual({
      match: '"ok"* "é"*',
      ignored: ['***', '-'],
    });
    expect(ftsMatchExpression(['"'])).toEqual({ ignored: ['"'] });
    expect(ftsMatchExpression([])).toEqual({ ignored: [] });
  });
});
