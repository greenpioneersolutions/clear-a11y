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
