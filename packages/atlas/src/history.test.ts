import { describe, expect, it } from 'vitest';
import { compareSlices, sliceToScanResult, type ScanSlice, type StoredView } from './history.js';
import { finding } from './test/factories.js';

const a = finding({ id: 'a' });
const b = finding({ id: 'b', ruleId: 'static/label', wcag: ['4.1.2'], tier: 'likely' });
const ai = finding({
  id: 'ai',
  ruleId: 'ai/alt-text-quality',
  engine: 'ai-judges',
  tier: 'likely',
});

const view = (over: Partial<StoredView> = {}): StoredView => ({
  url: 'https://example.com/',
  viewport: 'desktop',
  scanId: 's',
  finishedAt: '2027-01-01T10:00:00.000Z',
  lifecycle: true,
  narrowed: false,
  optIn: [],
  loadedStates: ['default'],
  errors: [],
  incompletePages: [],
  findings: [],
  retestFixed: [],
  ...over,
});

const slice = (scanId: string, views: StoredView[]): ScanSlice => ({
  scanId,
  finishedAt: '2027-01-01T10:00:00.000Z',
  toolVersion: '0.1.0',
  targets: ['url'],
  views,
});

const ids = (list: { id: string }[]) => list.map((f) => f.id);

describe('sliceToScanResult', () => {
  it('rebuilds pages, findings and stops, with a page that failed to load', () => {
    const r = sliceToScanResult(
      slice('s', [
        view({ findings: [a] }),
        view({ url: 'https://example.com/b', loadedStates: [] }),
      ]),
    );
    expect(r.pages).toEqual([
      { url: 'https://example.com/', viewport: 'desktop', states: ['default'] },
      {
        url: 'https://example.com/b',
        viewport: 'desktop',
        states: [],
        error: 'The page did not load in this scan.',
      },
    ]);
    expect(ids(r.findings)).toEqual(['a']);
    expect(r.summary.total).toBe(1);
  });
});

describe('compareSlices', () => {
  it('lists new, fixed and recurring findings', () => {
    const d = compareSlices(
      slice('1', [view({ findings: [a, b] })]),
      slice('2', [view({ findings: [b, finding({ id: 'c' })] })]),
    );
    expect(ids(d.new)).toEqual(['c']);
    expect(ids(d.fixed)).toEqual(['a']);
    expect(ids(d.recurring)).toEqual(['b']);
    expect(d.summary).toMatchObject({ new: 1, fixed: 1, recurring: 1, unverified: 0 });
    expect(d.summary.fixedByTier.violation).toBe(1);
  });

  it('never calls a finding fixed from an extension or desktop scan (ADR 0031)', () => {
    const d = compareSlices(
      slice('1', [view({ findings: [a] })]),
      slice('2', [view({ lifecycle: false })]),
    );
    expect(d.fixed).toEqual([]);
    expect(ids(d.unverified)).toEqual(['a']);
    expect(d.summary).toMatchObject({ fixed: 0, unverified: 1 });
    expect(d.summary.fixedByTier.violation).toBe(0);
  });

  it('never calls a finding fixed from a narrowed scan', () => {
    const d = compareSlices(
      slice('1', [view({ findings: [a] })]),
      slice('2', [view({ narrowed: true })]),
    );
    expect(ids(d.unverified)).toEqual(['a']);
  });

  it('keeps an opt-in finding unverified when the later scan did not run that family', () => {
    const d = compareSlices(
      slice('1', [view({ findings: [ai], optIn: ['ai'] })]),
      slice('2', [view()]),
    );
    expect(ids(d.unverified)).toEqual(['ai']);
    const withAi = compareSlices(
      slice('1', [view({ findings: [ai], optIn: ['ai'] })]),
      slice('2', [view({ optIn: ['ai'] })]),
    );
    expect(ids(withAi.fixed)).toEqual(['ai']);
  });

  it('accepts a retest that listed the finding as fixed, even from a narrowed scan', () => {
    const d = compareSlices(
      slice('1', [view({ findings: [a] })]),
      slice('2', [view({ narrowed: true, retestFixed: ['a'] })]),
    );
    expect(ids(d.fixed)).toEqual(['a']);
  });

  it('keeps a finding unverified when the later scan did not load its page', () => {
    const d = compareSlices(
      slice('1', [view({ findings: [a] })]),
      slice('2', [view({ loadedStates: [] })]),
    );
    expect(ids(d.unverified)).toEqual(['a']);
  });
});
