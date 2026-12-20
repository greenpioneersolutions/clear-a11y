import { describe, expect, it } from 'vitest';
import {
  criterionCredits,
  tallyCriteria,
  uncitedCriteria,
  type CriterionTally,
} from './criteria.js';

describe('criterionCredits', () => {
  it('credits each listed criterion only when a matching finding cites it', () => {
    // A GDS tooltip row lists 2.1.1 and 1.4.13; a 1.4.13 finding must not earn 2.1.1.
    expect(criterionCredits(['2.1.1', '1.4.13'], [{ wcag: ['1.4.13'] }])).toEqual([
      { sc: '2.1.1', matched: false },
      { sc: '1.4.13', matched: true },
    ]);
  });

  it('credits every criterion that some hit cites, across several hits', () => {
    expect(
      criterionCredits(['2.4.3', '1.3.2'], [{ wcag: ['2.4.3'] }, { wcag: ['1.3.2', '4.1.2'] }]),
    ).toEqual([
      { sc: '2.4.3', matched: true },
      { sc: '1.3.2', matched: true },
    ]);
  });

  it('credits nothing for a missed issue and ignores duplicate criteria', () => {
    expect(criterionCredits(['1.1.1', '1.1.1', '4.1.2'], [])).toEqual([
      { sc: '1.1.1', matched: false },
      { sc: '4.1.2', matched: false },
    ]);
  });
});

describe('tallyCriteria', () => {
  it('counts an issue as expected under every criterion, matched only where cited', () => {
    const acc: CriterionTally = {};
    tallyCriteria(acc, ['2.1.1', '1.4.13'], [{ wcag: ['1.4.13'] }]);
    tallyCriteria(acc, ['2.1.1'], [{ wcag: ['2.1.1'] }]);
    tallyCriteria(acc, ['1.4.13'], []);
    expect(acc).toEqual({
      '2.1.1': { e: 2, m: 1 },
      '1.4.13': { e: 2, m: 1 },
    });
  });

  it('returns the credits so callers can list uncited criteria', () => {
    const acc: CriterionTally = {};
    const credits = tallyCriteria(acc, ['2.1.1', '4.1.2'], [{ wcag: ['4.1.2'] }]);
    expect(uncitedCriteria(credits)).toEqual(['2.1.1']);
    expect(uncitedCriteria(tallyCriteria(acc, ['1.1.1'], [{ wcag: ['1.1.1'] }]))).toEqual([]);
  });
});
