import {
  incompletePageKey,
  incompletePagesField,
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
});
