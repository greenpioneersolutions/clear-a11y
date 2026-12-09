import { ScanResultSchema, SCAN_RESULT_SCHEMA_VERSION } from './report.js';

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
