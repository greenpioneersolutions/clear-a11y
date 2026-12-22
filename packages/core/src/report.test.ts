import {
  incompletePageKey,
  incompletePagesField,
  isGapReason,
  orderIncompletePages,
  ScanResultSchema,
  SCAN_RESULT_SCHEMA_VERSION,
  type IncompletePage,
} from './report.js';

const base = {
  schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
  tool: { name: 'clear-a11y', version: '0.1.0' },
  startedAt: 'a',
  finishedAt: 'b',
  targets: [],
  pages: [],
  findings: [],
  errors: [],
  summary: { total: 0, byTier: {}, byEngine: {}, bySc: {} },
};

describe('ScanResult incompleteFamilies', () => {
  it('is optional, so results written before it still parse', () => {
    expect(ScanResultSchema.parse(base).incompleteFamilies).toBeUndefined();
  });

  it('accepts opt-in families', () => {
    expect(
      ScanResultSchema.parse({ ...base, incompleteFamilies: ['ai', 'pdf'] }).incompleteFamilies,
    ).toEqual(['ai', 'pdf']);
    expect(ScanResultSchema.safeParse({ ...base, incompleteFamilies: [] }).success).toBe(true);
  });

  it('rejects unknown families and duplicates', () => {
    expect(ScanResultSchema.safeParse({ ...base, incompleteFamilies: ['static'] }).success).toBe(
      false,
    );
    expect(ScanResultSchema.safeParse({ ...base, incompleteFamilies: ['ai', 'ai'] }).success).toBe(
      false,
    );
    expect(ScanResultSchema.safeParse({ ...base, incompleteFamilies: 'ai' }).success).toBe(false);
  });
});

describe('ScanResult incompletePages', () => {
  const entry = {
    url: 'https://a.test/',
    state: 'default',
    viewport: 'desktop',
    engine: 'engine-widgets',
    reason: 'time-budget',
  };

  it('is optional, so results written before it still parse', () => {
    expect(ScanResultSchema.parse(base).incompletePages).toBeUndefined();
  });

  it('accepts page views cut short by the time budget', () => {
    const other = { ...entry, engine: 'engine-at' };
    expect(
      ScanResultSchema.parse({ ...base, incompletePages: [other, entry] }).incompletePages,
    ).toEqual([other, entry]);
    expect(ScanResultSchema.safeParse({ ...base, incompletePages: [] }).success).toBe(true);
  });

  it('rejects unknown reasons, missing fields and duplicate page views', () => {
    const parses = (incompletePages: unknown) =>
      ScanResultSchema.safeParse({ ...base, incompletePages }).success;
    expect(parses([{ ...entry, reason: 'max-states' }])).toBe(false);
    const { engine: _engine, ...noEngine } = entry;
    expect(parses([noEngine])).toBe(false);
    expect(parses([entry, { ...entry }])).toBe(false);
    expect(parses(entry)).toBe(false);
  });

  it('accepts cap and incomplete reasons and a rule id', () => {
    const capped = { ...entry, engine: 'engine-keyboard', reason: 'cap', ruleId: 'keyboard/trap' };
    const gap = { ...entry, engine: 'ai-judges', reason: 'incomplete' };
    expect(
      ScanResultSchema.parse({ ...base, incompletePages: [capped, gap] }).incompletePages,
    ).toEqual([capped, gap]);
    const parses = (incompletePages: unknown) =>
      ScanResultSchema.safeParse({ ...base, incompletePages }).success;
    expect(parses([{ ...entry, ruleId: '' }])).toBe(false);
    expect(parses([{ ...entry, ruleId: 3 }])).toBe(false);
  });

  it('dedupes by rule id too: the same entry with and without a rule id is not a duplicate', () => {
    const parses = (incompletePages: unknown) =>
      ScanResultSchema.safeParse({ ...base, incompletePages }).success;
    const ruled = { ...entry, ruleId: 'widgets/menu-arrow-keys' };
    expect(parses([entry, ruled])).toBe(true);
    expect(parses([ruled, { ...entry, ruleId: 'widgets/tabs-arrow-keys' }])).toBe(true);
    expect(parses([ruled, { ...ruled }])).toBe(false);
    // The reason is not part of the key.
    expect(parses([entry, { ...entry, reason: 'cap' }])).toBe(false);
  });

  it('still parses a report written before rule ids and the new reasons', () => {
    const old = ScanResultSchema.parse({ ...base, incompletePages: [entry] });
    expect(old.incompletePages).toEqual([entry]);
    expect(old.incompletePages?.[0]?.ruleId).toBeUndefined();
  });
});

const cut = (url: string, engine: string, state = 'default'): IncompletePage => ({
  url,
  state,
  viewport: 'desktop',
  engine,
  reason: 'time-budget',
});

describe('orderIncompletePages', () => {
  it('keeps one entry per url, state, viewport and engine, sorted by them', () => {
    expect(
      orderIncompletePages([
        cut('https://a.test/b', 'engine-widgets'),
        cut('https://a.test/a', 'engine-widgets'),
        cut('https://a.test/a', 'engine-at'),
        cut('https://a.test/a', 'engine-at'),
        cut('https://a.test/a', 'engine-at', 'dialog:open#x'),
      ]),
    ).toEqual([
      cut('https://a.test/a', 'engine-at'),
      cut('https://a.test/a', 'engine-widgets'),
      cut('https://a.test/a', 'engine-at', 'dialog:open#x'),
      cut('https://a.test/b', 'engine-widgets'),
    ]);
  });
});

describe('incompletePagesField', () => {
  it('gives a field only when there is something to report', () => {
    expect(incompletePagesField(undefined)).toEqual({});
    expect(incompletePagesField([])).toEqual({});
    expect(
      incompletePagesField([
        cut('https://a.test/b', 'engine-at'),
        cut('https://a.test/a', 'engine-at'),
      ]),
    ).toEqual({
      incompletePages: [cut('https://a.test/a', 'engine-at'), cut('https://a.test/b', 'engine-at')],
    });
  });
});

describe('orderIncompletePages: rule ids', () => {
  it('keeps one entry per rule id, the first one winning, and sorts no rule id first', () => {
    const plain = cut('https://a.test/a', 'engine-keyboard');
    const b = { ...plain, reason: 'cap' as const, ruleId: 'keyboard/b' };
    const a = { ...plain, reason: 'cap' as const, ruleId: 'keyboard/a' };
    expect(orderIncompletePages([b, a, plain, { ...a, reason: 'incomplete' as const }])).toEqual([
      plain,
      a,
      b,
    ]);
  });
});

describe('incompletePageKey', () => {
  it('is what the schema dedupes by, so ordered lists always parse', () => {
    const first = cut('https://a.test/a', 'engine-at');
    const again = { ...cut('https://a.test/a', 'engine-at') };
    const list = [first, again];
    expect(incompletePageKey(first)).toBe(incompletePageKey(again));
    expect(ScanResultSchema.safeParse({ ...base, incompletePages: list }).success).toBe(false);
    expect(ScanResultSchema.safeParse({ ...base, ...incompletePagesField(list) }).success).toBe(
      true,
    );
  });

  it('counts an absent rule id as empty and a present one as part of the key', () => {
    const plain = cut('https://a.test/a', 'engine-keyboard');
    expect(incompletePageKey(plain)).not.toBe(incompletePageKey({ ...plain, ruleId: 'x/y' }));
    expect(incompletePageKey({ ...plain, ruleId: 'x/y' })).toBe(
      incompletePageKey({ ...plain, reason: 'cap', ruleId: 'x/y' }),
    );
  });
});

describe('too-little-text entries (ADR 0026 Amendment 1)', () => {
  const entry = {
    url: 'https://a.test/',
    state: 'default',
    viewport: 'desktop',
    engine: 'engine-at',
    reason: 'too-little-text',
    ruleId: 'at/page-language-mismatch',
  };

  it('parses as an incompletePages entry', () => {
    expect(ScanResultSchema.parse({ ...base, incompletePages: [entry] }).incompletePages).toEqual([
      entry,
    ]);
  });

  it('is the only reason that is not a gap', () => {
    expect(isGapReason('too-little-text')).toBe(false);
    for (const reason of ['time-budget', 'cap', 'incomplete'] as const)
      expect(isGapReason(reason)).toBe(true);
  });
});
