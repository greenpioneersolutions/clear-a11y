import { join } from 'node:path';
import {
  filterReaches,
  planExternalRuns,
  SEPARATE_SOURCES,
  separateSourceMarkdown,
} from './external-sources.js';

const ALL = ['act-rules', 'alphagov', 'govuk-patterns', 'pace', 'w3c-bad'];

describe('planExternalRuns', () => {
  it('keeps PACE out of the external total and gives it its own folder (#502)', () => {
    expect(SEPARATE_SOURCES['pace']).toMatch(/agreement with PACE's schema checks/i);
    expect(SEPARATE_SOURCES['pace']).toMatch(/not recall against an audit/);
    expect(planExternalRuns(ALL, {})).toEqual([
      { sources: ['act-rules', 'alphagov', 'govuk-patterns', 'w3c-bad'], dir: 'external' },
      { sources: ['pace'], dir: join('external', 'pace'), separate: SEPARATE_SOURCES['pace'] },
    ]);
  });

  it('runs only the sources asked for', () => {
    expect(planExternalRuns(ALL, { sources: ['w3c-bad'] })).toEqual([
      { sources: ['w3c-bad'], dir: 'external' },
    ]);
    expect(planExternalRuns(ALL, { sources: ['pace'] })).toEqual([
      { sources: ['pace'], dir: join('external', 'pace'), separate: SEPARATE_SOURCES['pace'] },
    ]);
    expect(planExternalRuns(ALL, { sources: ['pace', 'alphagov'] }).map((r) => r.dir)).toEqual([
      'external',
      join('external', 'pace'),
    ]);
    expect(() => planExternalRuns(ALL, { sources: ['nope'] })).toThrow(/unknown external source/);
  });

  it('skips a run whose sources the filter cannot reach', () => {
    expect(planExternalRuns(ALL, { filter: 'alphagov/tests/forms' })).toEqual([
      { sources: ['alphagov'], dir: 'external' },
    ]);
    expect(planExternalRuns(ALL, { filter: 'pace/gpt-5.4/' }).map((r) => r.sources)).toEqual([
      ['pace'],
    ]);
    expect(planExternalRuns(ALL, { filter: 'a' }).map((r) => r.sources)).toEqual([
      ['act-rules', 'alphagov'],
    ]);
    expect(planExternalRuns(ALL, { filter: 'nothing/' })).toEqual([]);
  });

  it('takes the separate list as a parameter', () => {
    expect(planExternalRuns(['a', 'b'], {}, { b: 'note' })).toEqual([
      { sources: ['a'], dir: 'external' },
      { sources: ['b'], dir: join('external', 'b'), separate: 'note' },
    ]);
  });
});

describe('filterReaches', () => {
  it('matches a filter inside the source or a prefix of its id', () => {
    expect(filterReaches('pace', undefined)).toBe(true);
    expect(filterReaches('pace', 'pace/claude-opus-4.6/')).toBe(true);
    expect(filterReaches('pace', 'pa')).toBe(true);
    expect(filterReaches('pace', 'pacex/')).toBe(false);
    expect(filterReaches('alphagov', 'act-rules/')).toBe(false);
  });
});

describe('separateSourceMarkdown', () => {
  it('says the numbers are reported separately and names the total row for the source', () => {
    const md = [
      '# Clear A11Y external benchmark',
      '',
      'Generated now.',
      '| **All external sources** | 1 (0) |',
    ].join('\n');
    const out = separateSourceMarkdown(md, 'pace', 'Not recall against an audit.');
    expect(out.split('\n').slice(0, 3)).toEqual([
      '# Clear A11Y external benchmark (pace, reported separately)',
      '',
      '> Not recall against an audit.',
    ]);
    expect(out).toContain('| **pace (not in the external total)** | 1 (0) |');
    expect(out).not.toContain('All external sources');
  });
});
